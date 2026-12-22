-- Vaccine Lots and Stock Movements (issue #31, spec #30)
--
-- vaccine_lots: a physical batch of a catalog Vaccine held in practice stock.
--   remaining_quantity can never go negative (CHECK, SQLSTATE 23514); the API
--   maps that violation to 409 Conflict.
--
-- stock_movements: immutable ledger of every change to a lot's dose count.
--   vaccination_record_id has no FK on purpose: the ledger must keep the id of a
--   Vaccination even after it is deleted (reversal history), and an FK action
--   (SET NULL / CASCADE) would conflict with the no-update/no-delete rules.
--
-- All dose-count changes go through the RPCs below so the lot update and its
-- ledger row commit together.

create table vaccine_lots (
  id                 uuid primary key default gen_random_uuid(),
  vaccine_id         uuid not null references vaccine_catalog(id) on delete restrict,
  batch_number       text not null check (length(trim(batch_number)) > 0),
  expiry_date        date not null,
  initial_quantity   integer not null check (initial_quantity > 0),
  remaining_quantity integer not null check (remaining_quantity >= 0),
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (vaccine_id, batch_number)
);

create index idx_vaccine_lots_vaccine on vaccine_lots(vaccine_id);
create index idx_vaccine_lots_active_expiry on vaccine_lots(active, expiry_date);

create table stock_movements (
  id                    uuid primary key default gen_random_uuid(),
  lot_id                uuid not null references vaccine_lots(id) on delete restrict,
  vaccination_record_id uuid,
  movement_type         text not null check (movement_type in (
                          'receive', 'administer', 'reverse',
                          'wastage', 'expired_write_off', 'adjustment'
                        )),
  quantity_delta        integer not null check (quantity_delta <> 0),
  reason                text,
  created_at            timestamptz not null default now()
);

create index idx_stock_movements_lot on stock_movements(lot_id, created_at desc);
create index idx_stock_movements_vaccination on stock_movements(vaccination_record_id);

-- Immutable ledger: same pattern as audit_log.
create or replace rule stock_movements_no_update
  as on update to stock_movements do instead nothing;

create or replace rule stock_movements_no_delete
  as on delete to stock_movements do instead nothing;

alter table vaccine_lots    enable row level security;
alter table stock_movements enable row level security;

create policy "authenticated_full_access"
  on vaccine_lots for all to authenticated
  using (true) with check (true);

create policy "authenticated_read"
  on stock_movements for select to authenticated
  using (true);

create policy "authenticated_insert"
  on stock_movements for insert to authenticated
  with check (true);

-- ─── receive_vaccine_lot ──────────────────────────────────────────────────────
-- Creates a lot with remaining = initial and writes the 'receive' movement.

create or replace function receive_vaccine_lot(
  p_vaccine_id   uuid,
  p_batch_number text,
  p_expiry_date  date,
  p_quantity     integer,
  p_reason       text default null
)
returns vaccine_lots
language plpgsql
as $$
declare
  v_lot vaccine_lots;
begin
  insert into vaccine_lots (vaccine_id, batch_number, expiry_date, initial_quantity, remaining_quantity)
  values (p_vaccine_id, trim(p_batch_number), p_expiry_date, p_quantity, p_quantity)
  returning * into v_lot;

  insert into stock_movements (lot_id, movement_type, quantity_delta, reason)
  values (v_lot.id, 'receive', p_quantity, p_reason);

  return v_lot;
end;
$$;

-- ─── record_stock_movement ────────────────────────────────────────────────────
-- Manual movements only: wastage and expired write-offs reduce stock;
-- adjustments (count corrections) may go either way. A reason is required.
-- Going below zero raises the remaining_quantity CHECK (SQLSTATE 23514).

create or replace function record_stock_movement(
  p_lot_id         uuid,
  p_movement_type  text,
  p_quantity_delta integer,
  p_reason         text
)
returns vaccine_lots
language plpgsql
as $$
declare
  v_lot vaccine_lots;
begin
  if p_movement_type not in ('wastage', 'expired_write_off', 'adjustment') then
    raise exception 'Invalid manual movement type: %', p_movement_type using errcode = '22023';
  end if;
  if p_movement_type in ('wastage', 'expired_write_off') and p_quantity_delta >= 0 then
    raise exception '% must reduce stock', p_movement_type using errcode = '22023';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;

  update vaccine_lots
     set remaining_quantity = remaining_quantity + p_quantity_delta,
         updated_at = now()
   where id = p_lot_id
  returning * into v_lot;

  if v_lot.id is null then
    raise exception 'Vaccine lot not found' using errcode = 'P0002';
  end if;

  insert into stock_movements (lot_id, movement_type, quantity_delta, reason)
  values (p_lot_id, p_movement_type, p_quantity_delta, trim(p_reason));

  return v_lot;
end;
$$;

grant execute on function receive_vaccine_lot(uuid, text, date, integer, text) to service_role;
grant execute on function record_stock_movement(uuid, text, integer, text) to service_role;
