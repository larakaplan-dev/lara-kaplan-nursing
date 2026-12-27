-- Email Templates: reusable subject/body blueprints with {{variable}} placeholders.
-- Appointment templates may only use POPIA-safe variables (see APPOINTMENT_SAFE_VARIABLES in
-- src/lib/emailTemplates.ts): parent_name, appointment_date, appointment_time, practice_*.

CREATE TABLE email_templates (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  category         text NOT NULL CHECK (category IN ('invoice', 'appointment', 'general')),
  subject_template text NOT NULL,
  body_template    text NOT NULL,
  is_default       boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- At most one default per category.
CREATE UNIQUE INDEX idx_email_templates_one_default
  ON email_templates(category) WHERE is_default;

CREATE TRIGGER email_templates_set_updated_at
  BEFORE UPDATE ON email_templates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE email_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_full_access"
  ON email_templates FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- sent_emails.template_id was a plain column until templates existed.
ALTER TABLE sent_emails
  ADD CONSTRAINT sent_emails_template_id_fkey
  FOREIGN KEY (template_id) REFERENCES email_templates(id) ON DELETE SET NULL;

-- Seed defaults. Appointment rows carry only POPIA-safe variables.
INSERT INTO email_templates (name, category, subject_template, body_template, is_default) VALUES
  ('Invoice', 'invoice',
   'Invoice {{invoice_number}} from {{practice_name}}',
   E'Dear {{parent_name}},\n\nPlease find attached invoice {{invoice_number}} for {{invoice_total}}.\n\nKind regards,\n{{practice_name}}\n{{practice_phone}}',
   true),
  ('Payment receipt', 'invoice',
   'Receipt for invoice {{invoice_number}}',
   E'Dear {{parent_name}},\n\nThank you for your payment. Please find attached your receipt for invoice {{invoice_number}} ({{invoice_total}}).\n\nKind regards,\n{{practice_name}}',
   false),
  ('Appointment confirmation', 'appointment',
   'Appointment confirmation: {{appointment_date}}',
   E'Dear {{parent_name}},\n\nThis is to confirm your appointment on {{appointment_date}} at {{appointment_time}}.\n\nAddress: {{practice_address}}\n\nPlease call {{practice_phone}} if you need to change it.\n\nKind regards,\n{{practice_name}}',
   true),
  ('Appointment reminder', 'appointment',
   'Reminder: appointment on {{appointment_date}}',
   E'Dear {{parent_name}},\n\nA friendly reminder of your appointment on {{appointment_date}} at {{appointment_time}}.\n\nAddress: {{practice_address}}\n\nKind regards,\n{{practice_name}}',
   false),
  ('General message', 'general',
   'Message from {{practice_name}}',
   E'Dear {{parent_name}},\n\n\n\nKind regards,\n{{practice_name}}\n{{practice_phone}}',
   true);
