import {
  getConnection, markNeedsReconnect, saveDeltaLink, saveTokens, type GraphConnection,
} from './connection'

// Server-only. The single HTTP seam to Microsoft: identity (token refresh) and Graph.

const GRAPH = 'https://graph.microsoft.com/v1.0'
const EXPIRY_SKEW_MS = 60_000

export const GRAPH_SCOPES = 'Mail.Send Calendars.ReadWrite offline_access'

export class GraphNotConnected extends Error {
  constructor() { super('Outlook is not connected') }
}
export class GraphReconnectRequired extends Error {
  constructor() { super('Outlook connection expired: reconnect required') }
}
export class GraphRequestError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export function tokenEndpoint() {
  return `https://login.microsoftonline.com/${process.env.MICROSOFT_TENANT || 'consumers'}/oauth2/v2.0/token`
}

async function refresh(conn: GraphConnection): Promise<GraphConnection> {
  const res = await fetch(tokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: conn.refreshToken,
      client_id: process.env.MICROSOFT_CLIENT_ID!,
      client_secret: process.env.MICROSOFT_CLIENT_SECRET!,
      scope: GRAPH_SCOPES,
    }).toString(),
  })
  if (!res.ok) {
    await markNeedsReconnect()
    throw new GraphReconnectRequired()
  }
  const json = await res.json() as { access_token: string; refresh_token?: string; expires_in: number }
  const next = {
    accessToken: json.access_token,
    // Microsoft rotates refresh tokens; keep the old one only if none is returned
    refreshToken: json.refresh_token ?? conn.refreshToken,
    expiresAt: new Date(Date.now() + json.expires_in * 1000),
  }
  await saveTokens(next)
  return { ...conn, ...next }
}

async function graphFetch(urlOrPath: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  let conn = await getConnection()
  if (!conn) throw new GraphNotConnected()
  if (conn.status === 'needs_reconnect') throw new GraphReconnectRequired()
  if (conn.expiresAt.getTime() - Date.now() < EXPIRY_SKEW_MS) conn = await refresh(conn)

  const url = urlOrPath.startsWith('http') ? urlOrPath : `${GRAPH}${urlOrPath}`
  const call = (token: string) => fetch(url, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })

  let res = await call(conn.accessToken)
  if (res.status === 401) {
    conn = await refresh(conn)
    res = await call(conn.accessToken)
  }
  if (!res.ok) throw new GraphRequestError(res.status, `Graph request failed (${res.status})`)
  return res
}

export interface MailAttachment { filename: string; contentType: string; content: Buffer }

export async function sendMail(input: { to: string; subject: string; body: string; attachment?: MailAttachment }) {
  await graphFetch('/me/sendMail', {
    method: 'POST',
    body: {
      message: {
        subject: input.subject,
        body: { contentType: 'Text', content: input.body },
        toRecipients: [{ emailAddress: { address: input.to } }],
        ...(input.attachment && {
          attachments: [{
            '@odata.type': '#microsoft.graph.fileAttachment',
            name: input.attachment.filename,
            contentType: input.attachment.contentType,
            contentBytes: input.attachment.content.toString('base64'),
          }],
        }),
      },
      saveToSentItems: true,
    },
  })
}

export interface CalendarEventInput { subject: string; start: string; end: string; body?: string }
export interface CalendarEvent { id: string; '@odata.etag'?: string; subject?: string; start?: { dateTime: string }; end?: { dateTime: string }; '@removed'?: unknown }

const eventPayload = (e: Partial<CalendarEventInput>) => ({
  ...(e.subject !== undefined && { subject: e.subject }),
  ...(e.body !== undefined && { body: { contentType: 'Text', content: e.body } }),
  ...(e.start && { start: { dateTime: e.start, timeZone: 'UTC' } }),
  ...(e.end && { end: { dateTime: e.end, timeZone: 'UTC' } }),
})

export async function createEvent(e: CalendarEventInput): Promise<CalendarEvent> {
  return (await graphFetch('/me/events', { method: 'POST', body: eventPayload(e) })).json()
}

export async function updateEvent(id: string, e: Partial<CalendarEventInput>): Promise<CalendarEvent> {
  return (await graphFetch(`/me/events/${encodeURIComponent(id)}`, { method: 'PATCH', body: eventPayload(e) })).json()
}

export async function deleteEvent(id: string): Promise<void> {
  await graphFetch(`/me/events/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function listEvents(range: { from: string; to: string }): Promise<CalendarEvent[]> {
  const q = new URLSearchParams({ startDateTime: range.from, endDateTime: range.to })
  const json = await (await graphFetch(`/me/calendarView?${q}`)).json() as { value: CalendarEvent[] }
  return json.value
}

/** Resumes from the stored deltaLink, else starts a new delta over the range. Persists the new deltaLink. */
export async function deltaEvents(range: { from: string; to: string }): Promise<{ events: CalendarEvent[]; deltaLink: string }> {
  const conn = await getConnection()
  const q = new URLSearchParams({ startDateTime: range.from, endDateTime: range.to })
  let next: string | undefined = conn?.deltaLink ?? `/me/calendarView/delta?${q}`
  const events: CalendarEvent[] = []
  let deltaLink = ''
  while (next) {
    const json = await (await graphFetch(next)).json() as {
      value: CalendarEvent[]; '@odata.nextLink'?: string; '@odata.deltaLink'?: string
    }
    events.push(...json.value)
    next = json['@odata.nextLink']
    if (json['@odata.deltaLink']) deltaLink = json['@odata.deltaLink']
  }
  await saveDeltaLink(deltaLink)
  return { events, deltaLink }
}
