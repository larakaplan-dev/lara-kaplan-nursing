-- Migration: Parent-scoped multi-patient invoices (ADR-0001), Payment Method, and
-- Vaccination-to-invoice-line linkage (issues #33, #34).
--
-- SQLSTATEs raised by the invoice RPCs (mapped to HTTP in the API routes):
--   LK006  invoice is not a draft, lines cannot be edited   -> 409
--   LK007  patient or vaccination does not belong to the invoice's parent -> 422
--   23505  vaccination already on another invoice line      -> 409
--   P0002  invoice not found                                -> 404
--
-- TO APPLY: supabase db push (run by the user, never autonomously).

-- ─── 1. Invoices may have no patient (pre-birth / parent-only services) ────────

ALTER TABLE invoices ALTER COLUMN patient_id DROP NOT NULL;

-- ─── 2. Per-line Patient attribution, backfilled from the invoice header ───────

ALTER TABLE invoice_service_lines
  ADD COLUMN patient_id UUID REFERENCES patients(id) ON DELETE RESTRICT;
ALTER TABLE invoice_vaccine_lines
  ADD COLUMN patient_id UUID REFERENCES patients(id) ON DELETE RESTRICT;

UPDATE invoice_service_lines l
   SET patient_id = i.patient_id
  FROM invoices i
 WHERE l.invoice_id = i.id AND l.patient_id IS NULL;

UPDATE invoice_vaccine_lines l
   SET patient_id = i.patient_id
  FROM invoices i
 WHERE l.invoice_id = i.id AND l.patient_id IS NULL;

CREATE INDEX idx_invoice_service_lines_patient ON invoice_service_lines(patient_id);
CREATE INDEX idx_invoice_vaccine_lines_patient ON invoice_vaccine_lines(patient_id);

-- ─── 3. Payment Method ─────────────────────────────────────────────────────────
-- Nullable: invoices paid before this migration have no recorded method.

ALTER TABLE invoices
  ADD COLUMN payment_method TEXT
  CONSTRAINT invoices_payment_method_check
  CHECK (payment_method IN ('EFT / Card', 'Cash', 'Cash at Clinic'));

-- Reverting a paid invoice clears paid_at (existing) and now payment_method too.
CREATE OR REPLACE FUNCTION invoices_set_paid_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'paid' AND (OLD.status IS DISTINCT FROM 'paid') THEN
    NEW.paid_at := now();
  ELSIF NEW.status <> 'paid' AND OLD.status = 'paid' THEN
    NEW.paid_at := NULL;
    NEW.payment_method := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- ─── 4. A Vaccination can be on at most one invoice line ───────────────────────
-- Removing a line from a draft invoice deletes the row, which releases the Vaccination.

CREATE UNIQUE INDEX uq_invoice_vaccine_lines_vaccination
  ON invoice_vaccine_lines(vaccination_record_id)
  WHERE vaccination_record_id IS NOT NULL;

-- ─── 5. Shared line insertion (used by create and replace) ─────────────────────
-- p_parent_id / p_default_patient_id come from the invoice header.
-- A line's patient resolves as: line patient_id -> its Vaccination's patient -> header patient.

CREATE OR REPLACE FUNCTION invoice_insert_lines(
  p_invoice_id         uuid,
  p_parent_id          uuid,
  p_default_patient_id uuid,
  p_service_lines      jsonb,
  p_vaccine_lines      jsonb
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_line       jsonb;
  v_i          int := 0;
  v_patient    uuid;
  v_vaccination uuid;
BEGIN
  FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(p_service_lines, '[]'::jsonb)) LOOP
    v_patient := COALESCE(NULLIF(v_line->>'patient_id', '')::uuid, p_default_patient_id);

    IF v_patient IS NOT NULL AND p_parent_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM patients WHERE id = v_patient AND parent_id = p_parent_id
    ) THEN
      RAISE EXCEPTION 'Patient does not belong to this invoice''s parent' USING errcode = 'LK007';
    END IF;

    INSERT INTO invoice_service_lines (
      invoice_id, patient_id, description, procedure_code, icd10_code,
      service_date, unit_price_cents, quantity, total_cents, sort_order
    )
    VALUES (
      p_invoice_id,
      v_patient,
      v_line->>'description',
      v_line->>'procedure_code',
      v_line->>'icd10_code',
      (v_line->>'service_date')::date,
      (v_line->>'unit_price_cents')::int,
      COALESCE((v_line->>'quantity')::int, 1),
      COALESCE((v_line->>'total_cents')::int,
               (v_line->>'unit_price_cents')::int * COALESCE((v_line->>'quantity')::int, 1)),
      v_i
    );
    v_i := v_i + 1;
  END LOOP;

  v_i := 0;
  FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(p_vaccine_lines, '[]'::jsonb)) LOOP
    v_vaccination := NULLIF(v_line->>'vaccination_record_id', '')::uuid;
    v_patient := NULLIF(v_line->>'patient_id', '')::uuid;

    IF v_vaccination IS NOT NULL THEN
      -- Must be a practice (non-third-party) Vaccination of a Patient under this parent.
      SELECT vr.patient_id INTO v_patient
        FROM vaccination_records vr
        JOIN patients p ON p.id = vr.patient_id
       WHERE vr.id = v_vaccination
         AND NOT vr.administered_by_third_party
         AND (p_parent_id IS NULL OR p.parent_id = p_parent_id);
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Vaccination cannot be billed on this invoice' USING errcode = 'LK007';
      END IF;
    END IF;

    v_patient := COALESCE(v_patient, p_default_patient_id);

    IF v_patient IS NOT NULL AND p_parent_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM patients WHERE id = v_patient AND parent_id = p_parent_id
    ) THEN
      RAISE EXCEPTION 'Patient does not belong to this invoice''s parent' USING errcode = 'LK007';
    END IF;

    INSERT INTO invoice_vaccine_lines (
      invoice_id, patient_id, vaccination_record_id, vaccine_name, tariff_code, icd10_code,
      nappi_code, vaccine_date, unit_price_cents, quantity, total_cents, sort_order
    )
    VALUES (
      p_invoice_id,
      v_patient,
      v_vaccination,
      v_line->>'vaccine_name',
      v_line->>'tariff_code',
      v_line->>'icd10_code',
      v_line->>'nappi_code',
      (v_line->>'vaccine_date')::date,
      (v_line->>'unit_price_cents')::int,
      COALESCE((v_line->>'quantity')::int, 1),
      COALESCE((v_line->>'total_cents')::int,
               (v_line->>'unit_price_cents')::int * COALESCE((v_line->>'quantity')::int, 1)),
      v_i
    );
    v_i := v_i + 1;
  END LOOP;
END;
$$;

-- ─── 6. create_invoice_with_lines: parent-scoped, patient optional ─────────────

CREATE OR REPLACE FUNCTION create_invoice_with_lines(
  p_invoice       jsonb,
  p_service_lines jsonb DEFAULT '[]',
  p_vaccine_lines jsonb DEFAULT '[]'
)
RETURNS invoices
LANGUAGE plpgsql
AS $$
DECLARE
  v_invoice      invoices;
  v_patient_id   uuid := NULLIF(p_invoice->>'patient_id', '')::uuid;
  v_parent_id    uuid := NULLIF(p_invoice->>'parent_id', '')::uuid;
  v_patient_name text;
BEGIN
  -- Legacy single-patient callers may send only patient_id: derive the parent.
  IF v_parent_id IS NULL AND v_patient_id IS NOT NULL THEN
    SELECT parent_id INTO v_parent_id FROM patients WHERE id = v_patient_id;
  END IF;

  IF v_patient_id IS NOT NULL AND v_parent_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM patients WHERE id = v_patient_id AND parent_id = v_parent_id
  ) THEN
    RAISE EXCEPTION 'Patient does not belong to this invoice''s parent' USING errcode = 'LK007';
  END IF;

  -- Prefer caller-supplied name; fall back to baby_name -> parent client_name.
  -- Zero-patient invoices use the parent's name.
  v_patient_name := NULLIF(p_invoice->>'patient_name', '');
  IF v_patient_name IS NULL AND v_patient_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(pt.baby_name, ''), pa.client_name)
      INTO v_patient_name
      FROM patients pt
      JOIN parents pa ON pa.id = pt.parent_id
     WHERE pt.id = v_patient_id;
  END IF;
  IF v_patient_name IS NULL AND v_parent_id IS NOT NULL THEN
    SELECT client_name INTO v_patient_name FROM parents WHERE id = v_parent_id;
  END IF;

  INSERT INTO invoices (
    patient_id, parent_id, invoice_date, status,
    patient_name, patient_dob,
    medical_aid_name, medical_aid_number,
    main_member_name, main_member_id,
    services_total_cents, vaccines_total_cents, grand_total_cents,
    notes, invoice_number
  )
  VALUES (
    v_patient_id,
    v_parent_id,
    (p_invoice->>'invoice_date')::date,
    COALESCE(p_invoice->>'status', 'draft'),
    v_patient_name,
    NULLIF(p_invoice->>'patient_dob', '')::date,
    p_invoice->>'medical_aid_name',
    p_invoice->>'medical_aid_number',
    p_invoice->>'main_member_name',
    p_invoice->>'main_member_id',
    COALESCE((p_invoice->>'services_total_cents')::int, 0),
    COALESCE((p_invoice->>'vaccines_total_cents')::int, 0),
    COALESCE((p_invoice->>'grand_total_cents')::int, 0),
    p_invoice->>'notes',
    ''  -- trigger overwrites this
  )
  RETURNING * INTO v_invoice;

  PERFORM invoice_insert_lines(v_invoice.id, v_parent_id, v_patient_id, p_service_lines, p_vaccine_lines);

  RETURN v_invoice;
END;
$$;

GRANT EXECUTE ON FUNCTION create_invoice_with_lines(jsonb, jsonb, jsonb) TO service_role;

-- ─── 7. replace_invoice_lines: edit a draft atomically, recalculating totals ───
-- A NULL array leaves that line type untouched; an empty array removes all of it.
-- Deleting vaccine lines releases their Vaccinations back to unbilled.

CREATE OR REPLACE FUNCTION replace_invoice_lines(
  p_invoice_id    uuid,
  p_service_lines jsonb DEFAULT NULL,
  p_vaccine_lines jsonb DEFAULT NULL
)
RETURNS invoices
LANGUAGE plpgsql
AS $$
DECLARE
  v_invoice  invoices;
  v_services int;
  v_vaccines int;
BEGIN
  -- Lock the row so a concurrent status change cannot slip past the draft check.
  SELECT * INTO v_invoice FROM invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found' USING errcode = 'P0002';
  END IF;
  IF v_invoice.status <> 'draft' THEN
    RAISE EXCEPTION 'Line items can only be edited while the invoice is a draft' USING errcode = 'LK006';
  END IF;

  IF p_service_lines IS NOT NULL THEN
    DELETE FROM invoice_service_lines WHERE invoice_id = p_invoice_id;
  END IF;
  IF p_vaccine_lines IS NOT NULL THEN
    DELETE FROM invoice_vaccine_lines WHERE invoice_id = p_invoice_id;
  END IF;

  PERFORM invoice_insert_lines(
    p_invoice_id, v_invoice.parent_id, v_invoice.patient_id,
    p_service_lines, p_vaccine_lines
  );

  SELECT COALESCE(SUM(total_cents), 0) INTO v_services FROM invoice_service_lines WHERE invoice_id = p_invoice_id;
  SELECT COALESCE(SUM(total_cents), 0) INTO v_vaccines FROM invoice_vaccine_lines WHERE invoice_id = p_invoice_id;

  UPDATE invoices
     SET services_total_cents = v_services,
         vaccines_total_cents = v_vaccines,
         grand_total_cents    = v_services + v_vaccines
   WHERE id = p_invoice_id
  RETURNING * INTO v_invoice;

  RETURN v_invoice;
END;
$$;

GRANT EXECUTE ON FUNCTION replace_invoice_lines(uuid, jsonb, jsonb) TO service_role;
