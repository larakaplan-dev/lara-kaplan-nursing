import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { listSentEmails } from '@/lib/db/sentEmails'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })
  const { data, error } = await listSentEmails({ invoice_id: id })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ emails: data })
}
