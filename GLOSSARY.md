# Lara Kaplan Nursing

A private nursing practice that sees babies and their families: consults, vaccinations, growth and development checks, and billing the family for them.

## Language

### People

**Patient**:
A person who receives care from the practice. Any member of a family can be a **Patient**, including the **Parent** who pays, and including adults.
_Avoid_: Baby, child (a **Patient** is not necessarily either)

**Parent**:
The one person responsible for paying for a **Patient**'s care. Every **Patient** has exactly one **Parent**; a **Parent** can have many **Patients**.
_Avoid_: Guardians (plural, per patient), mom, client

### Appointments

**Appointment**:
One time slot the practice gives to one **Parent**, to see one or more of their **Patients**, whether planned ahead or a walk-in. Families seen at the same time each have their own **Appointment**.
_Avoid_: Booking, visit, event

**Clinic Visit**:
A type of **Appointment**: a consultation at the clinic.

**Consult**:
A type of **Appointment**: a consultation somewhere other than the clinic, usually the family's home.
_Avoid_: Using "consult" for any **Appointment** in general

**No Charge**:
A completed **Appointment** the practice has chosen not to bill for, so it needs no **Invoice**.

**Appointment Log**:
The list of all **Appointments** in a period, with what was charged for each and whether it is **Paid**. It replaces the practice's tracking spreadsheet.
_Avoid_: Consult log, tracker, "log" alone (the audit log is something else)

**Outlook Event**:
An entry in the practice's Outlook calendar. It either shows an **Appointment** or is something else, such as a personal commitment, which is never an **Appointment** unless Lara makes it one.
_Avoid_: Using "event" for an **Appointment**

### Vaccine stock

**Batch**:
Doses of one vaccine that share one batch number and one expiry date. A later delivery of the same batch adds to it.
_Avoid_: Lot, delivery (one **Batch** can arrive in several deliveries)

**Stock on Hand**:
The number of doses of a **Batch**, or of a vaccine across its **Batches**, that the practice holds: the sum of its **Stock Movements**.
_Avoid_: Inventory level, quantity

**Stock Movement**:
A permanent record of doses entering or leaving a **Batch**: received, given, wasted, expired or corrected. A mistake is put right by a further **Stock Movement**, never by changing an old one.
_Avoid_: Transaction, adjustment

### Invoicing

**Invoice**:
A bill to one **Parent** for care given to one or more of their **Patients**, on one or more dates.
_Avoid_: Family invoice (as a separate kind of invoice), patient's invoice

**Invoice Line**:
One charge on an **Invoice**, always for exactly one **Patient**. A single fee for an **Appointment** the family shared is one line, on one of those **Patients**.

**Sent**:
An invoice status: the practice has given the **Invoice** to the **Parent**, by email or any other way. It does not mean the **Parent** received it.
_Avoid_: Delivered

**Receipt**:
The document showing that an **Invoice** is **Paid**. It is the same **Invoice**, not a separate record.

### Email

**Email Template**:
The practice's standard wording for one kind of email to a **Parent**: invoice, receipt, payment reminder or **Appointment** details. Lara reviews and can change the filled-in email before it goes.

### Invoice payment terms

**Invoice Total**:
The invoice's grand total. Always shown, whatever the payment status.
_Avoid_: Total Due (when meaning the grand total)

**Total Paid**:
The amount paid against an invoice; shown only once the invoice is **Paid**, and then equal to the **Invoice Total**.

**Total Due**:
The outstanding balance: equal to the **Invoice Total** while unpaid, and R 0.00 once **Paid**.

**Paid**:
An invoice status that is all-or-nothing. There is no partial payment.
_Avoid_: Partially paid

**Payment Method**:
How a **Paid** **Invoice** was paid: EFT, cash or card. An **Invoice** has one **Payment Method**, never a mix.
_Avoid_: "Paid at clinic" (says where, not how)
