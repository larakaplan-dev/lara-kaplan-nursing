# Microsoft Graph with a personal Outlook account (Outlook.com / `consumers`)

Research for issue #45. Facts only, each with a source; there are no design decisions here. Sources were read on 2026-12-29. Microsoft Learn pages change, so check them again before you rely on a number.

"Personal account" means a Microsoft account (MSA) such as Outlook.com, Hotmail or Live, which signs in through the `consumers` tenant. "Work account" means a Microsoft Entra ID (work or school) account.

---

## 1. Summary of what rules options in or out

| Topic | Personal account | Work account | Source |
| --- | --- | --- | --- |
| Delegated permissions (user signed in) | Supported (Calendars.*, Mail.Send, Mail.ReadWrite) | Supported | [permissions overview](https://learn.microsoft.com/en-us/graph/permissions-overview) |
| Application permissions (app-only, client credentials, no user) | **Not available.** Application permissions don't support `signInAudience = PersonalMicrosoftAccount` | Supported | [permissions overview, comparison table](https://learn.microsoft.com/en-us/graph/permissions-overview#comparison-of-delegated-and-application-permissions) |
| Read/write calendar events | Supported (Calendars.Read / Calendars.ReadWrite) | Supported | [create event](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0) |
| Change notifications (webhooks) on `event` / `message` | Supported, delegated (Calendars.Read / Mail.Read) | Supported | [create subscription](https://learn.microsoft.com/en-us/graph/api/subscription-post-subscriptions?view=graph-rest-1.0) |
| Delta query on `calendarView` | Supported, delegated (Calendars.Read) | Supported | [event: delta](https://learn.microsoft.com/en-us/graph/api/event-delta?view=graph-rest-1.0) |
| `/me/sendMail` | Supported (Mail.Send) | Supported | [user: sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0) |
| Free/busy (`getSchedule`), `findMeetingTimes`, rooms/places | Marked "work or school accounts only" | Supported | [calendar concept overview](https://learn.microsoft.com/en-us/graph/outlook-calendar-concept-overview) |
| Token lifetime policies | Not supported for apps whose `signInAudience` includes personal accounts | Access, ID and SAML tokens only | [configurable token lifetimes](https://learn.microsoft.com/en-us/entra/identity-platform/configurable-token-lifetimes) |
| Max permissions an app can request | 30 | 400 | [permissions overview, limits](https://learn.microsoft.com/en-us/graph/permissions-overview#limits-on-requested-permissions-per-app) |

Consequence of the application-permissions row: every Graph call for a personal mailbox has to run **on behalf of the signed-in user**, with a delegated access token. A background job (a cron job, a webhook handler) can only call Graph if it holds a stored refresh token that it can redeem for a new access token. This is a fact about the permission model. How to store the token is a design decision for later.

---

## 2. App registration and sign-in

### 2.1 Supported account types

When you register an app you choose a `signInAudience` ([validation differences](https://learn.microsoft.com/en-us/entra/identity-platform/supported-accounts-validation)):

| Portal option | `signInAudience` |
| --- | --- |
| Single tenant | `AzureADMyOrg` |
| Multiple Entra ID tenants | `AzureADMultipleOrgs` |
| Any Entra ID tenant + personal Microsoft accounts | `AzureADandPersonalMicrosoftAccount` |
| Personal Microsoft accounts only | `PersonalMicrosoftAccount` |

The portal describes "Personal accounts only" as "For apps used only by personal Microsoft accounts (for example: Xbox, Live, Hotmail)" ([quickstart: register an app](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app)).

Validation rules that apply when personal accounts are included (`AzureADandPersonalMicrosoftAccount` and `PersonalMicrosoftAccount`), from [validation differences](https://learn.microsoft.com/en-us/entra/identity-platform/supported-accounts-validation):

- At most **two client secrets** (`passwordCredentials`).
- At most 30 permissions per resource (for example, Microsoft Graph), and 200 permissions in total.
- National clouds aren't supported.
- `appRoles` aren't supported for `PersonalMicrosoftAccount`, and "App roles are not supported for consumer (MSA) users of the application at runtime".
- Front-channel logout URL: `https://localhost` is allowed and `http://localhost` fails.

**Ambiguous or undocumented:** the quickstart has you register the app in the Microsoft Entra admin center, inside a tenant. A Microsoft Q&A thread says creating applications "outside of a directory" (the old personal-MSA developer registrations) is deprecated ([Q&A](https://learn.microsoft.com/en-us/answers/questions/2127352/how-to-move-an-azure-application-created-under-a-p)), but that is a community-moderated source. I found no current official page that says exactly which kind of account or tenant must own a registration for a `PersonalMicrosoftAccount` app.

Registration throttling: POST, PATCH and DELETE on `applications` cost 60 requests per minute for apps whose `signInAudience` includes personal accounts ([throttling limits](https://learn.microsoft.com/en-us/graph/throttling-limits)). This only matters if you change the registration through Graph.

### 2.2 Authority / tenant segment

The `{tenant}` path segment accepts `common` (both kinds of account), `organizations` (work accounts only), `consumers` (personal accounts only) or a tenant ID ([auth code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow); [get access on behalf of a user](https://learn.microsoft.com/en-us/graph/auth-v2-user)).

### 2.3 Auth code flow, PKCE, confidential client

All from the [auth code flow reference](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow):

- The auth code flow, with PKCE and OIDC, is the documented flow for "Standard (server-based) web application[s]".
- PKCE (`code_challenge`) "is now recommended for all application types, both public and confidential clients". It is *required* only for SPAs.
- `client_secret` is "required for confidential web apps". Certificate credentials are the alternative, and Microsoft recommends them "for best security".
- Authorization codes "are short lived. Typically, they expire after about 1 minute."
- `response_mode=form_post` is recommended when an ID token is requested. "Browsers don't pass the fragment to the web server."
- A redirect URI registered as type `spa` can't be used for non-SPA flows. The platform also rejects client credentials on a request that carries an `Origin` header.
- Warning in the docs: tokens for Microsoft services "may also be encrypted for consumer (Microsoft account) users". Don't try to parse Graph access tokens.

### 2.4 Scopes

Least-privileged delegated permissions for a personal account, taken from each API page:

| Operation | Delegated permission (personal account) | Source |
| --- | --- | --- |
| Create event | Calendars.ReadWrite | [create event](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0) |
| `calendarView/delta` | Calendars.Read (higher: Calendars.ReadBasic, Calendars.ReadWrite) | [event: delta](https://learn.microsoft.com/en-us/graph/api/event-delta?view=graph-rest-1.0) |
| Subscribe to `event` changes | Calendars.Read | [create subscription](https://learn.microsoft.com/en-us/graph/api/subscription-post-subscriptions?view=graph-rest-1.0) |
| Subscribe to `message` changes | Mail.ReadBasic, Mail.Read | same |
| `/me/sendMail` | Mail.Send | [user: sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0) |
| Create a draft / add an attachment / create an upload session on a message | Mail.ReadWrite | [create message](https://learn.microsoft.com/en-us/graph/api/user-post-messages?view=graph-rest-1.0), [add attachment](https://learn.microsoft.com/en-us/graph/api/message-post-attachments?view=graph-rest-1.0), [large attachments](https://learn.microsoft.com/en-us/graph/outlook-large-attachments) |
| Send a draft (`/messages/{id}/send`) | Mail.Send | [message: send](https://learn.microsoft.com/en-us/graph/api/message-send?view=graph-rest-1.0) |
| Refresh token | `offline_access` ("your app must explicitly request the `offline_access` scope, to receive refresh tokens") | [scopes and OIDC](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc) |

From the subscription docs: "Microsoft Graph subscriptions don't support write access permissions when only read access permissions are needed" ([create subscription](https://learn.microsoft.com/en-us/graph/api/subscription-post-subscriptions?view=graph-rest-1.0)).

### 2.5 Refresh-token lifetime and expiry

- "Refresh token lifetime isn't configurable." For confidential clients the table gives **90 days** for member users. Tokens sent to a `spa` redirect URI get **24 hours** ([refresh tokens](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens)).
- "Refresh tokens replace themselves with a fresh token upon every use. The Microsoft identity platform doesn't revoke old refresh tokens when used to fetch new access tokens. Securely delete the old refresh token after acquiring a new one." (same page)
- Defaults: Refresh Token Max Inactive Time is **90 days**, and Max Age is "Until-revoked" ([configurable token lifetimes](https://learn.microsoft.com/en-us/entra/identity-platform/configurable-token-lifetimes)). So a refresh token that keeps being used doesn't hit a fixed end date. One that goes unused for 90 days expires.
- Refresh tokens "can be revoked by the sign-in service at any time before their expiration. Your app should handle such revocations gracefully by redirecting the user to an interactive sign-in prompt" ([refresh tokens](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens)).
- Revocation table for **confidential-client tokens**: they survive a password change by the user. They are revoked when the user revokes their refresh tokens, when an admin revokes all of the user's refresh tokens, or on an M365-admin-center password reset (same page).
- Access tokens last 60-90 minutes by default, 75 on average ([configurable token lifetimes](https://learn.microsoft.com/en-us/entra/identity-platform/configurable-token-lifetimes)). The example token response shows `expires_in: 3599` ([auth code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow)).

**Ambiguous for personal accounts:** the lifetime and revocation tables on the refresh-token pages describe Entra users: member users, B2B guests and federation types. **No row covers personal Microsoft accounts.** The auth-code-flow page says only that refresh tokens for web apps "don't have specified lifetimes. Typically, the lifetimes of refresh tokens are relatively long." No official page I read says whether MSA refresh tokens follow the same 90-day inactivity window, or which MSA account events (password change, "sign out everywhere", security reset) revoke them. A personal-account user can remove an app's consent from their Microsoft account's connected-apps page (`account.live.com/consent/Manage`). That comes from a community-moderated source ([Q&A article](https://learn.microsoft.com/en-us/answers/questions/4375979/article-managing-apps-and-services-connected-to-ou)), not official docs.

---

## 3. Calendar: read and write

- "Most features in the Outlook calendar API apply to calendars in personal Microsoft accounts and work or school accounts." Features marked `**` apply only to work accounts. These are group calendars, rooms and room lists, free/busy lookup (`getSchedule`), `findMeetingTimes` and places ([calendar concept overview](https://learn.microsoft.com/en-us/graph/outlook-calendar-concept-overview)).
- Creating an event: `POST /me/events` or `POST /me/calendars/{id}/events`. Delegated permission for personal accounts: Calendars.ReadWrite ([create event](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0)).
- "When you create an event that includes attendees, the server sends invitations to all attendees ... and can't be configured." (same page)
- **`transactionId`**: "A custom identifier specified by a client app for the server to avoid redundant POST operations in case of client retries to create the same event ... After you set transactionId when creating an event, you can't change transactionId in a subsequent update." ([event resource](https://learn.microsoft.com/en-us/graph/api/resources/event?view=graph-rest-1.0))
- The `Prefer: outlook.timezone="..."` header sets the time zone of start/end in responses ([create event](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0)).
- `onlineMeetingProvider` values are `unknown`, `teamsForBusiness`, `skypeForBusiness` and `skypeForConsumer` ([event resource](https://learn.microsoft.com/en-us/graph/api/resources/event?view=graph-rest-1.0)).
- The `webLink` format differs for personal accounts: `https://outlook.live.com/owa/?itemid={event-id}&exvsurl=1&path=/calendar/item` (same page).
- **Item IDs change when an item is moved.** Immutable IDs (`Prefer: IdType="ImmutableId"`) stay the same while the item stays in the same mailbox. They can be requested on change-notification subscriptions too, but only when the subscription is created ([immutable IDs](https://learn.microsoft.com/en-us/graph/outlook-immutable-id)). *Undocumented:* that page doesn't say whether immutable IDs behave differently for personal accounts.

---

## 4. Learning about changes made in Outlook

There are three mechanisms: push (change notifications), pull (delta query) and plain polling. Microsoft's docs recommend combining push and delta: "subscribe to be notified when a specific resource changes. The application can then use delta query to request all changes since the last time" ([delta query overview](https://learn.microsoft.com/en-us/graph/delta-query-overview#combine-delta-query-and-change-notifications)).

### 4.1 Change notifications (webhooks)

**Personal-account support:** the subscription permissions table lists Outlook `event` → Calendars.Read and `message` → Mail.ReadBasic / Mail.Read in the "Delegated (personal Microsoft account)" column ([create subscription](https://learn.microsoft.com/en-us/graph/api/subscription-post-subscriptions?view=graph-rest-1.0)). Other resources, such as `user` and `group`, say "Not supported for personal Microsoft accounts like outlook.com" ([change notifications overview](https://learn.microsoft.com/en-us/graph/change-notifications-overview)). Outlook resources carry no such note.

**Resource paths:** `/me/events` (all events in the mailbox) and `/me/messages` or `/me/mailFolders('inbox')/messages`. With delegated permission you can subscribe "to items in folders in only the signed-in user's mailbox" ([create subscription](https://learn.microsoft.com/en-us/graph/api/subscription-post-subscriptions?view=graph-rest-1.0)).

**Quota:** "A maximum of 1,000 active subscriptions per mailbox for all applications" for Outlook message, event and contact ([change notifications overview](https://learn.microsoft.com/en-us/graph/change-notifications-overview)). A request with the same `changeType` and `resource` as an existing subscription fails with `409 Conflict` ([create subscription](https://learn.microsoft.com/en-us/graph/api/subscription-post-subscriptions?view=graph-rest-1.0)).

**Lifetime and renewal** ([subscription resource](https://learn.microsoft.com/en-us/graph/api/resources/subscription?view=graph-rest-1.0)):

- Outlook `message`, `event`, `contact`: max **10,080 minutes (under 7 days)**. With resource data (rich notifications), the max is 1,440 minutes (under 1 day).
- An `expirationDateTime` less than 45 minutes ahead is raised to 45 minutes.
- "Apps need to renew their subscriptions before the expiration time; otherwise, they need to create a new subscription." You renew with `PATCH /subscriptions/{id}` and a new `expirationDateTime` ([webhook delivery](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks#renew-a-subscription)).
- "In the future, any requests to create or renew a subscription beyond the maximum value will fail."
- Creating and renewing a subscription require an access token with the read scope. For a personal account that token is delegated (section 1).

**Latency:** Outlook `message` averages under 1 minute, with a maximum of 3 minutes. Outlook `event` is listed as "Unknown / Unknown", while `calendar` is under 1 minute on average, with a maximum of 3 minutes ([subscription resource, latency](https://learn.microsoft.com/en-us/graph/api/resources/subscription?view=graph-rest-1.0#latency)).

**What the endpoint must do** ([webhook delivery](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks)):

- It must be a "publicly accessible, HTTPS-secured endpoint". "If your endpoint isn't publicly accessible, Microsoft Graph doesn't send notifications."
- **Validation handshake:** when you create the subscription, Graph sends `POST {notificationUrl}?validationToken=...` with `Content-Type: text/plain`. The endpoint must reply **within 10 seconds** with `200 OK`, `Content-Type: text/plain`, and the *URL-decoded* token as plain text. "If the endpoint validation fails, Microsoft Graph doesn't create the subscription." If you supply a `lifecycleNotificationUrl`, it is validated the same way.
- **Notification responses:** the endpoint must return a 2xx **within 3 seconds**. For longer processing, "validate and persist the notification in a queue on your endpoint and return `202 Accepted`". Return 5xx to have Graph retry. Retries use exponential backoff for up to **4 hours**, with a 10-second timeout on retried requests.
- **Endpoint throttling:** if more than 10% of responses in a 10-minute window take over 3 seconds, the endpoint is marked "slow" and new notifications arrive after a 10-minute delay. If more than 15% take over 10 seconds, it is marked "drop" and notifications are dropped for 10 minutes. "Dropped notifications can't be recovered."
- **`clientState`:** up to 128 characters ([subscription resource](https://learn.microsoft.com/en-us/graph/api/resources/subscription?view=graph-rest-1.0)). The webhooks page says the property "is required". Validate it on every notification, and treat a mismatch as not from Graph. (The subscription resource page lists `clientState` as optional, which is inconsistent with the webhooks page.)
- Query strings in `notificationUrl` are sent back on every notification POST.
- Basic (non-rich) notifications carry `resource` and `resourceData.id`, not the changed data. The app fetches the item separately (example payload on the same page).
- TLS: `latestSupportedTlsVersion` defaults to `v1_2` ([subscription resource](https://learn.microsoft.com/en-us/graph/api/resources/subscription?view=graph-rest-1.0)).
- An optional firewall allowlist of Graph's notification source IPs is published under "additional endpoints for Microsoft 365" ([webhook delivery](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks#firewall-configuration)).

**Lifecycle notifications** ([lifecycle events](https://learn.microsoft.com/en-us/graph/change-notifications-lifecycle-events)):

- Types: `reauthorizationRequired` (all resources), and `subscriptionRemoved` and `missed` (both supported for Outlook `message` and `event`).
- You can only set `lifecycleNotificationUrl` when you create the subscription. "You also can't add the lifecycleNotificationUrl property to an existing subscription by updating the subscription." It may be the same URL as `notificationUrl`.
- `reauthorizationRequired` fires when the access token is about to expire, when the subscription is about to expire, or when permissions are revoked. To respond, call `POST /subscriptions/{id}/reauthorize` or `PATCH` with a new expiry. "Don't issue a reauthorize request ... and an update request ... for the same subscription within a 10-minute window." Changes made while delivery is paused "are lost", and the app "should separately fetch those changes, for example using the delta query".
- `subscriptionRemoved`: the subscription has to be recreated. No notifications are available for the gap.
- `missed`: "Perform a full data resync ... for example, using the delta query."
- "Be ready to handle authorization challenges from once every few minutes for every subscription to rarely for some of your subscriptions."
- The endpoint's access token "generally expires within 1 hour". If it expires, Graph keeps retrying each notification for up to 4 hours. "When you renew your subscription, your access token is also refreshed." ([webhook delivery](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks#authentication))

### 4.2 Delta query on events

From [event: delta](https://learn.microsoft.com/en-us/graph/api/event-delta?view=graph-rest-1.0) unless noted otherwise:

- `GET /me/calendarView/delta?startDateTime=...&endDateTime=...` works on a **calendarView (a date range) of the user's primary calendar**. Delegated permission for personal accounts: Calendars.Read.
- The first call is a full sync. Follow `@odata.nextLink` until you get `@odata.deltaLink`, then store the whole `deltaLink` URL for the next round. Query parameters are encoded into the token, so specify them only in the first request.
- `$select`, `$expand`, `$filter`, `$orderby` and `$search` aren't supported. `Prefer: odata.maxpagesize={x}` is supported.
- `@removed` with reason `deleted` is returned both for events deleted inside the range and for events *outside* the range that were added, deleted or updated. "Filter the events under @removed for the date range that your scenario requires."
- The returned events "might include single instances or occurrences and exceptions of a recurring series" ([delta query for events](https://learn.microsoft.com/en-us/graph/delta-query-events)).
- **Token duration for Outlook entities, events included:** "the upper limit isn't fixed; it's dependent on the size of the internal delta token cache ... after the cache capacity is exceeded, the older delta tokens are deleted." An expired token returns a 40X error such as `syncStateNotFound`. A `410 Gone` response means the app must restart with a full sync ([delta query overview](https://learn.microsoft.com/en-us/graph/delta-query-overview#token-duration)).
- Replays are possible: "the same change appears in subsequent responses" (same page).
- *Not available in v1.0:* the overview lists only the `event: delta` function on calendarView for events. A delta on `/me/events` or `/me/calendars/{id}/events` without a date range isn't documented in v1.0.

### 4.3 Polling

- Plain polling isn't a Graph feature. It means repeating `GET /me/calendarView` (or delta) on a timer. Microsoft positions delta as the way to "avoid constantly polling Microsoft Graph", which reduces "the chances of the requests being throttled" ([delta query overview](https://learn.microsoft.com/en-us/graph/delta-query-overview)).
- Polling and delta only need outbound calls and a valid delegated access token (refreshed from a stored refresh token). They need no public endpoint and no validation handshake.

### 4.4 What each needs from a Next.js app on Vercel

These are facts about the platforms, not choices:

| Need | Webhooks | Delta / polling |
| --- | --- | --- |
| Public HTTPS URL reachable by Graph | Yes ([webhook delivery](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks)) | No |
| Handler that echoes `validationToken` as `text/plain` within 10 s | Yes | No |
| Reply 2xx within 3 s, or queue and reply 202 | Yes | No |
| Periodic renewal before expiry (under 7 days for events) | Yes | No, but the stored delta link may expire (cache-dependent) |
| Stored refresh token to get a delegated access token for background calls | Yes, to renew/reauthorize and to fetch changed items | Yes |
| Something that runs on a schedule | For renewal (or rely on `reauthorizationRequired` plus renewal on notification) | For each poll or delta round |

Vercel facts that bear on these:

- **Cron Jobs** ([Vercel cron usage and pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing)): Hobby allows **once per day** at most, and the job runs "anywhere between" the start and end of the scheduled UTC hour. Expressions that run more often "will fail during deployment". Pro and Enterprise allow once per minute, with per-minute precision. 100 cron jobs per project on every plan. Cron Jobs are flagged as legacy and are being migrated to "Schedules".
- **Deployment Protection** ([Vercel deployment protection](https://vercel.com/docs/deployment-protection)): "Standard Protection" protects all deployments except production domains. "All Deployments" protects production as well. "Deployment Protection requires authentication for all requests", so a Graph webhook sent to a protected URL (for example, a preview deployment) would be blocked. "Protection Bypass for Automation" exists as a secret-based bypass.

---

## 5. Sending mail as the user

From [user: sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0) unless noted otherwise:

- `POST /me/sendMail` takes JSON (`application/json`) or base64 MIME (`text/plain`). Delegated permission for personal accounts: **Mail.Send**.
- "When using JSON format, you can include a file attachment in the same sendMail action call", as `#microsoft.graph.fileAttachment` with base64 `contentBytes`.
- **Sent Items:** "This method saves the message in the Sent Items folder." `saveToSentItems` defaults to `true`. Specify it only to set `false`.
- The response is `202 Accepted` with no body. It "doesn't indicate that the request processing has completed". The API returns **no message ID**.
- Backend process ([send mail process](https://learn.microsoft.com/en-us/graph/outlook-things-to-know-about-send-mail)): the message is created in Drafts, and the method returns 202. Transport then picks it up, moves it to Sent Items, routes it and delivers it. Steps 2-7 happen after the response. If transport fails, a non-delivery report (NDR) lands in the sender's Inbox. The page is written in Exchange Online terms and doesn't say how Outlook.com differs.

**Attachment size limits:**

- The sendMail page **states no size limit** for inline attachments in JSON.
- Adding an attachment to a message with `POST .../attachments` "limits the size of the attachment you can add to under 3 MB" (Mail.ReadWrite) ([add attachment](https://learn.microsoft.com/en-us/graph/api/message-post-attachments?view=graph-rest-1.0)).
- For 3-150 MB: create a draft (`POST /me/messages`, Mail.ReadWrite), then `createUploadSession` (Mail.ReadWrite), `PUT` the byte ranges (under 4 MB each is recommended, with no Authorization header because the URL is pre-authenticated), then `POST /me/messages/{id}/send` (Mail.Send). An upload session for a file under 3 MB fails with `ErrorAttachmentSizeShouldNotBeLessThanMinimumSize` ([large attachments](https://learn.microsoft.com/en-us/graph/outlook-large-attachments); [message: send](https://learn.microsoft.com/en-us/graph/api/message-send?view=graph-rest-1.0)).
- S/MIME payloads are limited to 4 MB, and larger ones return `413` ([create message](https://learn.microsoft.com/en-us/graph/api/user-post-messages?view=graph-rest-1.0)).
- **Ambiguous:** a total sendMail request limit "around 4 MB" is widely cited, but only in community Q&A ([Q&A](https://learn.microsoft.com/en-in/answers/questions/1824204/graph-api-user-sendmail-request-size-limit)), not in official docs. Base64 encoding inflates the payload by about 33%.
- Outlook.com service limit: "The attachment size limit for files is 25 MB" ([Outlook.com sending limits](https://support.microsoft.com/en-us/outlook/sending-limits-in-outlook-com)). Another Microsoft support page says the 25 MB covers "all text, inserted and attached files" ([unable to attach files](https://support.microsoft.com/office/unable-to-attach-files-in-outlook-com-9e1f02c0-ac68-4e7b-b6fe-7a4075976e42)). The 150 MB Graph upload ceiling is documented for Outlook items in general, and the docs don't reconcile it with Outlook.com's 25 MB cap.

**Outlook.com sending limits** ([Outlook.com sending limits](https://support.microsoft.com/en-us/outlook/sending-limits-in-outlook-com)):

- Microsoft 365 subscribers: 5,000 recipients a day, 500 per message, and 1,000 "non-relationship" recipients a day.
- Free accounts: no number is published. "Limits may vary based on usage history and will be lower for non-subscribers."

---

## 6. Throttling and other constraints

- **Outlook service limits, per app ID and mailbox pair** ([throttling limits](https://learn.microsoft.com/en-us/graph/throttling-limits#outlook-service-limits)): 10,000 API requests per 10 minutes, **4 concurrent requests**, and 150 MB of upload (PATCH/POST/PUT) per 5 minutes. They cover the Calendar API (event, calendar, attachment, ...) and the Mail API (message, mailFolder, attachment, ...).
- JSON batching: Graph sends at most 4 requests from a batch to Outlook at once. `dependsOn` serializes them (same page).
- Global limit: 130,000 requests per 10 seconds per app across all tenants (same page).
- On throttling, Graph returns `429` with `Retry-After`, and the client should back off ([throttling](https://learn.microsoft.com/en-us/graph/throttling)).
- "The specific limits described in this article are subject to change." ([throttling limits](https://learn.microsoft.com/en-us/graph/throttling-limits)). Neither page documents separate limits for consumer mailboxes.

---

## 7. Gaps and ambiguities

1. **MSA refresh-token lifetime and revocation triggers** aren't documented separately. The Entra tables don't have a personal-account row (section 2.5).
2. **Which account or tenant owns a personal-only registration.** The portal flow assumes an Entra tenant, and the deprecation of directory-less registrations is documented only in Q&A (section 2.1).
3. **Event change-notification latency** is listed as "Unknown" (section 4.1).
4. **Delta token lifetime** for events isn't fixed. It depends on a cache (section 4.2).
5. **sendMail total request size**: no official number. The ~4 MB figure is community-sourced (section 5).
6. **Free Outlook.com daily sending limit**: no published number (section 5).
7. **`clientState`** is "required" on the webhooks page and "optional" on the subscription resource page (section 4.1).
8. **Exchange-centric docs** (send-mail process, throttling) don't say whether Outlook.com mailboxes behave differently.
