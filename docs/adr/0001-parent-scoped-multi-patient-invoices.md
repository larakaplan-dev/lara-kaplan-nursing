# Parent-Scoped Multi-Patient Invoices

The original invoice model assumed one `patient_id` per invoice, which breaks both when a parent brings multiple siblings or gets vaccinated alongside their children (such as during flu season) and when billing pre-birth services (such as an `Ante natal class`) before a child **Patient** exists. We decided to scope invoices to a **Parent** and attribute service and vaccination lines to zero or more individual **Patients** under that parent, allowing pre-birth parent-only invoices as well as multi-patient family invoices.

## Considered Options

- **One invoice per patient**: Rejected because families visiting together (especially for seasonal flu shots) would receive multiple separate invoices for a single visit.
- **Separate adult-client entity**: Rejected to keep the existing `parents` / `patients` split intact; an adult receiving a vaccine is simply a **Patient** record under their own **Parent** account.

## Consequences

- `invoices.patient_id` must become nullable (or act as a primary/legacy reference), with `patient_id` attributed on invoice line items and rendered per line on the PDF when multiple patients appear.
- `create_invoice_with_lines` and `InvoiceBuilder` must support selecting unbilled **Vaccinations** across any **Patient** belonging to the selected **Parent**.
