# Minimal External Calendar Payloads for POPIA Compliance

Syncing full clinical notes, diagnoses, vaccine names, or medical-aid details to a third-party calendar (Outlook or Google) exposes protected patient health information outside the practice database. We decided to push only minimal scheduling data (`Visit: [Name/Initials]` + visit type and time slot) to the external calendar while keeping all clinical notes and patient details strictly inside the platform, and to treat external event deletions as `cancelled` rather than hard-deleting appointment history.

## Consequences

- Future integrations with Outlook or Google Calendar must never serialize clinical notes, DOBs, medical-aid numbers, or vaccine details into external event titles or descriptions.
- External deletions transition the in-app **Appointment** to `cancelled`, preserving the clinical and audit trail.
