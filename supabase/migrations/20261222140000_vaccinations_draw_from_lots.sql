-- Connect Vaccinations to Vaccine Lots (issue #32, spec #30)
--
-- Practice Vaccinations draw one dose from a Vaccine Lot; third-party and
-- OCR-imported historical Vaccinations never touch stock. Existing records
-- keep vaccine_lot_id = NULL and are left alone.
--
-- Custom SQLSTATEs raised here (mapped by the API):
--   LK001  lot expired before the administered date      -> 422
--   LK002  lot has no remaining doses                     -> 422
--   LK003  lot is inactive                                -> 422
--   LK004  lot belongs to a different vaccine             -> 422
--   LK005  vaccination is on an invoice, cannot delete    -> 409
--   P0002  lot or vaccination not found                   -> 404

alter table vaccination_records
  add column vaccine_lot_id uuid references vaccine_lots(id) on delete restrict,
  add column ocr_imported   boolean not null default false;

create index idx_vaccination_records_lot on vaccination_records(vaccine_lot_id);

-- ─── helpers ─────────────────────────────────────────────────────────────────

create or replace function _take_dose_from_lot(
  p_lot_id            uuid,
  p_vaccine_id        uuid,
  p_administered_date date,
  p_record_id         uuid
)
returns vaccine_lots
language plpgsql
as $$
declare
  v_lot vaccine_lots;
begin
  select * into v_lot from vaccine_lots where id = p_lot_id for update;
  if v_lot.id is null then
    raise exception 'Vaccine lot not found' using errcode = 'P0002';
  end if;
  if not v_lot.active then
    raise exception 'Vaccine lot % is inactive', v_lot.batch_number using errcode = 'LK003';
  end if;
  if p_vaccine_id is not null and v_lot.vaccine_id <> p_vaccine_id then
    raise exception 'Vaccine lot % is for a different vaccine', v_lot.batch_number using errcode = 'LK004';
  end if;
  if v_lot.remaining_quantity <= 0 then
    raise exception 'Vaccine lot % has no remaining doses', v_lot.batch_number using errcode = 'LK002';
  end if;
  if v_lot.expiry_date < p_administered_date then
    raise exception 'Vaccine lot % expired on %', v_lot.batch_number, v_lot.expiry_date using errcode = 'LK001';
  end if;

  update vaccine_lots
     set remaining_quantity = remaining_quantity - 1, updated_at = now()
   where id = p_lot_id
  returning * into v_lot;

  insert into stock_movements (lot_id, vaccination_record_id, movement_type, quantity_delta)
  values (p_lot_id, p_record_id, 'administer', -1);

  return v_lot;
end;
$$;

create or replace function _return_dose_to_lot(p_lot_id uuid, p_record_id uuid, p_reason text)
returns void
language plpgsql
as $$
begin
  update vaccine_lots
     set remaining_quantity = remaining_quantity + 1, updated_at = now()
   where id = p_lot_id;

  insert into stock_movements (lot_id, vaccination_record_id, movement_type, quantity_delta, reason)
  values (p_lot_id, p_record_id, 'reverse', 1, p_reason);
end;
$$;

-- ─── record_practice_vaccination ─────────────────────────────────────────────
-- Inserts a practice Vaccination drawn from p_lot_id. Batch number and expiry
-- date always come from the lot; vaccine_id defaults to the lot's vaccine.

create or replace function record_practice_vaccination(
  p_patient_id uuid,
  p_record     jsonb,
  p_lot_id     uuid
)
returns vaccination_records
language plpgsql
as $$
declare
  v_lot        vaccine_lots;
  v_record     vaccination_records;
  v_vaccine_id uuid := nullif(p_record->>'vaccine_id', '')::uuid;
  v_date       date := (p_record->>'administered_date')::date;
begin
  select * into v_lot from vaccine_lots where id = p_lot_id;
  if v_lot.id is null then
    raise exception 'Vaccine lot not found' using errcode = 'P0002';
  end if;

  insert into vaccination_records (
    patient_id, vaccine_id, vaccine_name, age_group_label, administered_date,
    batch_number, expiry_date, site, nappi_code, price_cents,
    administered_by_third_party, third_party_notes, vaccine_lot_id, ocr_imported
  )
  values (
    p_patient_id,
    coalesce(v_vaccine_id, v_lot.vaccine_id),
    p_record->>'vaccine_name',
    nullif(p_record->>'age_group_label', ''),
    v_date,
    v_lot.batch_number,
    v_lot.expiry_date,
    nullif(p_record->>'site', ''),
    nullif(p_record->>'nappi_code', ''),
    nullif(p_record->>'price_cents', '')::int,
    false,
    null,
    p_lot_id,
    false
  )
  returning * into v_record;

  -- Validates (and locks) the lot; any failure rolls back the insert above.
  perform _take_dose_from_lot(p_lot_id, coalesce(v_vaccine_id, v_lot.vaccine_id), v_date, v_record.id);

  return v_record;
end;
$$;

-- ─── change_vaccination_lot ──────────────────────────────────────────────────
-- Moves a Vaccination to another lot (or to none, when it becomes third-party):
-- the old lot gets its dose back, the new lot gives one up.

create or replace function change_vaccination_lot(p_record_id uuid, p_new_lot_id uuid)
returns vaccination_records
language plpgsql
as $$
declare
  v_record vaccination_records;
  v_lot    vaccine_lots;
begin
  select * into v_record from vaccination_records where id = p_record_id for update;
  if v_record.id is null then
    raise exception 'Vaccination not found' using errcode = 'P0002';
  end if;

  if v_record.vaccine_lot_id is not distinct from p_new_lot_id then
    return v_record;
  end if;

  if v_record.vaccine_lot_id is not null then
    perform _return_dose_to_lot(v_record.vaccine_lot_id, p_record_id, 'Vaccination moved to another lot');
  end if;

  if p_new_lot_id is null then
    update vaccination_records set vaccine_lot_id = null where id = p_record_id
    returning * into v_record;
  else
    v_lot := _take_dose_from_lot(p_new_lot_id, v_record.vaccine_id, v_record.administered_date, p_record_id);
    update vaccination_records
       set vaccine_lot_id = p_new_lot_id,
           batch_number   = v_lot.batch_number,
           expiry_date    = v_lot.expiry_date
     where id = p_record_id
    returning * into v_record;
  end if;

  return v_record;
end;
$$;

-- ─── update_vaccination ──────────────────────────────────────────────────────
-- Edits a Vaccination's fields and (optionally) its lot in one transaction, so
-- a rejected lot change never leaves the field edit half-applied. Only keys
-- present in p_fields are changed. Lot validation uses the edited date and
-- vaccine. batch_number / expiry_date follow the lot when the record has one.

create or replace function update_vaccination(
  p_patient_id uuid,
  p_record_id  uuid,
  p_fields     jsonb,
  p_lot_id     uuid
)
returns vaccination_records
language plpgsql
as $$
declare
  v_record vaccination_records;
begin
  update vaccination_records set
    vaccine_id                  = case when p_fields ? 'vaccine_id'        then nullif(p_fields->>'vaccine_id', '')::uuid else vaccine_id end,
    vaccine_name                = case when p_fields ? 'vaccine_name'      then p_fields->>'vaccine_name' else vaccine_name end,
    age_group_label             = case when p_fields ? 'age_group_label'   then nullif(p_fields->>'age_group_label', '') else age_group_label end,
    administered_date           = case when p_fields ? 'administered_date' then (p_fields->>'administered_date')::date else administered_date end,
    batch_number                = case when p_fields ? 'batch_number'      then nullif(p_fields->>'batch_number', '') else batch_number end,
    expiry_date                 = case when p_fields ? 'expiry_date'       then nullif(p_fields->>'expiry_date', '')::date else expiry_date end,
    site                        = case when p_fields ? 'site'              then nullif(p_fields->>'site', '') else site end,
    nappi_code                  = case when p_fields ? 'nappi_code'        then nullif(p_fields->>'nappi_code', '') else nappi_code end,
    price_cents                 = case when p_fields ? 'price_cents'       then nullif(p_fields->>'price_cents', '')::int else price_cents end,
    administered_by_third_party = case when p_fields ? 'administered_by_third_party'
                                       then (p_fields->>'administered_by_third_party')::boolean else administered_by_third_party end,
    third_party_notes           = case when p_fields ? 'third_party_notes' then nullif(p_fields->>'third_party_notes', '') else third_party_notes end
  where id = p_record_id and patient_id = p_patient_id
  returning * into v_record;

  if v_record.id is null then
    raise exception 'Vaccination not found' using errcode = 'P0002';
  end if;

  return change_vaccination_lot(p_record_id, p_lot_id);
end;
$$;

-- ─── delete_vaccination ──────────────────────────────────────────────────────
-- Blocks deleting a billed Vaccination; otherwise returns its dose (if any)
-- to the lot and deletes it.

create or replace function delete_vaccination(p_record_id uuid)
returns void
language plpgsql
as $$
declare
  v_record vaccination_records;
begin
  select * into v_record from vaccination_records where id = p_record_id for update;
  if v_record.id is null then
    raise exception 'Vaccination not found' using errcode = 'P0002';
  end if;

  if exists (select 1 from invoice_vaccine_lines where vaccination_record_id = p_record_id) then
    raise exception 'Vaccination is on an invoice and cannot be deleted' using errcode = 'LK005';
  end if;

  if v_record.vaccine_lot_id is not null then
    perform _return_dose_to_lot(v_record.vaccine_lot_id, p_record_id, 'Vaccination deleted');
  end if;

  delete from vaccination_records where id = p_record_id;
end;
$$;

grant execute on function record_practice_vaccination(uuid, jsonb, uuid) to service_role;
grant execute on function change_vaccination_lot(uuid, uuid) to service_role;
grant execute on function update_vaccination(uuid, uuid, jsonb, uuid) to service_role;
grant execute on function delete_vaccination(uuid) to service_role;
