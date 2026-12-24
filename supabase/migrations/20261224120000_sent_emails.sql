-- Sent Emails: auditable log of outbound email to Parents. No PDF blobs are stored;
-- the attachment is re-renderable from the invoice, so only its filename is kept.
-- template_id is a plain nullable column: Email Templates are not built yet.

CREATE TABLE sent_emails (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id           uuid NOT NULL REFERENCES parents(id),
  invoice_id          uuid REFERENCES invoices(id),
  appointment_id      uuid REFERENCES appointments(id),
  template_id         uuid,
  recipient_email     text NOT NULL,
  subject             text NOT NULL,
  body_text           text NOT NULL,
  attachment_filename text,
  status              text NOT NULL CHECK (status IN ('sent', 'failed')),
  error_message       text,
  provider_message_id text,
  sent_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_sent_emails_parent ON sent_emails(parent_id, sent_at DESC);
CREATE INDEX idx_sent_emails_invoice ON sent_emails(invoice_id);

ALTER TABLE sent_emails ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_read_only"
  ON sent_emails FOR SELECT TO authenticated
  USING (true);
