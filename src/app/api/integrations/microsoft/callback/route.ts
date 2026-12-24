import { NextRequest, NextResponse } from 'next/server'
import { logAudit } from '@/lib/audit'
import { connect } from '@/lib/graph/connection'
import { GRAPH_SCOPES, tokenEndpoint } from '@/lib/graph/client'

function done(req: NextRequest, outcome: 'connected' | 'error') {
  const res = NextResponse.redirect(new URL(`/admin?outlook=${outcome}`, req.nextUrl.origin))
  res.cookies.delete('ms_oauth_state')
  res.cookies.delete('ms_oauth_verifier')
  return res
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams
  const expectedState = req.cookies.get('ms_oauth_state')?.value
  const verifier = req.cookies.get('ms_oauth_verifier')?.value
  const code = params.get('code')

  if (params.get('error') || !code || !verifier || !expectedState || params.get('state') !== expectedState) {
    return done(req, 'error')
  }

  const tokenRes = await fetch(tokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: `${req.nextUrl.origin}/api/integrations/microsoft/callback`,
      client_id: process.env.MICROSOFT_CLIENT_ID!,
      client_secret: process.env.MICROSOFT_CLIENT_SECRET!,
      code_verifier: verifier,
      scope: GRAPH_SCOPES,
    }).toString(),
  })
  if (!tokenRes.ok) return done(req, 'error')
  const tokens = await tokenRes.json() as { access_token: string; refresh_token?: string; expires_in: number }
  if (!tokens.refresh_token) return done(req, 'error')

  // Our scopes do not include User.Read, so /me may be refused: fall back to the practice mailbox.
  let email = process.env.MICROSOFT_MAILBOX || 'nurselarak@outlook.com'
  const me = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  }).catch(() => null)
  if (me?.ok) {
    const profile = await me.json() as { mail?: string; userPrincipalName?: string }
    email = profile.mail || profile.userPrincipalName || email
  }

  const { data, error } = await connect({
    email,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
  })
  if (error || !data) return done(req, 'error')

  await logAudit('CREATE', 'integration_connections', (data as { id: string }).id, `Microsoft Graph · ${email}`)
  return done(req, 'connected')
}
