-- Outlook calendar sync (ADR-0003): link appointments to their Graph event, and let
-- unlinked external Outlook events be promoted into appointments without duplication.

ALTER TABLE appointments
  ADD COLUMN external_event_id text,
  ADD COLUMN external_etag     text;

CREATE UNIQUE INDEX idx_appointments_external_event
  ON appointments(external_event_id) WHERE external_event_id IS NOT NULL;

-- Outlook events with no matching appointment. Delta sync only reports changes, so
-- they are stored until the practitioner links them to a Parent (or they are deleted).
CREATE TABLE external_calendar_events (
  id         text PRIMARY KEY,           -- Graph event id
  subject    text,
  starts_at  timestamptz NOT NULL,
  ends_at    timestamptz,
  synced_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_external_calendar_events_starts_at ON external_calendar_events(starts_at);

ALTER TABLE external_calendar_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_read_only"
  ON external_calendar_events FOR SELECT TO authenticated
  USING (true);
