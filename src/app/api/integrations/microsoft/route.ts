import { NextResponse } from 'next/server'
import { logAudit } from '@/lib/audit'
import { disconnect } from '@/lib/graph/connection'

export async function DELETE() {
  const { data, error } = await disconnect()
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'Not connected' }, { status: error ? 500 : 404 })
  const row = data as { id: string; connected_email: string }
  await logAudit('DELETE', 'integration_connections', row.id, `Microsoft Graph · ${row.connected_email}`)
  return NextResponse.json({ ok: true })
}
