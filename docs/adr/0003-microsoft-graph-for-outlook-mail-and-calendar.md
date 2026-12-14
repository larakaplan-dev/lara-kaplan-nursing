# Microsoft Graph for Outlook Mail and Calendar

The practice uses `nurselarak@outlook.com` for email and views its Outlook calendar inside the Apple Calendar app. We decided to connect both outbound mail and two-way calendar sync through a single practice-level Microsoft Graph OAuth connection in Admin Settings using least-privilege scopes (`Mail.Send`, `Calendars.ReadWrite`, `offline_access`), with tokens encrypted at rest and accessible only server-side.

## Considered Options

- **iCloud CalDAV + separate mail provider**: Rejected because the calendar is hosted in Outlook (merely displayed in the Apple Calendar app), so CalDAV would not sync the real source calendar and would add a second integration and auth flow.
- **Transactional mail service (e.g., Resend) + Graph Calendar**: Rejected because it would require a custom sending domain/DNS setup and would not send from `nurselarak@outlook.com` into Lara's Outlook Sent folder.
- **Broad `Mail.ReadWrite` or browser-side OAuth tokens**: Rejected for POPIA/security reasons; outbound-only mail never needs `Mail.Read`, and tokens must stay encrypted server-side.

## Consequences

- Requires a Microsoft Entra / Azure App Registration (`CLIENT_ID`, `CLIENT_SECRET`) and a server-side `TOKEN_ENCRYPTION_KEY`.
- The token storage table must grant zero browser/RLS `SELECT` access, readable only by server routes via `createAdminClient()`.
- Syncing with Outlook Calendar automatically updates Lara's Apple Calendar app on Mac/iPhone without any Apple-specific integration.
