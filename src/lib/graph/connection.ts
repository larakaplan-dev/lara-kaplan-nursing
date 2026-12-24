import { createAdminClient } from '@/lib/supabase/admin'
import { decryptSecret, encryptSecret } from '@/lib/tokenCrypto'

// Server-only. The table has RLS enabled with no policies, so only the admin client can read it.

const PROVIDER = 'microsoft'

export interface GraphConnection {
  email: string
  accessToken: string
  refreshToken: string
  expiresAt: Date
  status: 'connected' | 'needs_reconnect'
  deltaLink: string | null
}

export interface ConnectionStatus {
  connected: boolean
  email: string | null
  needsReconnect: boolean
}

interface Row {
  connected_email: string
  access_token_enc: string
  refresh_token_enc: string
  expires_at: string
  status: 'connected' | 'needs_reconnect'
  delta_link: string | null
}

export async function getConnection(): Promise<GraphConnection | null> {
  const { data } = await createAdminClient()
    .from('integration_connections')
    .select('*')
    .eq('provider', PROVIDER)
    .maybeSingle()
  const row = data as Row | null
  if (!row) return null
  return {
    email: row.connected_email,
    accessToken: decryptSecret(row.access_token_enc),
    refreshToken: decryptSecret(row.refresh_token_enc),
    expiresAt: new Date(row.expires_at),
    status: row.status,
    deltaLink: row.delta_link,
  }
}

/** Never returns tokens: safe to expose to the browser. */
export async function getConnectionStatus(): Promise<ConnectionStatus> {
  const { data } = await createAdminClient()
    .from('integration_connections')
    .select('connected_email, status')
    .eq('provider', PROVIDER)
    .maybeSingle()
  const row = data as Pick<Row, 'connected_email' | 'status'> | null
  return { connected: !!row, email: row?.connected_email ?? null, needsReconnect: row?.status === 'needs_reconnect' }
}

export async function connect(input: { email: string; accessToken: string; refreshToken: string; expiresAt: Date }) {
  return createAdminClient().from('integration_connections').upsert({
    provider: PROVIDER,
    connected_email: input.email,
    access_token_enc: encryptSecret(input.accessToken),
    refresh_token_enc: encryptSecret(input.refreshToken),
    expires_at: input.expiresAt.toISOString(),
    status: 'connected',
    delta_link: null,
  }, { onConflict: 'provider' }).select('id').single()
}

export async function saveTokens(input: { accessToken: string; refreshToken: string; expiresAt: Date }) {
  return createAdminClient().from('integration_connections').update({
    access_token_enc: encryptSecret(input.accessToken),
    refresh_token_enc: encryptSecret(input.refreshToken),
    expires_at: input.expiresAt.toISOString(),
    status: 'connected',
  }).eq('provider', PROVIDER)
}

export async function markNeedsReconnect() {
  return createAdminClient().from('integration_connections')
    .update({ status: 'needs_reconnect' }).eq('provider', PROVIDER)
}

export async function saveDeltaLink(deltaLink: string) {
  return createAdminClient().from('integration_connections')
    .update({ delta_link: deltaLink }).eq('provider', PROVIDER)
}

export async function disconnect() {
  return createAdminClient().from('integration_connections')
    .delete().eq('provider', PROVIDER).select('id, connected_email').single()
}
