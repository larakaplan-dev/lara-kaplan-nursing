-- Appointments: a scheduled practice visit for a Parent and zero or more Patients.
-- Consult Type and status are constrained here; invoices gain a nullable appointment_id.

CREATE TABLE appointments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id     uuid NOT NULL REFERENCES parents(id),
  starts_at     timestamptz NOT NULL,
  consult_type  text NOT NULL
    CONSTRAINT appointments_consult_type_check
    CHECK (consult_type IN ('Ante natal class', 'Bris', 'Consult Vaccine', 'Clinic')),
  status        text NOT NULL DEFAULT 'scheduled'
    CONSTRAINT appointments_status_check
    CHECK (status IN ('scheduled', 'completed', 'cancelled', 'no-show')),
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_appointments_starts_at ON appointments(starts_at);
CREATE INDEX idx_appointments_parent ON appointments(parent_id);

CREATE TRIGGER appointments_set_updated_at
  BEFORE UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Zero rows for an appointment is valid (e.g. an ante natal class with no baby yet).
CREATE TABLE appointment_patients (
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  patient_id     uuid NOT NULL REFERENCES patients(id),
  PRIMARY KEY (appointment_id, patient_id)
);

CREATE INDEX idx_appointment_patients_patient ON appointment_patients(patient_id);

ALTER TABLE invoices
  ADD COLUMN appointment_id uuid REFERENCES appointments(id);

CREATE INDEX idx_invoices_appointment ON invoices(appointment_id);

ALTER TABLE appointments         ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_patients ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_full_access"
  ON appointments FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

CREATE POLICY "authenticated_full_access"
  ON appointment_patients FOR ALL TO authenticated
  USING (true) WITH CHECK (true);
