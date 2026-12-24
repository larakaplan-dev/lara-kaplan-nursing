import { NextRequest, NextResponse } from 'next/server'
import { createHash, randomBytes } from 'node:crypto'
import { GRAPH_SCOPES } from '@/lib/graph/client'

const tenant = () => process.env.MICROSOFT_TENANT || 'consumers'

export async function GET(req: NextRequest) {
  const state = randomBytes(16).toString('hex')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')

  const url = new URL(`https://login.microsoftonline.com/${tenant()}/oauth2/v2.0/authorize`)
  url.search = new URLSearchParams({
    client_id: process.env.MICROSOFT_CLIENT_ID!,
    response_type: 'code',
    redirect_uri: `${req.nextUrl.origin}/api/integrations/microsoft/callback`,
    response_mode: 'query',
    scope: GRAPH_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString()

  const res = NextResponse.redirect(url)
  const cookie = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, maxAge: 600, path: '/api/integrations/microsoft' }
  res.cookies.set('ms_oauth_state', state, cookie)
  res.cookies.set('ms_oauth_verifier', verifier, cookie)
  return res
}
