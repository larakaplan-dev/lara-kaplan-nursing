# Lara Kaplan Nursing

Domain language for a private pediatric nursing and vaccination practice.

## Language

**Parent**:
The guardian and account holder responsible for a **Patient**, and the recipient of invoices and practice emails.
_Avoid_: Client, guardian, customer

**Patient**:
An individual (typically a child, or a **Parent** themselves for adult services such as seasonal flu shots) receiving clinical care and **Vaccinations** under a **Parent** account.
_Avoid_: Child, client

**Vaccine**:
A billable immunization product in the practice catalog (for example, Hexaxim or MMR).
_Avoid_: Shot, jab, immunization

**Vaccine Lot**:
A physical batch of a **Vaccine** received into practice stock, identified by a batch number, expiry date, and remaining dose count.
_Avoid_: Batch, stock item, vial

**Stock Movement**:
An auditable change to a **Vaccine Lot**'s dose count—such as receiving stock, administering a **Vaccination**, reversing a deleted **Vaccination**, wastage, or manual adjustment.
_Avoid_: Stock log, inventory transaction

**Vaccination**:
The clinical administration of a **Vaccine** to a **Patient**, either drawn from a practice **Vaccine Lot** or recorded as third-party.
_Avoid_: Vaccine (when referring to the clinical event), vaccination record, jab

**Invoice**:
A billing statement issued to a **Parent** covering clinical services and/or **Vaccinations** for zero or more **Patients** under that **Parent** account (including pre-birth services such as an antenatal class).
_Avoid_: Bill

**Invoice Total**:
The grand total of an **Invoice**, always displayed regardless of payment status.
_Avoid_: Total Due (when referring to the full invoice amount)

**Total Paid**:
The amount paid on a **Paid** **Invoice**, equal to the **Invoice Total**.

**Total Due**:
The outstanding balance of an **Invoice**, equal to the **Invoice Total** while unpaid and zero once **Paid**.

**Paid**:
An all-or-nothing **Invoice** settlement status; partial payments are not supported.

**Payment Method**:
How a **Paid** **Invoice** was settled: `EFT / Card`, `Cash`, or `Cash at Clinic`.
_Avoid_: Payment type, tender

**Appointment**:
A scheduled practice visit for a **Parent** and zero or more **Patients** with a **Consult Type**, synced with the practitioner's external calendar.
_Avoid_: Booking, slot, calendar event

**Consult Type**:
The category of an **Appointment**: `Ante natal class`, `Bris`, `Consult Vaccine`, or `Clinic`.
_Avoid_: Visit type, appointment category, service type

**Email Template**:
A reusable message blueprint (subject, body, and variable placeholders) used to compose **Invoice**, **Appointment**, or general emails to a **Parent**.
_Avoid_: Canned response, snippet, macro

**Sent Email**:
An auditable record of an outbound email delivered from the platform to a **Parent**, optionally linked to an **Invoice** or **Appointment**.
_Avoid_: Outbox item, mail log
