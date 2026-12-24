import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../connection', () => ({
  getConnection: vi.fn(),
  saveTokens: vi.fn(),
  markNeedsReconnect: vi.fn(),
  saveDeltaLink: vi.fn(),
}))

import { getConnection, saveTokens, markNeedsReconnect, saveDeltaLink } from '../connection'
import { sendMail, createEvent, deltaEvents, GraphReconnectRequired, GraphNotConnected } from '../client'

const FUTURE = new Date(Date.now() + 3600_000)
const PAST = new Date(Date.now() - 1000)

const conn = (over = {}) => ({
  email: 'nurselarak@outlook.com', accessToken: 'at-1', refreshToken: 'rt-1',
  expiresAt: FUTURE, status: 'connected' as const, deltaLink: null, ...over,
})

type Call = { url: string; init: RequestInit }
function mockFetch(handler: (c: Call) => { status: number; body?: unknown }) {
  const calls: Call[] = []
  global.fetch = vi.fn().mockImplementation((url: string, init: RequestInit) => {
    const call = { url, init }
    calls.push(call)
    const r = handler(call)
    return Promise.resolve({
      ok: r.status >= 200 && r.status < 300, status: r.status,
      json: () => Promise.resolve(r.body ?? {}), text: () => Promise.resolve(JSON.stringify(r.body ?? {})),
    })
  }) as typeof global.fetch
  return calls
}
const isToken = (c: Call) => c.url.includes('login.microsoftonline.com')
const auth = (c: Call) => (c.init.headers as Record<string, string>).Authorization

beforeEach(() => {
  vi.clearAllMocks()
  process.env.MICROSOFT_CLIENT_ID = 'cid'
  process.env.MICROSOFT_CLIENT_SECRET = 'secret'
})

describe('graph client — sendMail', () => {
  it('posts to /me/sendMail with the bearer token and a base64 PDF attachment', async () => {
    vi.mocked(getConnection).mockResolvedValue(conn())
    const calls = mockFetch(() => ({ status: 202 }))

    await sendMail({
      to: 'jane@example.com', subject: 'Invoice INV-1', body: 'Hello',
      attachment: { filename: 'INV-1.pdf', contentType: 'application/pdf', content: Buffer.from('%PDF-x') },
    })

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://graph.microsoft.com/v1.0/me/sendMail')
    expect(auth(calls[0])).toBe('Bearer at-1')
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      message: {
        subject: 'Invoice INV-1',
        body: { contentType: 'Text', content: 'Hello' },
        toRecipients: [{ emailAddress: { address: 'jane@example.com' } }],
        attachments: [{
          '@odata.type': '#microsoft.graph.fileAttachment', name: 'INV-1.pdf',
          contentType: 'application/pdf', contentBytes: Buffer.from('%PDF-x').toString('base64'),
        }],
      },
      saveToSentItems: true,
    })
  })

  it('throws GraphNotConnected when no connection exists', async () => {
    vi.mocked(getConnection).mockResolvedValue(null)
    mockFetch(() => ({ status: 202 }))
    await expect(sendMail({ to: 'a@b.c', subject: 's', body: 'b' })).rejects.toBeInstanceOf(GraphNotConnected)
  })
})

describe('graph client — token refresh', () => {
  it('refreshes an expired token before calling Graph and saves the rotated tokens', async () => {
    vi.mocked(getConnection).mockResolvedValue(conn({ expiresAt: PAST }))
    const calls = mockFetch(c => isToken(c)
      ? { status: 200, body: { access_token: 'at-2', refresh_token: 'rt-2', expires_in: 3600 } }
      : { status: 202 })

    await sendMail({ to: 'a@b.c', subject: 's', body: 'b' })

    const tokenCall = calls.find(isToken)!
    const form = new URLSearchParams(tokenCall.init.body as string)
    expect(form.get('grant_type')).toBe('refresh_token')
    expect(form.get('refresh_token')).toBe('rt-1')
    expect(form.get('client_id')).toBe('cid')
    expect(saveTokens).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'at-2', refreshToken: 'rt-2' }))
    expect(auth(calls.find(c => !isToken(c))!)).toBe('Bearer at-2')
  })

  it('refreshes and retries once on a 401', async () => {
    vi.mocked(getConnection).mockResolvedValue(conn())
    let graphHits = 0
    const calls = mockFetch(c => {
      if (isToken(c)) return { status: 200, body: { access_token: 'at-2', refresh_token: 'rt-2', expires_in: 3600 } }
      return { status: ++graphHits === 1 ? 401 : 202 }
    })

    await sendMail({ to: 'a@b.c', subject: 's', body: 'b' })

    const graphCalls = calls.filter(c => !isToken(c))
    expect(graphCalls.map(auth)).toEqual(['Bearer at-1', 'Bearer at-2'])
  })

  it('marks the connection for reconnect when the refresh is rejected', async () => {
    vi.mocked(getConnection).mockResolvedValue(conn({ expiresAt: PAST }))
    mockFetch(() => ({ status: 400, body: { error: 'invalid_grant' } }))

    await expect(sendMail({ to: 'a@b.c', subject: 's', body: 'b' })).rejects.toBeInstanceOf(GraphReconnectRequired)
    expect(markNeedsReconnect).toHaveBeenCalled()
  })

  it('does not call Graph when the connection already needs reconnecting', async () => {
    vi.mocked(getConnection).mockResolvedValue(conn({ status: 'needs_reconnect' }))
    const calls = mockFetch(() => ({ status: 202 }))
    await expect(sendMail({ to: 'a@b.c', subject: 's', body: 'b' })).rejects.toBeInstanceOf(GraphReconnectRequired)
    expect(calls).toHaveLength(0)
  })
})

describe('graph client — calendar', () => {
  it('creates an event and returns its id', async () => {
    vi.mocked(getConnection).mockResolvedValue(conn())
    const calls = mockFetch(() => ({ status: 201, body: { id: 'evt-1' } }))

    const res = await createEvent({ subject: 'Clinic', start: '2026-12-28T09:00:00Z', end: '2026-12-28T09:30:00Z' })

    expect(res.id).toBe('evt-1')
    expect(calls[0].url).toBe('https://graph.microsoft.com/v1.0/me/events')
    expect(JSON.parse(calls[0].init.body as string)).toMatchObject({
      subject: 'Clinic',
      start: { dateTime: '2026-12-28T09:00:00Z', timeZone: 'UTC' },
      end: { dateTime: '2026-12-28T09:30:00Z', timeZone: 'UTC' },
    })
  })

  it('follows delta pages and stores the final deltaLink', async () => {
    vi.mocked(getConnection).mockResolvedValue(conn())
    const calls = mockFetch(c => c.url.includes('page2')
      ? { status: 200, body: { value: [{ id: 'e2' }], '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/me/calendarView/delta?delta=D2' } }
      : { status: 200, body: { value: [{ id: 'e1' }], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/page2' } })

    const res = await deltaEvents({ from: '2026-12-01', to: '2027-02-01' })

    expect(res.events.map(e => e.id)).toEqual(['e1', 'e2'])
    expect(calls[0].url).toContain('/me/calendarView/delta')
    expect(saveDeltaLink).toHaveBeenCalledWith('https://graph.microsoft.com/v1.0/me/calendarView/delta?delta=D2')
  })

  it('resumes from the stored deltaLink', async () => {
    vi.mocked(getConnection).mockResolvedValue(conn({ deltaLink: 'https://graph.microsoft.com/v1.0/stored?delta=D1' }))
    const calls = mockFetch(() => ({ status: 200, body: { value: [], '@odata.deltaLink': 'https://x/d3' } }))

    await deltaEvents({ from: '2026-12-01', to: '2027-02-01' })

    expect(calls[0].url).toBe('https://graph.microsoft.com/v1.0/stored?delta=D1')
  })
})
