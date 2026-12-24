import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { randomBytes } from 'node:crypto'
import { makeClient } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { GET as connectRoute } from '../connect/route'
import { GET as callbackRoute } from '../callback/route'
import { GET as statusRoute } from '../status/route'
import { DELETE as disconnectRoute } from '../route'

const CONN_ID = '55555555-5555-4555-8555-555555555555'
const ORIGIN = 'http://localhost'

beforeEach(() => {
  vi.clearAllMocks()
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  process.env.MICROSOFT_CLIENT_ID = 'cid'
  process.env.MICROSOFT_CLIENT_SECRET = 'secret'
})

const req = (path: string, cookies: Record<string, string> = {}) => {
  const r = new NextRequest(new URL(path, ORIGIN))
  for (const [k, v] of Object.entries(cookies)) r.cookies.set(k, v)
  return r
}

describe('GET /api/integrations/microsoft/connect', () => {
  it('redirects to Microsoft asking only for least-privilege scopes, with state and PKCE', async () => {
    const res = await connectRoute(req('/api/integrations/microsoft/connect'))

    expect(res.status).toBe(307)
    const url = new URL(res.headers.get('location')!)
    expect(url.origin + url.pathname).toBe('https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize')
    const scopes = url.searchParams.get('scope')!.split(' ').sort()
    expect(scopes).toEqual(['Calendars.ReadWrite', 'Mail.Send', 'offline_access'])
    expect(scopes).not.toContain('Mail.Read')
    expect(url.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/integrations/microsoft/callback`)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('state')).toBeTruthy()
    expect(res.cookies.get('ms_oauth_state')?.value).toBe(url.searchParams.get('state'))
    expect(res.cookies.get('ms_oauth_state')?.httpOnly).toBe(true)
    expect(res.cookies.get('ms_oauth_verifier')?.httpOnly).toBe(true)
  })
})

describe('GET /api/integrations/microsoft/callback', () => {
  const cookies = { ms_oauth_state: 'good', ms_oauth_verifier: 'ver' }

  function mockMicrosoft() {
    const calls: { url: string; body?: string }[] = []
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body as string | undefined })
      const json = url.includes('/token')
        ? { access_token: 'plain-access', refresh_token: 'plain-refresh', expires_in: 3600 }
        : { mail: 'nurselarak@outlook.com' }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(json) })
    }) as typeof global.fetch
    return calls
  }

  it('exchanges the code, stores only encrypted tokens, and audits the connection', async () => {
    const client = makeClient({ data: { id: CONN_ID }, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)
    const calls = mockMicrosoft()

    const res = await callbackRoute(req('/api/integrations/microsoft/callback?code=abc&state=good', cookies))

    const tokenForm = new URLSearchParams(calls[0].body)
    expect(tokenForm.get('grant_type')).toBe('authorization_code')
    expect(tokenForm.get('code')).toBe('abc')
    expect(tokenForm.get('code_verifier')).toBe('ver')

    const stored = client._chain.upsert.mock.calls[0][0]
    expect(stored.connected_email).toBe('nurselarak@outlook.com')
    expect(JSON.stringify(stored)).not.toContain('plain-access')
    expect(JSON.stringify(stored)).not.toContain('plain-refresh')
    expect(stored.access_token_enc).toBeTruthy()
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'integration_connections', CONN_ID, expect.stringContaining('nurselarak@outlook.com'))
    expect(new URL(res.headers.get('location')!).pathname).toBe('/admin')
  })

  it('rejects a callback whose state does not match the cookie', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: { id: CONN_ID }, error: null }))
    const calls = mockMicrosoft()

    const res = await callbackRoute(req('/api/integrations/microsoft/callback?code=abc&state=evil', cookies))

    expect(calls).toHaveLength(0)
    expect(new URL(res.headers.get('location')!).searchParams.get('outlook')).toBe('error')
  })

  it('redirects with an error when the user denies consent', async () => {
    const res = await callbackRoute(req('/api/integrations/microsoft/callback?error=access_denied&state=good', cookies))
    expect(new URL(res.headers.get('location')!).searchParams.get('outlook')).toBe('error')
  })
})

describe('GET /api/integrations/microsoft/status', () => {
  it('reports the connected mailbox without exposing any token', async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      makeClient({ data: { connected_email: 'nurselarak@outlook.com', status: 'needs_reconnect' }, error: null }),
    )
    const body = await (await statusRoute()).json()
    expect(body).toEqual({ connected: true, email: 'nurselarak@outlook.com', needsReconnect: true })
  })

  it('reports not connected when there is no row', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: null, error: null }))
    expect(await (await statusRoute()).json()).toEqual({ connected: false, email: null, needsReconnect: false })
  })
})

describe('DELETE /api/integrations/microsoft', () => {
  it('removes the stored tokens and audits the disconnect', async () => {
    const client = makeClient({ data: { id: CONN_ID, connected_email: 'nurselarak@outlook.com' }, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await disconnectRoute()

    expect(res.status).toBe(200)
    expect(client.from).toHaveBeenCalledWith('integration_connections')
    expect(client._chain.delete).toHaveBeenCalled()
    expect(logAudit).toHaveBeenCalledWith('DELETE', 'integration_connections', CONN_ID, expect.stringContaining('nurselarak@outlook.com'))
  })
})
