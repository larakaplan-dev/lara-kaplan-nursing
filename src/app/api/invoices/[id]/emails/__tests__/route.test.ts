import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { GET } from '../route'
import { GET as GET_PARENT } from '@/app/api/parents/[id]/emails/route'

const ID = '33333333-3333-4333-8333-333333333333'
const EMAIL = { id: 'e1', recipient_email: 'jane@example.com', subject: 'Invoice INV-1', status: 'sent', sent_at: '2026-12-28T10:00:00Z' }
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const req = () => new NextRequest(new URL('http://localhost/x'))

beforeEach(() => vi.clearAllMocks())

describe('GET /api/invoices/[id]/emails', () => {
  it('lists the sent emails for the invoice, newest first', async () => {
    const client = makeClient({ data: [EMAIL], error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await GET(req(), ctx(ID))

    expect((await res.json()).emails).toEqual([EMAIL])
    expect(client.from).toHaveBeenCalledWith('sent_emails')
    expect(client._chain.eq).toHaveBeenCalledWith('invoice_id', ID)
    expect(client._chain.order).toHaveBeenCalledWith('sent_at', { ascending: false })
  })

  it('rejects a non-UUID id', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: [], error: null }))
    expect((await GET(req(), ctx('abc'))).status).toBe(400)
  })
})

describe('GET /api/parents/[id]/emails', () => {
  it('lists the sent emails for the parent', async () => {
    const client = makeClient({ data: [EMAIL], error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await GET_PARENT(req(), ctx(ID))

    expect((await res.json()).emails).toEqual([EMAIL])
    expect(client._chain.eq).toHaveBeenCalledWith('parent_id', ID)
  })
})
