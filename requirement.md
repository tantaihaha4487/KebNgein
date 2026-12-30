# KebNgein (เก็บเงิน)

Version: 1.0 draft  
Status: Full product requirements  
Primary UI language: Thai-first  
Deployment target: Self-hosted through Cloudflare Tunnel
Product type: Student money collection web app

## 1. Summary

KebNgein (เก็บเงิน) is a web app for collecting money from students, organized into separate cohort groups (รุ่น, e.g. ปี 1–4) inside one deployment. See §35.

The app supports:

- Regular recurring money requests called `เรียกเงิน`
- One-time urgent money requests called `เรียกเงินด่วน`
- Multi-cohort groups with Super admins (system-wide) and Group admins (per cohort)
- Ubon Ratchathani University Google account login only (`@ubu.ac.th`)
- First-login onboarding with PDPA consent and 11-digit student ID verification
- Admin-managed student records through manual entry and CSV import
- PromptPay QR payment instructions
- Email notifications through Resend
- Member slip upload with client-side OCR assistance
- Admin payment review
- Credit/debt carry-over for overpayments and underpayments
- CSV export with selectable fields
- Installable PWA shell

The app is not a payment gateway. Real payment confirmation is based on PromptPay transfer slip upload, OCR assistance, duplicate warnings, and final admin approval.

## 2. Problem

Student money collection often happens through chat messages, repeated reminders, QR screenshots, and manual spreadsheets. This causes:

- Members forgetting to pay
- Admins repeatedly sending QR codes and details
- Confusing payment status tracking
- Lost payment slips
- Duplicate slip submissions
- Unclear overpayment/underpayment handling
- No reliable history of who paid, who is late, and why money was requested

KebNgein centralizes collection, notification, payment proof, review, and reporting in one app.

## 3. Goals

### 3.1 Product goals

- Let Super admins manage several cohort groups in one system, and Group admins manage their own cohort
- Let admins create multiple recurring billing cycles
- Let admins create urgent one-time collections for all active members of a cohort, and let Super admins create one request across cohorts
- Let members see what they owe and how to pay
- Generate PromptPay QR codes with amount support
- Send friendly Thai-first email notifications
- Embed PromptPay QR in email and include a payment-page link fallback
- Let members upload payment slips
- Use OCR to assist review, not auto-approve payments
- Let admins approve/reject payment slips
- Track overpayment credit and underpayment debt
- Let admins export collection/payment data as CSV with selectable fields
- Keep the app responsive and installable as a PWA

### 3.2 Technical goals

- Use Next.js App Router for frontend and backend
- Use TypeScript
- Use Bun as the package/runtime workflow where possible
- Use MongoDB with Mongoose
- Use persistent MongoDB in production and local MongoDB for development
- Use NextAuth/Auth.js with Google provider
- Use Resend for email delivery
- Use a server-side scheduler for recurring cycle and background job processing
- Use a MongoDB-backed notification queue
- Keep secrets in environment variables only
- Keep admin-configurable business defaults in app settings

## 4. Non-goals

Version 1 will not include:

- Bank API integration
- Automatic bank transfer verification
- Payment gateway checkout
- Wallet withdrawals
- Multi-university support
- Native mobile app
- Push notifications
- Offline money actions
- In-app chat
- Complex accounting beyond member credit/debt carry-over (fund-level expense tracking is now in scope; full accounting remains out of scope)
- Account deletion or PDPA data export workflows

Account deletion/export is out of scope for v1 and must be revisited before real production use beyond a class/demo deployment.

## 5. Tech Stack

### 5.1 Required stack

- Runtime/package workflow: Bun
- Frontend/backend: Next.js App Router
- Language: TypeScript
- Database: MongoDB
- ODM: Mongoose
- Production database: persistent MongoDB (self-hosted or Atlas)
- Local development database: local MongoDB
- Authentication: NextAuth/Auth.js with Google provider
- Email: Resend
- PromptPay QR:
  - `promptpay-qr` for PromptPay payload generation
  - QR image generation suitable for web page display and email embedding
- OCR: `tesseract.js`, client-side
- Styling: Tailwind CSS
- UI components: shadcn/ui
- Browser E2E tests: Playwright
- Business/API tests: Node.js built-in `node:test`

### 5.2 Environment variables

The deployment environment uses the following variables. See [the development
guide](AGENTS.md) for the full list.

- `MONGODB_URI`
- `AUTH_SECRET`
- `AUTH_URL`
- `AUTH_GOOGLE_CLIENT_ID`
- `AUTH_GOOGLE_CLIENT_SECRET`
- `APP_URL`
- `ADMIN_EMAILS`
- `CRON_SECRET`
- `RESEND_API_KEY` and `EMAIL_FROM` when email is enabled

Tests require a dedicated `MONGODB_TEST_URI`.

Business settings must not require env changes except provider credentials and bootstrap values.

Secrets and provider credentials must never be editable from the admin UI.

### 5.3 Admin-configurable settings

Admins can configure business defaults in the app. Settings are split into system settings (Super admin) and per-cohort settings (Group admin of that cohort, or Super admin); see §35.5 for which setting lives where.

Settings include:

- PromptPay with its own activation switch, ID, and optional recipient name
- Bank account transfer with its own activation switch, bank name, 9–15 digit account number, and account holder name
- Default email template
- Include admins in collections toggle
- Admin slip-submission email toggle
- Recurring cycle default send time
- Email sending enabled toggle
- OCR enabled toggle
- Automatic recurring cycle generation toggle
- PWA/app display business labels if needed

Rules:

- All settings changes require AuditLog entries.
- Payment-critical settings, especially PromptPay ID and bank account settings, require confirmation.
- PromptPay ID and bank account number changes must show masked preview before saving.
- PromptPay ID must validate accepted Thai PromptPay formats, such as phone number or national ID format; bank account transfer requires all three fields (`bankName`, 9–15 digit `bankAccountNumber`, `bankAccountName`) when configured.
- The bank picker shows each preset bank's logo in an equally sized slot and allows a custom bank name through the Other option.
- Both channels start off. A cohort admin must enable each channel and save it with valid details. Only enabled channels appear to members and in payment emails. Turning a channel off retains the saved details for later reactivation.
- Cohorts saved before activation switches were introduced keep their details and start with the affected channels off until an admin enables them. Before rollout, review existing payment destinations and re-enable the intended channels before resuming payment notices.
- Technical secrets stay environment-only.

## 6. Deployment Requirements

### 6.1 Self-hosted deployment

The production target is a self-hosted Next.js server behind Cloudflare Tunnel.
See the [self-hosting guide](docs/SELF_HOSTING.md) for setup and verification.

Production must use:

- A production Next.js server (`bun run build`, then `bun run start`)
- Cloudflare Tunnel with a stable public HTTPS hostname
- Persistent MongoDB storage (self-hosted or Atlas), including GridFS files
- Server-side timers/cron calling the protected cron routes
- Resend API

Local development may use:

- Local MongoDB
- Local `.env` values
- Local disabled email/OCR toggles if useful for development

### 6.2 Cron routes

Cron routes must be protected by `CRON_SECRET`.

Required cron jobs:

- Recurring billing cycle generation, daily at 08:00 Asia/Bangkok
- Notification queue processing, every five minutes

Configure the server scheduler to call the cron endpoints on the local origin
with the bearer secret. Verify both jobs run on schedule. Overdue payments are
identified from their due date and payment status at read time.

Manual admin fallback must exist for:

- Running due billing cycles
- Retrying failed notification jobs

## 7. PWA Requirements

The app must be installable as a PWA.

V1 PWA scope:

- Web app manifest
- App name: `KebNgein`
- Theme color matching the design
- Placeholder KebNgein icons are acceptable
- Default Next.js logos must not be used as final PWA icons
- No offline money actions
- No push notifications in v1

## 8. Users and Roles

### 8.1 Admins

Admins are split into Super admins (every cohort) and Group admins (their own cohort only). §35.4 defines the exact split. The list below is the full admin capability set; Group admins hold it only inside their own cohort, and Student Record management, pending-queue resolution, and admin appointment are Super-admin only.

Admins can:

- Manage all student records
- Approve/reject pending onboarding users
- Grant/revoke admin role for other active users
- Create/edit/cancel collections
- Create/pause/resume billing cycles
- Configure business settings
- Review payment slips
- Approve/reject payments
- Manually adjust member credit/debt balance with reason
- View all dashboards, notification logs, audit logs, and exports

Rules:

- The app must prevent removing the last Super admin.
- Admins can also be payable members if they have a linked Student Record.
- Including payable admins in collections is controlled by a per-cohort setting.
- Default setting: include admins in collections = enabled.
- Bootstrap Super admins from `ADMIN_EMAILS` may auto-activate after PDPA/student ID entry to avoid first-admin lockout.
- A bootstrap Super admin without a Student Record can manage the app but belongs to no cohort and cannot be included as a payable member until linked to a Student Record.

### 8.2 Member / Student

Members are active linked users with a verified UBU Google account and a linked Student Record.

Members can:

- Sign in with Google
- Complete onboarding
- View their payment dashboard
- View PromptPay QR and payment details
- Upload payment slips
- Enter paid amount manually
- See OCR result status if available
- See payment status
- See rejection reason and resubmit when rejected
- See their credit/debt balance and balance history

Members cannot:

- Create collections
- Manage settings
- See other members' private slips
- Approve/reject payments
- Access admin dashboards

### 8.3 Pending User

Pending users are signed-in UBU users who completed onboarding but are not yet active.

Pending users can:

- View pending approval status
- Retry student ID submission if rejected

Pending users cannot:

- Access member payment dashboard
- Receive payable collection records
- Upload slips

## 9. Authentication Requirements

### 9.1 Google sign-in flow

1. User clicks sign in with Google.
2. The app starts the NextAuth/Auth.js Google OAuth flow.
3. Google redirects back to the app callback route.
4. Backend validates eligibility.
5. Session is created only after validation passes.

### 9.2 Google provider setup

The Google provider must be configured with:

- `hd=ubu.ac.th`
- `prompt=select_account`

Important rule:

- `hd=ubu.ac.th` is only a Google UI hint.
- Backend validation must still enforce the email domain.

### 9.3 Backend sign-in validation

Sign-in must be rejected if:

- Provider is not Google
- Google email is not verified
- Email does not end with `@ubu.ac.th`

Allowed example:

- `student.name@ubu.ac.th`

Rejected examples:

- `student@gmail.com`
- `student@other.ac.th`
- Unverified Google email

## 10. Onboarding Requirements

Onboarding is required after first successful UBU Google sign-in.

### 10.1 Onboarding steps

1. Show PDPA/privacy consent screen.
2. User must accept before continuing.
3. Store PDPA consent timestamp and policy version.
4. Ask for 11-digit student ID.
5. Validate student ID format.
6. Match student ID against Student Records.
7. If matched and available, link Google account to Student Record and set account active.
8. If not matched, create pending account for admin review.
9. If already linked, create pending review state instead of linking automatically.

### 10.2 PDPA consent

Store:

- `pdpaConsentAt`
- `pdpaConsentVersion`

Draft Thai consent copy should be included in the app and replaced later if official wording exists.

Draft copy:

```txt
ระบบ KebNgein จำเป็นต้องเก็บข้อมูลบัญชี Google, อีเมล, ชื่อ, รหัสนักศึกษา, ข้อมูลรายการเก็บเงิน, สถานะการชำระเงิน และหลักฐานสลิป เพื่อใช้สำหรับจัดการการเก็บเงินภายในกลุ่มนักศึกษาเท่านั้น

ข้อมูลนี้จะถูกใช้โดยผู้ดูแลระบบเพื่อยืนยันตัวตน ติดตามสถานะการชำระเงิน ตรวจสอบหลักฐาน และจัดทำรายงานที่เกี่ยวข้อง

การกดยินยอมหมายถึงคุณรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลดังกล่าวตามวัตถุประสงค์นี้
```

### 10.3 Student ID validation

Rules:

- Must be exactly 11 digits
- Numeric characters only
- Trim spaces before validation
- Reject letters, symbols, shorter values, and longer values

### 10.4 Matched student behavior

If student ID matches an available Student Record:

- Link user account to the record
- Mark Student Record as linked
- Set user status to active
- Let user access member dashboard

### 10.5 No-match behavior

If student ID does not match any Student Record:

- Create or keep user account as pending
- Store submitted student ID
- Show admin approval required state
- Prevent member dashboard access
- Show pending state until admin approves/rejects

### 10.6 Already-linked behavior

If student ID is already linked to another active account:

- Do not auto-link
- Mark request as pending review
- Show safe message to user
- Let admin resolve manually

### 10.7 Pending approval queue

Super admins must have a dedicated pending user queue. It also shows the cohort implied by the submitted student ID prefix.

Queue must show:

- Google display name
- Google email
- Submitted student ID
- Submitted time
- Current status
- Approve action
- Reject action with reason

If rejected:

- User sees rejection reason
- User can retry student ID entry

If approved:

- Admin may create/link a Student Record
- User becomes active

### 10.8 Account relinking

One 11-digit student ID can link to only one active user account at a time.

Admins can unlink/relink a Student Record when a student changes Google account or a wrong account was linked.

Rules:

- Relink requires confirmation
- Relink requires AuditLog entry
- Relink must preserve payment history

## 11. Student Records and Members

### 11.1 Student Record fields

Required fields:

- Student ID
- Student full name
- Optional nickname
- Optional roster email
- Status: available, linked, disabled
- Effective cohort (derived from the student ID prefix, or a Super-admin override; see §35.3)
- Linked user ID if linked
- Created date
- Updated date

Display rules:

- App display name should prefer Google profile name.
- CSV/export and admin views should include both Google profile name and Student Record full name when available.

### 11.2 Manual add/edit

Super admins can manually add/edit Student Records. Group admins can view their own cohort's records read-only.

Rules:

- Student ID must be unique
- Edits require AuditLog entry
- Linked records must not be edited in a way that breaks identity history

### 11.3 CSV import

Super admins can import Student Records from CSV.

Required CSV columns:

- `studentId`
- `fullName`

Optional CSV columns:

- `nickname`
- `email`

Rules:

- Validate all rows before writing
- Reject whole file if any row is invalid
- Show row-level errors
- Reject duplicate student IDs inside the CSV
- Reject student IDs already existing in database
- Do not partially import valid rows from an invalid file
- Reject a row whose student ID prefix maps to a cohort that does not exist (§35.10)

### 11.3.1 REG roster import

Super admins can also import Student Records from the roster file downloaded from UBU REG
(`reg3.ubu.ac.th/registrar/studentByProgram.asp`, the Word icon above the roster table). The
download is named `.doc` but is RTF with Thai text in code page 874. It holds one table with the
columns ลำดับ, รหัสประจำตัว, ชื่อ and สถานภาพ (a numeric status code), plus a legend of status codes.

Rules:

- The import is a two-step flow: a preview that writes nothing, then an explicit confirmation.
  The server parses and plans the file again on confirmation; it never trusts the preview.
- Only students still enrolled are imported: status 10 (กำลังศึกษา), 11 (รักษาสภาพนักศึกษา),
  12 (ลาพักการศึกษา) and 13 (ขอผ่อนผันชำระค่าธรรมเนียม). Every other status, such as 60 (ลาออก)
  or 70 (ไม่มารายงานตัว), is skipped and listed in the preview with its status.
- A student ID that already exists is skipped and its record is left untouched, so a newer
  download of the same roster can be imported again. This differs from CSV import (§11.3), which
  rejects the file.
- `fullName` is stored as REG writes it, including the title (นาย, นางสาว). `nickname` and
  `email` are not in the file and stay empty.
- The whole file is rejected, with row-level errors, if it is not a REG roster, a student ID is
  invalid, a name is missing, or a student ID appears twice in the file.
- The whole file is rejected if an enrolled student's ID prefix maps to a cohort that does not
  exist (§35.10). Cohorts are never created by import.
- Limits: 5 MB and 10,000 students per file.
- An import that adds at least one student writes one `students_imported` audit entry with the
  counts added and skipped. It never stores names or the file.

### 11.4 Member activation

Only active linked users can become payable members.

Imported Student Records are eligibility data until the student logs in and links their account.

### 11.5 Member deactivation/archive

Admins can archive/deactivate members.

Rules:

- Deactivated members are excluded from future collections
- Existing payment records remain as-is
- Past collection history remains visible
- Deactivation requires AuditLog entry

No account deletion workflow is required in v1.

## 12. Collection Model

Collections are payment requests for all included active members of one cohort.

Collection types:

- `recurring`: generated by a billing cycle (`เรียกเงิน`)
- `urgent`: manually created one-time request (`เรียกเงินด่วน`)

Collection statuses:

- `draft`
- `active`
- `completed`
- `cancelled`

Required fields:

- Type
- Title
- Optional reason/description for recurring
- Required reason for urgent
- Amount per member
- Due date
- Status
- Created by admin or system
- Created date
- Updated date
- Included member snapshot
- Notification summary

Rules:

- Every collection belongs to exactly one cohort (`groupId`).
- Every active member of that cohort is included by default.
- Admins are included only if the cohort's setting is enabled and they have a linked Student Record.
- Amount is the same for every included member before credit/debt adjustments.
- Amounts must support decimals/satang.
- Collection membership must be snapshotted at creation time.
- New members are not auto-added to existing collections.
- Admins can manually add a late active member to an active collection.
- Admins can remove a member from an active collection only if that member has no submitted or paid slip.

## 13. Billing Cycle Requirements (`เรียกเงิน`)

### 13.1 Overview

Billing cycles create recurring collections automatically.

The system supports multiple active billing cycles.

### 13.2 Billing cycle fields

Required fields:

- Cycle name
- Collection title template or title
- Amount per member
- Interval in days
- Start date
- `dueInDays`
- Optional description/reason
- Active/inactive status
- Last run date
- Next run date

Rules:

- Billing cycles run until paused.
- No end date is required in v1.
- `dueInDays` is configurable per cycle.
- Default `dueInDays`: 3 days.

### 13.3 Automatic execution

Recurring cycles run automatically through the server scheduler hitting a secret-protected API route.

When a cycle is due:

- Create one active collection
- Snapshot included members
- Apply member credit/debt balances to each payment
- Create payment records
- Auto-cover payments fully covered by credit
- Enqueue notification jobs for members with net amount due above 0
- Do not create duplicate collections for the same cycle/date window

Generated recurring collections should auto-send notifications through the background notification queue.

### 13.4 Manual fallback

Admins must have a manual `Run due cycles` action.

Manual run must use the same business logic as cron.

### 13.5 Editing cycles

Admins can edit future cycle settings.

Rules:

- Editing a cycle must not rewrite past collections.
- Existing active collections keep their own stored fields unless admin edits the collection directly.
- Cycle pause/resume requires AuditLog entry.

### 13.6 Default send time

Default recurring cycle send time:

- 08:00 Asia/Bangkok

The send time can be configured later in admin settings.

## 14. Urgent Collection Requirements (`เรียกเงินด่วน`)

### 14.1 Overview

Urgent collections are one-time manual requests outside regular cycles.

Rules:

- Created by that cohort's admins (Super admins can also create a cross-cohort request; see §35.7)
- Applies to all active included members of the cohort
- The admin chooses the cohort receiving account (default) or the system receiving account for this collection.
- Requires amount, title, reason, and due date
- Due date is required and defaults to today
- Does not repeat automatically

### 14.2 Confirmation

Before creating an urgent collection, admin must see a confirmation summary.

Summary must include:

- Member count
- Total expected amount before credit/debt adjustments
- Due date
- Reason
- The selected receiving channels, including each recipient name, bank name where applicable, and masked identifiers
- Email preview using the cohort's template
- Notification send behavior

Admin must confirm before collection creation and notification enqueue. Validate the selected account and
compare the destination with the preview on the server. An unavailable account blocks creation, and a
changed destination requires a new preview and confirmation.

### 14.3 After confirmation

System must:

- Create the collection
- Snapshot included members and the confirmed payment destination
- Apply credit/debt balances
- Create payment records
- Auto-cover payments fully covered by credit
- Enqueue email notification jobs where needed
- Show result summary

The stored payment destination supplies payment instructions, QR codes, collection emails, and both
manual and queued external slip verification. A payment added retroactively follows its collection's
destination. Collections without a destination snapshot, including automatic cycles, use the cohort's
settings. Slip verification remains advisory.

## 15. Collection Editing and Cancellation

### 15.1 Editing active collections

Admins can fully edit active collections.

If amount changes after some members submitted or paid:

- Update unpaid payment records only
- Keep submitted, pending, paid, and rejected payment amount snapshots unchanged
- Add AuditLog entry

Admin can edit:

- Title
- Reason/description
- Due date
- Amount, with the rule above

### 15.2 Edit notifications

Editing a collection must not automatically email members.

The UI should show affected members and provide manual resend action.

### 15.3 Cancellation

If admin cancels a collection:

- Before confirming, show a preview listing every member who will get credit or debt back, with the amounts and totals
- Return balance effects for payments where no cash was approved (`unpaid`, `rejected`, `pending_review`, `paid_by_credit`): credit that was consumed goes back to the member, and debt that was carried in is restored as debt. These go through the balance ledger, once per payment.
- `paid` payments (cash approved) are not changed; that money stays in the cohort fund, and any real refund is recorded manually as a treasury expense
- Mark collection as cancelled
- Freeze payment records as read-only (no slip upload, credit use, approval, or rejection)
- Keep slips/history/audit logs
- Exclude cancelled collection from unpaid totals
- Require a cancellation reason and an AuditLog entry

### 15.4 Completion

When every included payment is paid, paid by credit, or otherwise resolved, the collection should auto-complete.

Admin can still manually close/cancel according to status rules.

## 16. Member Payment Requirements

### 16.1 Member dashboard priority

Member dashboard should show:

1. Unpaid/rejected items first, sorted by soonest due date
2. Pending review payments
3. Current credit/debt balance
4. Balance history
5. Paid history

### 16.2 Payment detail page

Payment detail must show:

- Collection title
- Amount before balance adjustment
- Credit/debt applied
- Net amount due
- Due date
- Reason
- PromptPay QR (when PromptPay is enabled)
- PromptPay ID masked/visible as appropriate for payment
- Bank account transfer details (bank name, formatted account number, account name, copy account number action) when enabled. Show a tab switcher when both channels are enabled.
- Payment instructions
- Upload proof/slip form
- Current payment status
- Rejection reason if rejected

### 16.3 PromptPay QR

QR requirements:

- Use the enabled PromptPay ID from the collection's payment destination, or the cohort's setting for a collection without a snapshot
- Include net amount due when supported
- Be visible on payment page
- Be embeddable in email
- Provide fallback text payment instructions

### 16.4 Slip upload

Member can submit:

- Slip/proof image
- Paid amount input, required
- Optional member note

Rules:

- Member can only submit for their own payment
- File must be image format
- Accepted image formats: JPEG, PNG, WebP
- Maximum file size: 5 MB
- Client should compress image before upload while preserving review/OCR readability
- Store slip data with Mongo-backed storage
- Rejected payments can be resubmitted
- One active slip submission is reviewed at a time
- A payment in review accepts up to five successful uploads in that review round, including the initial slip.
  An admin rejection allows the member to start a new round.
- Previous submissions and their files remain in the payment history, including after the upload limit is reached.

### 16.5 OCR assistance

OCR is client-side using `tesseract.js`.

OCR should try to extract:

- Amount
- Transfer date/time
- Transaction/reference ID
- Receiver/account text when visible

Rules:

- OCR assists only.
- OCR never auto-approves payment.
- Admin approval remains required.
- OCR failure must not block slip submission.
- Members still manually enter paid amount.
- Admin corrects OCR fields during review if needed.
- Raw OCR text should be stored for review/debugging.

### 16.6 Duplicate slip detection

The app should detect possible duplicate slips by:

- Exact image hash
- OCR transaction/reference ID when available

Image hashes and client OCR are advisory within the cohort. Slip submission and replacement
remain available. At upload, read the Thai bank verification QR on the server and validate
its format and checksum. Use the exact sending bank code and transaction reference, retaining
case and leading zeroes. Show the reference, whether OCR agrees, and exact duplicate signals on the
authorized admin review page. A successful member upload confirms receipt without disclosing the duplicate signals.

## 17. Payment Review Requirements

### 17.1 Payment statuses

Payment statuses:

- `unpaid`
- `pending_review`
- `paid`
- `paid_by_credit`
- `rejected`
- `overdue`

Overdue behavior:

- Unpaid/rejected payments become overdue when due date passes
- Overdue should show automatically in dashboards
- No automatic overdue email is sent
- Admin can manually resend notification if needed

### 17.2 Admin review dashboard priority

Admin dashboard should show pending slip reviews first.

Then show:

- Active collection summary
- Quick actions
- Notification failures
- Recent audit entries if useful

### 17.3 Review list

Admins can filter payment reviews by:

- Collection
- Status
- Member name
- Student ID
- Duplicate warning
- Amount mismatch
- Overdue state

### 17.4 Approve payment

When admin approves:

- Payment status becomes `paid`
- Store reviewer admin ID
- Store reviewed timestamp
- Store OCR fields used for review
- Store actual paid amount
- Apply overpayment/underpayment balance update if needed
- Add AuditLog entry

Admin may approve amount mismatch with warning.

- Individual approval defaults to the member-submitted amount (or the amount due
  if unavailable). The original amount is displayed as text. The reviewer explicitly opens the amount
  editor, which has no approval action, and reviews a valid new amount before the
  same dialog returns to a read-only confirmation. The final confirmation names
  the actual amount; the preview shows the original, delta, and debt/credit impact.
  Cancelling the edit, choosing the original amount, closing the dialog, or changing
  the slip discards transient edits. Unchanged approvals retain the existing single
  confirmation and bank-review requirements.

- A confirmed transaction reference can settle only one payment across all cohorts. Claim
  it atomically with the paid status. A duplicate keeps its current status and the error
  reveals only that the reference has already been used. One transfer pays one payment:
  there is no override. A member who combined several payments in one transfer is rejected
  and asked to transfer separately; the upload form and the review page say so.
- When the same reference is already claimed under a different sending bank code (a mistyped
  code or a slip printed with another bank), the approval stops with a warning. The admin may
  approve individually after confirming it is a different transfer; the confirmation is
  logged. Bulk approval skips such payments.
- When the QR is unreadable, the admin confirms checking the bank deposit and either
  confirms the sending bank code and reference (OCR can prefill it) or records a reason
  for approving without a reference. Log the reference source and any exception reason.
- Bulk approval requires a readable QR, no discrepancy between QR and any available OCR
  reference, no duplicate warnings, and an exact amount. The admin verifies that funds arrived.

### 17.5 Reject payment

When admin rejects:

- Payment status becomes `rejected`
- Admin must enter rejection reason
- Member sees rejection reason
- Member can resubmit proof
- Rejection email is sent to member
- Add AuditLog entry

### 17.6 Review emails

Member review emails:

- Rejected payment email: required
- Approved payment email: not required in v1

Admin review emails:

- Queue one admin notice per recipient when a slip starts a review round. Replacements within
  the round update the active slip. After the slip and its retry record commit, acknowledge
  receipt even if a history, audit, or notice write is delayed. The scheduler retries those
  writes without a replacement upload, and missing notice jobs are restored without resetting
  already-delivered jobs. A queued notice uses the latest submitted amount in its round and
  is cancelled when the round is no longer pending.
- Deliver the notice only if the queued recipient is still an active Super admin or an active
  Group admin of that cohort when the email is sent.
- Default setting: enabled
- Recipients: the cohort's Group admins, or Super admins when the cohort has none (§35.13)
- Setting can disable admin slip-submission emails

## 18. Credit/Debt Balance Requirements

The app must track member balance for overpayments and underpayments.

### 18.1 Balance meaning

Positive balance:

- Member has credit from overpayment or admin adjustment
- Credit reduces future net due

Negative balance:

- Member has debt from approved underpayment or admin adjustment
- Debt increases future net due

### 18.2 Automatic balance updates

When admin approves payment:

- If paid amount > net amount due, store overpayment as credit
- If paid amount < net amount due and admin still approves, store difference as debt
- If paid amount equals net amount due, no balance change

### 18.3 Applying balance to future collections

When creating payment records:

- Start with collection amount
- Apply existing member balance
- Store original amount
- Store credit/debt applied
- Store net amount due
- Store resulting balance impact

If credit fully covers new due:

- Mark payment as `paid_by_credit`
- Create ledger/audit entry
- Do not send payment request email for that payment

### 18.4 Manual balance adjustment

Admins can manually adjust member balance.

Rules:

- Reason is required
- AuditLog entry is required
- Adjustment appears in member balance history

### 18.5 Balance history

Members and admins should see balance history.

History should include:

- Date
- Source type: overpayment, underpayment, credit applied, admin adjustment
- Related collection/payment if any
- Amount change
- Resulting balance
- Admin reason if manual

### 18.6 Member-initiated credit use (web only)

§18.3 applies credit only at payment creation, and always exhausts it against the new bill.
Credit that arrives afterwards — an approved overpayment (§18.2) or an admin adjustment
(§18.4) — therefore strands next to payments that are still open. Members must be able to
spend it themselves.

On an open payment (`unpaid` or `rejected`), the member can apply their credit:

- Applied amount is `min(positive balance, net amount due)` — one action, no amount entry
- Only positive balance is usable; debt is never moved by a member action
- Takes effect immediately, with no admin review — the credit is already system-verified
- Reduces net amount due; leftover credit stays on the balance
- If it fully covers the remainder, the payment becomes `paid_by_credit`
- Writes a `credit_applied` ledger entry and an AuditLog entry
- Not available while a payment is `pending_review`, `paid`, or `paid_by_credit`

Concurrency: applying credit must be guarded so a repeated submission cannot spend the same
credit twice. There are no multi-document transactions, so the payment update is conditional
on the net amount due the credit was computed against; a losing request is rejected and
retried rather than applied.

Applying credit is a web-only action. Emails must never carry a one-click apply link — a
balance change must not be triggerable from an inbox without an authenticated session.

### 18.7 Credit-available notice

When credit arrives while the member has at least one open payment, queue a `credit_available`
email:

- Triggered from the credit-increasing paths only (approved overpayment, positive admin
  adjustment) — never at collection creation, where spendable credit is always zero
- Fixed (non-customizable) template, unlike the collection notice
- States the balance and lists outstanding payments
- Links to the payment page; contains no apply action
- Best-effort: a failure to queue must not roll back the balance change

## 19. Email Notification Requirements

### 19.1 Email provider

Use the Resend API. Configure `EMAIL_FROM` with a sender on a domain verified in
the Resend account before enabling email notifications.

### 19.2 Email format

Emails must include:

- HTML version
- Plain-text fallback

Collection notification emails must include:

- Member name
- Collection title
- Amount before adjustment
- Credit/debt applied if any
- Net amount due
- Reason
- Due date
- PromptPay QR embedded in HTML email when PromptPay is enabled
- Login-required payment page link as fallback
- Payment instructions for the cohort's enabled channels
- When bank transfer is enabled, show the bank name and any known logo alongside selectable account details in an open passbook. Use the known bank's colors with contrasting text and a neutral palette for other banks. The pages stack on narrow screens. Keep the transfer details readable when images are blocked.

Tone:

- Thai-first
- Friendly
- Playful but clear
- Not threatening

### 19.3 Email cadence

Automatic collection emails:

- Initial collection notification only
- No automatic due-day reminder
- No automatic overdue reminder

Manual resend:

- Admin can manually resend notifications

Other emails:

- Rejected payment email to member
- Slip-submission email to the cohort's admins when enabled

### 19.4 Cohort email template

Each cohort has one default template, edited by that cohort's admins.

There is no per-collection template override in v1.

Template editor must provide:

- Text editor
- Placeholder help list
- Live preview with sample payment data and the actual collection notice layout. Render the draft subject, body and enabled channels, mask payment identifiers, and use a demo QR that cannot initiate payment.
- Validation for unknown placeholders

Unknown placeholders must block save/send.

Required placeholders:

- `{memberName}`
- `{amount}`
- `{originalAmount}`
- `{balanceApplied}`
- `{netAmountDue}`
- `{collectionTitle}`
- `{reason}`
- `{dueDate}`
- `{paymentUrl}`
- `{promptPayId}`
- `{paymentChannels}`

Optional placeholders:

- `{appName}`
- `{cycleName}`
- `{studentId}`
- `{bankName}`
- `{bankAccountNumber}`
- `{bankAccountName}`

### 19.5 Recommended default email template

Subject:

```txt
เก็บเงิน: {collectionTitle} จำนวน {netAmountDue} บาท
```

Body:

```txt
สวัสดี {memberName}

มีรายการเก็บเงินใหม่: {collectionTitle}
ยอดตั้งต้น: {originalAmount} บาท
ยอดปรับจากเครดิต/ยอดค้าง: {balanceApplied} บาท
ยอดที่ต้องจ่าย: {netAmountDue} บาท
กำหนดจ่ายภายใน: {dueDate}

เหตุผล: {reason}

จ่ายผ่าน PromptPay: {promptPayId}
เปิดหน้าจ่ายเงินและอัปโหลดสลิปได้ที่: {paymentUrl}

จ่ายแล้วอย่าลืมอัปโหลดสลิปในระบบนะ
ขอบคุณมาก
```

## 20. Notification Queue Requirements

### 20.1 Queue backend

Use MongoDB-backed `NotificationJob` records.

Do not add Redis or a dedicated worker service in v1.

### 20.2 Queue processing

The server scheduler calls a secret-protected API route to process queued notifications.

Manual admin fallback must allow retrying failures.

### 20.3 Job statuses

Notification job statuses:

- `queued`
- `processing`
- `sent`
- `failed`
- `cancelled`

### 20.4 Retry policy

Failed jobs get up to 3 automatic attempts.

After 3 attempts:

- Store final error
- Show as failed/retryable in admin notification log
- Admin can manually retry

### 20.5 Notification log page

Admins need a notification log page showing:

- Queued jobs
- Sent jobs
- Failed jobs
- Retryable jobs
- Recipient
- Collection/payment context
- Error message
- Resend provider message ID when available

## 21. Admin Dashboard Requirements

Admin dashboard priority:

1. Pending slip reviews
2. Active collections summary
3. Quick actions
4. Notification failures
5. Pending onboarding users

Dashboard should show:

- Pending review count
- Active collection count
- Overdue payment count
- Total expected amount
- Total paid amount
- Total outstanding net amount
- Failed notification count
- Quick action: create urgent collection
- Quick action: create billing cycle
- Quick action: run due cycles
- Quick action: import student records

## 22. Member Dashboard Requirements

Member dashboard priority:

1. Unpaid/rejected items sorted by due date
2. Pending review payments
3. Credit/debt balance
4. Balance history
5. Paid history

Dashboard should show:

- Current total net unpaid amount
- Current balance
- Next due payment
- Payment cards with clear status badges
- Rejection reason and resubmit button when rejected
- Paid-by-credit history when applicable

## 23. Admin Settings Requirements

Admin settings should include business defaults only. They are split into system settings and per-cohort settings (§35.5).

Required settings:

- PromptPay ID
- Default email template
- Include admins in collections
- Admin slip-submission emails enabled
- Email sending enabled
- OCR enabled
- Automatic recurring cycle generation enabled
- Default recurring cycle send time
- Default urgent due date behavior
- PWA display name if needed

Rules:

- All settings changes require AuditLog entries
- PromptPay ID requires validation, masked preview, and confirmation
- Provider credentials are environment-only

## 24. Audit Log Requirements

AuditLog must record state-changing actions categorized by type.

Categories:

- `auth`
- `admin`
- `student_record`
- `onboarding`
- `billing`
- `collection`
- `payment`
- `balance`
- `notification`
- `settings`
- `import_export`
- `treasury`
- `cohort`

AuditLog should not record every page view or click.

AuditLog fields:

- Actor user ID
- Actor email
- Category
- Action
- Entity type
- Entity ID
- Cohort (`groupId`), null for system-level actions
- Timestamp
- Metadata object

Never store secrets, OAuth tokens, raw slip images, or API keys in AuditLog.

Required audited actions:

- User approved/rejected
- Admin role granted/revoked
- Student Record created/edited/linked/relinked/deactivated
- CSV import completed/failed
- Billing cycle created/edited/paused/resumed
- Collection created/edited/cancelled/completed
- Member added/removed from collection
- Payment submitted/approved/rejected
- Balance adjusted/applied
- Notification job retried/failed/sent if useful
- Settings changed
- PromptPay ID or activation changed (masked ID)
- Bank account details or activation changed (masked account number)
- Treasury income/expense entry created or voided
- Cohort created/renamed/archived/unarchived
- Academic year changed
- Student moved between cohorts
- Super admin / Group admin appointed or removed
- Cross-cohort batch created

## 25. CSV Export Requirements

Admins can export collection/payment data as CSV.

Before export, admin must choose fields from a checklist.

Default selected fields:

- Student ID
- Google profile name
- Student Record full name
- Email
- Collection title
- Original amount
- Credit/debt applied
- Net amount due
- Paid amount
- Resulting balance
- Payment status
- Due date
- Submitted timestamp
- Reviewed timestamp
- Reviewer
- Rejection reason

Optional fields:

- OCR amount
- OCR transfer date/time
- OCR reference ID
- Duplicate warning flag
- Member note
- Admin review note
- Notification status

Rules:

- Export must respect admin-only access and cohort scope (Super admins may export across cohorts with a cohort column)
- Export must include UTF-8 output suitable for Thai text
- Export action requires AuditLog entry

## 26. UI/UX Requirements

### 26.1 Design direction

The UI should be:

- Light theme by default
- Friendly
- Thai-first
- Mobile-first
- Simple and clear
- Student-oriented
- Trustworthy for payment tracking

Follow the [KebNgein design system](DESIGN.md) for visual design and Thai copy.

### 26.2 Style requirements

Use:

- Rounded cards
- Clear status badges
- Large readable payment amount
- Clean forms
- Friendly Thai copy
- Accessible contrast
- Responsive layout
- shadcn/ui components for dialogs, forms, buttons, tables, and cards where useful

Avoid:

- Overly corporate banking tone
- Too many charts in v1
- Hidden payment status

### 26.3 Required pages

Public/auth pages:

- Landing/sign-in page
- Auth error page

Onboarding pages:

- PDPA consent page
- Student ID entry page
- Pending approval page
- Rejected onboarding retry page

Member pages:

- Member dashboard
- Payment detail page
- Slip upload/reupload page or section
- Balance history page/section

Admin pages:

- Admin dashboard
- Pending onboarding queue
- Student Record list
- Manual Student Record add/edit
- CSV import page
- Billing cycle list
- Billing cycle create/edit
- Urgent collection create/confirm
- Collection detail
- Payment review list
- Payment review detail
- Member balance adjustment page/modal
- Notification log
- Audit log
- Settings
- CSV export field picker

Super-admin pages (§35.12):

- All-cohorts overview and cohort switcher
- Cohort list/create/archive
- Academic year
- Super admin management
- Group admin appointment
- Cross-cohort collection create/confirm

## 27. Data Model Requirements

Core models:

- User
- StudentRecord
- AppSettings
- BillingCycle
- Collection
- Payment
- SlipSubmission
- MemberBalanceLedger
- NotificationJob
- NotificationLog
- AuditLog
- TreasuryEntry
- CohortGroup
- CollectionBatch

Cohort-related fields are defined in §35.14.

### 27.1 User

Fields:

- Google provider account ID
- Email
- Email verified flag
- Google profile name
- Google profile image
- Super admin flag and source (`env`/`ui`)
- Group admin flag (scoped to own cohort)
- Cohort (`groupId`)
- Status: onboarding, pending, active, rejected, disabled
- Linked StudentRecord ID
- Submitted student ID
- PDPA consent timestamp
- PDPA consent version
- Admin notification preference if added later
- Created timestamp
- Updated timestamp
- Last login timestamp

### 27.2 AppSettings

System-level singleton. Per-cohort settings (PromptPay ID, email template, include admins, admin slip emails, default cycle send time, treasury opening balance) live on `CohortGroup` (§35.14).

Fields:

- Current academic year (Buddhist calendar)
- Email sending enabled
- OCR enabled
- Automatic cycles enabled
- Default timezone: Asia/Bangkok
- Updated by
- Updated timestamp

### 27.3 Payment

Fields:

- Collection ID
- Cohort (`groupId`)
- User ID
- StudentRecord ID
- Original amount
- Balance applied
- Net amount due
- Paid amount
- Status
- Active SlipSubmission ID
- Duplicate warning flags
- Reviewed by admin ID
- Reviewed timestamp
- Rejection reason
- Admin review note
- Created timestamp
- Updated timestamp

### 27.4 SlipSubmission

Fields:

- Payment ID
- User ID
- File storage reference or Mongo-backed data reference
- File hash
- File MIME type
- File size
- Submitted paid amount
- Member note
- OCR raw text
- OCR extracted amount
- OCR extracted date/time
- OCR extracted reference ID
- OCR extracted receiver/account text
- Admin-corrected OCR fields if needed
- Created timestamp

### 27.5 MemberBalanceLedger

Fields:

- User ID
- StudentRecord ID
- Source type: overpayment, underpayment, credit_applied, admin_adjustment
- Related collection ID
- Related payment ID
- Amount delta
- Balance after
- Reason
- Actor user ID if admin action
- Created timestamp

## 28. Security and Privacy Requirements

### 28.1 Access control

- Only verified `@ubu.ac.th` Google accounts can sign in
- Pending users can only access onboarding/pending pages
- Members can only access their own payments, slips, and balances, and their own cohort's fund page
- Super admins can access every cohort's admin area; Group admins only their own cohort's (§35.11)
- A client-supplied cohort ID is never trusted for a Group admin
- All protected actions require server-side authorization checks
- Cron endpoints require `CRON_SECRET`

### 28.2 Data privacy

- Do not expose slips to other members
- Do not expose OAuth tokens
- Do not log secrets
- Do not store provider API keys in database settings
- Do not include raw slip images in AuditLog
- Account deletion/export is out of scope for v1 and must be documented as a limitation

### 28.3 Safe errors

User-facing errors should be clear and safe.

Examples:

- Invalid email domain: `กรุณาเข้าสู่ระบบด้วยบัญชี UBU (@ubu.ac.th)`
- Pending approval: `บัญชีของคุณกำลังรอแอดมินตรวจสอบ`
- Invalid student ID: `รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก`
- OCR failed: `อ่านข้อมูลจากสลิปไม่สำเร็จ แต่ยังส่งสลิปได้ กรุณากรอกยอดที่จ่ายเอง`

## 29. Validation Rules

### 29.1 Amounts

- Required for collections
- Must be positive
- Supports decimals/satang
- Store in the smallest currency unit or use a decimal-safe representation consistently
- Display as Thai baht
- Member paid amount is required when submitting slip

### 29.2 Dates and timezone

- Timezone: Asia/Bangkok
- Urgent due date is required and defaults to today
- Billing cycle start date is required
- Billing cycle interval in days is required
- `dueInDays` is required for billing cycles

### 29.3 Text fields

- Collection title required
- Urgent reason required
- Recurring reason optional
- Payment rejection reason required
- Manual balance adjustment reason required
- Unknown email placeholders invalid

## 30. Testing Requirements

The project must include full automated tests for v1-critical behavior.

### 30.1 Test stack

- Use Node.js built-in `node:test` for business logic/API helper tests
- Use Playwright for browser E2E tests
- Use separate test MongoDB database from `MONGODB_TEST_URI`
- DB tests must fail safely if `MONGODB_TEST_URI` is missing
- Tests must never use production or dev database by accident

### 30.2 Auth testing

Automated auth tests should use a test-only mock login/session path.

Rules:

- Test-only auth bypass must be disabled outside test environment
- Real Google OAuth remains configured for actual runtime

### 30.3 Required automated coverage

Business/API tests:

- Student ID validation
- Email template placeholder validation
- PromptPay ID validation/masking
- Amount decimal handling
- Billing cycle due calculation
- Duplicate cycle prevention
- Collection membership snapshot
- Credit/debt balance application
- Overpayment credit creation
- Underpayment debt creation
- Auto-cover by credit
- CSV import validation and all-or-nothing behavior
- Notification queue retry limit
- Duplicate slip hash/reference warning logic

E2E tests:

- Mock admin login
- Mock member login
- PDPA onboarding
- Student ID linking
- Pending approval flow
- Urgent collection creation and confirmation
- Member payment page displays QR/payment details
- Slip upload with manual paid amount
- OCR failure fallback path
- Admin payment approval
- Admin payment rejection and member resubmission
- Admin settings change audit path
- CSV export field picker

### 30.4 Quality gates

Before v1 is considered done:

- Lint passes
- Build passes
- Business/API automated tests pass
- Playwright E2E tests pass
- Manual smoke test passes on a production-like environment and the intended self-hosted HTTPS deployment

## 31. Acceptance Criteria

### 31.1 Authentication and onboarding

- Verified `@ubu.ac.th` Google account can sign in
- Non-UBU Google account is rejected
- First-time user must accept PDPA
- PDPA timestamp and version are stored
- User enters 11-digit student ID
- Matching Student Record activates user
- Non-matching user becomes pending
- Admin can approve/reject pending users
- Rejected pending user can retry

### 31.2 Admin and settings

- Bootstrap Super admin works from `ADMIN_EMAILS`
- Super admin can appoint/remove Super admins and Group admins (§35.4)
- Last Super admin cannot be removed
- Admin can update business settings
- PromptPay ID validation/masked preview works
- Settings changes are audited

### 31.3 Collections

- Admin can create urgent collection with confirmation
- Admin can create multiple recurring billing cycles
- The server scheduler can generate due recurring collections
- Manual due-cycle fallback works
- Collections snapshot included members
- New members are not auto-added to old collections
- Admin can manually add late active members
- Admin can cancel collection and keep history
- Collection auto-completes when all payments are resolved

### 31.4 Payments

- Member can see unpaid/rejected items first
- Payment detail shows QR, amount, due date, reason, and balance adjustment
- Member can upload compressed slip image up to 5 MB
- Member must enter paid amount
- OCR assists but does not block or approve
- Duplicate warnings show to admin only
- Admin can approve mismatch payments
- Admin can reject with reason
- Rejected member receives email and can resubmit

### 31.5 Balance

- Overpayment creates credit
- Underpayment approved by admin creates debt
- Credit/debt auto-applies to future collections
- Fully covered payment becomes paid by credit
- Member can view balance and balance history
- Admin can manually adjust balance with reason and audit

### 31.6 Email and queue

- Collection notifications enqueue jobs
- Email sends through Resend
- Email contains embedded QR and payment link fallback
- HTML and text fallback are generated
- Failed email jobs retry up to 3 times
- Admin can view notification log and manually retry failures
- Initial collection email only is automatic
- No automatic due-day or overdue reminder is sent

### 31.7 Export and audit

- Admin can export CSV with checklist-selected fields
- CSV includes Thai text correctly
- Balance fields can be exported
- Critical state-changing actions are audited with categories

## 32. Recommended Build Phases

### Phase 1: Foundation

- Replace scaffold UI copy
- Add app metadata and PWA manifest/icons
- Add Tailwind/shadcn base components
- Add MongoDB/Mongoose connection
- Add Auth.js Google login with UBU enforcement
- Add core models
- Add test DB setup

### Phase 2: Onboarding and admin bootstrap

- Add PDPA flow
- Add student ID linking
- Add pending approval queue
- Add `ADMIN_EMAILS` bootstrap
- Add admin role management with last-admin protection

### Phase 3: Settings and student records

- Add AppSettings
- Add PromptPay ID validation/masking
- Add email template editor/preview/validation
- Add student manual add/edit
- Add CSV import all-or-nothing validation

### Phase 4: Collections and billing cycles

- Add urgent collection create/confirm
- Add billing cycle CRUD
- Add a scheduler-triggered cron route with `CRON_SECRET`
- Add manual due-cycle fallback
- Add collection membership snapshot

### Phase 5: Payments, slips, and OCR

- Add member dashboard
- Add payment detail with PromptPay QR
- Add slip upload/compression
- Add client-side OCR with fallback
- Add duplicate warning logic
- Add admin review approve/reject

### Phase 6: Balance system

- Add balance ledger
- Add overpayment/underpayment handling
- Add auto-apply credit/debt on new payments
- Add member balance history
- Add admin balance adjustment

### Phase 7: Email queue

- Add Mongo notification queue
- Add Resend sender
- Add embedded QR email
- Add queue cron processor
- Add retry logic
- Add notification log and manual retry

### Phase 8: Reports, audit, and tests

- Add categorized AuditLog
- Add CSV export field picker
- Add required `node:test` coverage
- Add Playwright E2E tests
- Verify lint/build/test/E2E

## 33. Open Notes

- Account deletion/export is intentionally out of scope for v1.
- Bank API/payment gateway integration is intentionally out of scope for v1.

## 34. Central Balance and Expenses

KebNgein maintains one transparent pooled fund per cohort (§35.6); every formula and rule below applies within a single cohort. The central balance is derived at read time;
there is no treasury row for an approved payment:

```
centralBalance = openingBalance
               + Σ Payment.paidAmountSatang where status = "paid"
               + Σ TreasuryEntry.amountSatang where entryType = income and status = active
               − Σ TreasuryEntry.amountSatang where entryType = expense and status = active
```

`openingBalance` is the cohort's treasury opening balance setting. A `paid` payment contributes its
full `paidAmountSatang`, including an overpayment. A `paid_by_credit` payment contributes zero
because no new cash arrived. Pending, unpaid, and rejected payments contribute nothing.

Admins can record manual income or expenses with a title, positive satang amount, occurred date,
optional note, and optional JPEG/PNG/WebP receipt image. Receipts are stored in the separate
GridFS `receipts` bucket and are visible to all active members of the same cohort. The receipt image is never stored
in an AuditLog entry.

Treasury entries are append-only from the UI: an admin may void an active entry, but may not delete
it. Voiding records the actor, timestamp, and required reason, and removes the entry from both
summary totals and the central balance while retaining it in the history with a `ยกเลิกแล้ว`
status. The compare-and-set update permits only one concurrent void to succeed.

The read-only `/balance` page is available to every active member and shows their own cohort's summary and full
entry history, including receipt links. `/admin/balance` provides the same view plus controls for
adding income/expenses and voiding entries. Recording an expense larger than the current balance
is allowed; the UI displays the resulting negative central balance in the destructive tint.

The `TreasuryEntry` model contains `entryType` (`income` or `expense`), `title`, `amountSatang`,
`occurredOn`, optional `note`, optional receipt metadata, `status` (`active` or `voided`),
`createdBy`, and void actor/time/reason fields, with timestamps. The `treasury` AuditLog category
records `entry_created` and `entry_voided` actions with entry type, amount, and title metadata.

## 35. Multi-Group (Cohort) Requirements

KebNgein runs several student groups in one deployment and one database. A group is a **cohort**
(รุ่น), identified by the year the students entered the university. Each cohort is a fully separate
money-collection space: its own members, collections, billing cycles, PromptPay ID, member
credit/debt, central fund, and email template. Admin work is split between system-wide Super
admins and per-cohort Group admins.

This section is authoritative where it conflicts with earlier sections written for the original
single-group design. Unless a rule says otherwise, every "admin" capability in earlier sections
applies to a Super admin in any cohort and to a Group admin only inside their own cohort, and every
member-facing rule applies within the member's own cohort.

### 35.1 Cohort identity

- A cohort is identified by a 2-digit `cohortCode`: the first two digits of the 11-digit student ID,
  which are the last two digits of the Buddhist-calendar entry year (e.g. `66` = entered in 2566).
- Each cohort has an optional nickname (e.g. `รุ่นพี่ใหญ่`) set by a Super admin.
- Cohort statuses: `active`, `archived`.
- Only Super admins create, rename, archive, or unarchive cohorts. Each of these actions requires
  confirmation and an AuditLog entry.
- `cohortCode` is unique and cannot be changed after creation.

### 35.2 Year level display

- `AppSettings` stores the current academic year in Buddhist-calendar form (e.g. `2569`).
- The year level is computed at read time, never stored per cohort:
  `yearLevel = currentAcademicYear − (2500 + cohortCode) + 1`.
- Display label: `รุ่น {cohortCode} · ปี {yearLevel}`, followed by the nickname when set.
- `yearLevel` ≥ 5 is displayed as `ปี 5+`. The cohort keeps working normally until a Super admin
  archives it; there is no automatic archive.
- `yearLevel` ≤ 0 (a cohort created ahead of its first academic year) is displayed as
  `ยังไม่เริ่มปี 1`.
- The academic year advances only when a Super admin runs the `เลื่อนปีการศึกษา` action. It
  requires a confirmation summary that shows every active cohort's label before and after, and an
  AuditLog entry. A Super admin can also correct the value backwards with the same confirmation.
- There is no academic-year start-month setting and no date-based automatic rollover.

### 35.3 Membership and cohort assignment

- One person belongs to at most one cohort at a time.
- A Student Record's effective cohort is derived from its student ID prefix by default.
- A Super admin may set a per-record cohort override. The override replaces the prefix-derived
  cohort and exists to move a student between cohorts (see 35.8).
- `User.groupId` mirrors the linked Student Record's effective cohort and is updated in the same
  operation whenever the override changes.
- A Super admin without a linked Student Record does not belong to any cohort and is never a payable
  member. A Super admin with a linked Student Record is a normal member of that cohort, included in
  its collections according to that cohort's include-admins setting.

### 35.4 Roles

| Role | Source | Scope |
|---|---|---|
| Super admin | `ADMIN_EMAILS` (env) or appointed in the UI by another Super admin | Every cohort, plus system settings |
| Group admin | Appointed by a Super admin | Only the cohort they belong to |
| Member | Active user linked to a Student Record | Own payments and balance, own cohort's fund page |
| Pending user | Onboarding incomplete or awaiting review | Onboarding/pending pages only |

Super admin rules:

- A Super admin can perform every admin action in every cohort, including approving slips and
  creating collections on a cohort's behalf. Every such action is audited with the target cohort.
- Super admins can appoint other users as Super admins in the UI. An appointed Super admin does not
  need a Student Record (e.g. faculty staff), but must still sign in with a verified `@ubu.ac.th`
  account.
- Super admins whose email is in `ADMIN_EMAILS` cannot be demoted in the UI; they are removed only by
  changing the environment variable.
- UI-appointed Super admins can be demoted by another Super admin.
- A Super admin cannot demote themself.
- The system must always keep at least one Super admin.
- Only Super admins manage Student Records (manual add/edit, CSV import, relink, cohort override),
  resolve the pending onboarding queue, and appoint or remove Group admins.

Group admin rules:

- A Group admin must be an active member of the cohort they administer. Because a person belongs
  to one cohort, a person can be a Group admin of at most one cohort.
- A cohort can have any number of Group admins, including zero (Super admins cover it).
- A Group admin pays into their cohort like any member, subject to that cohort's include-admins
  setting.
- A Group admin manages their own cohort's collections, billing cycles, payment review, member
  balance adjustments, treasury entries, cohort settings, notification log, audit log, and exports.
- A Group admin may view their own cohort's Student Records read-only.
- A Group admin cannot see any data belonging to another cohort.
- Moving a Group admin to another cohort (35.8) or deactivating them removes their Group admin role.
- Super admins can remove an existing Group-admin role when the linked roster record is disabled.
  The roster eligibility check applies when granting a role.

### 35.5 Settings split

System settings (`AppSettings` singleton, Super admin only):

- Current academic year
- System receiving account with independent PromptPay and bank transfer settings and a revision for edits
- Email sending enabled
- OCR enabled
- Automatic recurring cycle generation enabled
- PWA display name, if needed
- Login domain (`@ubu.ac.th`) and email sender identity remain environment/config values, not
  per-cohort settings

Cohort settings (one set per cohort, editable by that cohort's Group admins and by Super admins):

- PromptPay and bank transfer activation and details (same validation, masked preview, and confirmation rules as §5.3)
- Email template subject and body (§19.4)
- Include admins in collections
- Admin slip-submission emails enabled
- Default recurring cycle send time
- Default urgent due date behavior
- Treasury opening balance

Every settings change is audited with the cohort it applies to, or as system-level.

### 35.6 Money separation

- Collections, billing cycles, payments, slip submissions, balance ledger entries, notification
  jobs, and treasury entries each belong to exactly one cohort.
- Collections can share a receiving account while payments, balances, and treasury totals stay scoped to their cohort.
- Member credit/debt is per member and therefore per cohort; there is no cross-cohort balance.
- The central balance (§34) is computed per cohort from that cohort's opening balance, `paid`
  payments, and active treasury entries.
- The member `/balance` page shows only the member's own cohort fund. Treasury receipts are visible
  only to active members of the same cohort and to that cohort's admins.
- Slip privacy is unchanged: only the payment owner, that cohort's Group admins, and Super admins
  may read a slip.

### 35.7 Cross-cohort collections

- A Super admin may create one cross-cohort request (e.g. a faculty event) that targets several
  cohorts at once.
- The cohort picker defaults to every active cohort; archived cohorts cannot be selected.
- The amount per member is the same for every selected cohort. Choose the system receiving account
  for the whole batch or use each selected cohort's own account.
- The confirmation summary shows per-cohort member count, expected total, email preview, and receiving
  channels with recipient names, bank names where applicable, and masked identifiers. It also shows the
  grand total. The system validates every selected destination before it starts the batch.
- On confirmation, the system saves the per-cohort destinations and creates one ordinary urgent
  collection for each selected cohort. Collections share a batch ID and use their own cohort's roster,
  balance rules, template, and fund. A retry resumes unfinished work in that batch using the confirmed
  destinations and preserves the existing payment and notification deduplication rules.
- Each generated collection is locked: only Super admins may edit or cancel it. Group admins still
  review slips and manage payments for their own cohort's collection as usual.
- Creating the batch, and each per-cohort collection it creates, is audited.

### 35.8 Moving a student between cohorts

- Only a Super admin may move a student, by setting the Student Record's cohort override.
- The target cohort must be active.
- The move is rejected unless the member's balance is exactly 0 and they have no payment in
  `unpaid`, `rejected`, or `pending_review` status.
- Past payments, ledger entries, and slips stay with the cohort they were created in. The member
  can still see their own history.
- From the move onward, the member is included only in the new cohort's future collections.
- A Group admin role is removed on move.
- The move requires confirmation and an AuditLog entry with the old and new cohort.

### 35.9 Archived cohorts

- No new collections, billing-cycle runs, or cross-cohort selections. Active billing cycles are
  paused on archive.
- Existing members can still sign in, view history, view the fund page, and settle outstanding
  payments. Group admins can still review those payments.
- A user who completes onboarding with a student ID whose effective cohort is archived is blocked
  and shown: `รุ่นนี้ปิดการใช้งานแล้ว กรุณาติดต่อแอดมิน`.
- Unarchiving restores normal behavior but does not resume paused billing cycles automatically.

### 35.10 Onboarding and Student Records

- On student ID entry, the effective cohort comes from the matching Student Record. The match,
  no-match, and already-linked rules in §10 still apply.
- A no-match user is placed in the pending queue, which only Super admins resolve. The queue shows
  the cohort implied by the submitted student ID prefix.
- CSV import derives each row's cohort from its student ID prefix. A row whose cohort does not
  exist is invalid, and the whole file is rejected (the all-or-nothing rule from §11.3 is
  unchanged). Cohorts are never created automatically by import.
- Manual Student Record creation is rejected for the same reason when the derived cohort does not
  exist.

### 35.11 Authorization boundary

- Every admin route and action resolves the target cohort server-side and calls a cohort-aware
  guard: Super admins pass for any cohort, while Group admins pass only for their own `groupId`.
- A cohort ID sent by the client is never trusted for a Group admin. Their cohort always comes from
  their own session/DB record.
- Every query on cohort-owned data is filtered by `groupId` on the server.
- System-only actions (cohort CRUD, academic year, Super and Group admin appointment, Student Record
  management, pending queue, system settings, cross-cohort batches) require a Super admin.

### 35.12 Admin UI

- Super admins get a cohort switcher in the admin header and an `ทุกรุ่น` overview that lists every
  cohort with its label, member count, active collections, pending reviews, outstanding amount, and
  central balance.
- Group admins see no switcher and land directly on their own cohort's dashboard.
- New Super-admin pages: cohort list/create/archive, academic year, Super admin management, Group
  admin appointment per cohort, and cross-cohort collection create/confirm.
- Exports, notification logs, and audit logs are scoped to the selected cohort. Super admins may
  also export across cohorts, with a cohort column included.

### 35.13 Notifications

- Collection emails use the collection's cohort template and the system sender identity.
- Slip-submission emails go to that cohort's Group admins when the cohort setting is enabled. If the
  cohort has no Group admin, they go to Super admins instead.
- The notification cron and due-cycle cron process every active cohort. The manual `Run due cycles`
  action runs for the selected cohort, or for all cohorts when a Super admin runs it from the
  `ทุกรุ่น` overview.

### 35.14 Data model changes

- New `CohortGroup` model: `cohortCode` (unique, 2 digits), optional `nickname`, `status`
  (`active`/`archived`), `archivedAt`/`archivedBy`, embedded cohort settings (35.5, including PromptPay and optional bank account transfer settings), timestamps.
- New `CollectionBatch` model for cross-cohort requests: title, reason, amount per member, due
  date, selected cohort IDs, confirmed destinations by cohort, created-by, timestamps.
- `AppSettings` keeps only system settings and adds `currentAcademicYear`. Cohort settings move to
  `CohortGroup`.
- `User`: replace the single `admin` role with `isSuperAdmin`, `superAdminSource`
  (`env`/`ui`), `isGroupAdmin` (scoped to the user's own cohort), and `groupId`.
- `StudentRecord`: add `cohortOverrideGroupId` (optional) and an effective `groupId` that is kept in
  sync.
- Add a required, indexed `groupId` to `BillingCycle`, `Collection`, `Payment`, `SlipSubmission`,
  `MemberBalanceLedger`, `NotificationJob`, and `TreasuryEntry`. `Collection` also gets an optional
  `batchId` and an optional confirmed payment destination.
- `AuditLog` gets `groupId`, which is null for system-level actions, and a new `cohort` category for
  cohort CRUD, academic year changes, cohort moves, and Super/Group admin appointment.
- Uniqueness and idempotency indexes that are effectively per-group (e.g. `cycleRunKey`) must
  remain correct per cohort.
- There is no production data yet, so no migration of existing single-group data is required.

### 35.15 Acceptance criteria

- A Super admin can create, rename, archive, and unarchive cohorts.
- Year labels follow the stored academic year and change only after `เลื่อนปีการศึกษา`.
- A student whose record is in cohort 66 lands in cohort 66 and sees only that cohort's
  collections, QR, balance, and fund.
- A Group admin cannot read or change another cohort's data through the UI or by calling APIs
  directly with another cohort's IDs.
- A Super admin can act in any cohort, and those actions are audited with the cohort.
- `ADMIN_EMAILS` Super admins cannot be demoted in the UI. The last Super admin cannot be removed,
  and nobody can demote themself.
- CSV import with a row for a non-existent cohort is rejected as a whole.
- A cross-cohort request creates one locked collection per selected cohort, and each one's payments
  count toward its own cohort fund.
- A move between cohorts is rejected while the member has a non-zero balance or an open payment.
- Onboarding into an archived cohort is blocked with the specified message.

## 36. Member problem reports

- Active members with a linked student record can open **แจ้งปัญหา** from their
  account menu, create a report with category and details, and follow its
  reference number, status, and replies. A payment detail page links to the
  form with that payment and the payment category preselected.
- When creating a report, the member may preview, remove, or attach one PNG,
  JPEG, or WebP screenshot up to 3 MB. Warn against including bank or personal
  data. The server validates the image and re-encodes it as lossless WebP or,
  if needed to fit the same 3 MB storage limit, high-quality WebP. Only the
  active owner and active Super admins can open the private image.
- Each member account can create up to 50 reports and store up to 15 MiB of normalized
  screenshots across its report history, including resolved reports and reports from past cohorts.
  When the attachment budget is exhausted, text-only reports are still available within the report limit.
- A report can link only a payment belonging to that member in their current
  cohort. Members can keep reading their own report history after a cohort
  move, but cannot use it to access a payment from their old cohort. Report
  prose and replies are rendered as plain text; do not request passwords,
  bank details, or slip files in this workflow.
- Only active Super admins can see and manage the system-wide queue. The list
  is newest first and filters by status. Super admins can update status and
  reply to the reporter from the detail page, with audit metadata recording
  the action but not copying the private reply text. Concurrent edits use a
  document revision to prevent an older form from overwriting a newer action.
- The active owner can add plain-text replies to their own new, acknowledged,
  or in-progress report. Resolved reports stay readable but do not accept
  member replies. A reply never changes the status or creates a new report.
  Both views show the same chronological thread, labeling the sender and time.
  Other members cannot see the thread or add replies. The existing 100-reply
  cap applies to the whole thread.
- The system navigation shows the new-report count. The overview shows total
  open reports and each open status (new, acknowledged, in progress), with
  links to the filtered queue. Resolved reports stay in history, not in open
  counts. Alerts are in-app only in this release; no email or third-party
  notification is sent.
- The system queue filters by cohort (including archived cohorts) and searches
  by the full report reference (optionally without the `KN-` prefix). Both
  constraints apply on the server before pagination and combine with status.
  Clearing the filters returns to the full queue.
