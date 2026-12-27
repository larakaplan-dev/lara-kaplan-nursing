import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { GET, POST } from '../route'

const TEMPLATE = {
  id: '77777777-7777-4777-8777-777777777777', name: 'Invoice', category: 'invoice',
  subject_template: 'Invoice {{invoice_number}}', body_template: 'Dear {{parent_name}}', is_default: true,
}

function setup(data: unknown = TEMPLATE) {
  const chain = makeChain({ data, error: null })
  vi.mocked(createAdminClient).mockReturnValue({ from: vi.fn(() => chain) } as never)
  return chain
}
const req = (url: string, init?: { method: string; body: unknown }) => new NextRequest(new URL(`http://localhost${url}`), init && {
  method: init.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.body),
})

beforeEach(() => vi.clearAllMocks())

describe('GET /api/email-templates', () => {
  it('lists templates, optionally for one category', async () => {
    const chain = setup([TEMPLATE])

    const res = await GET(req('/api/email-templates?category=invoice'))

    expect(res.status).toBe(200)
    expect((await res.json()).templates).toEqual([TEMPLATE])
    expect(chain.eq).toHaveBeenCalledWith('category', 'invoice')
  })

  it('rejects an unknown category', async () => {
    setup([])
    expect((await GET(req('/api/email-templates?category=spam'))).status).toBe(400)
  })
})

describe('POST /api/email-templates', () => {
  const body = { name: 'Invoice', category: 'invoice', subject_template: 'Invoice {{invoice_number}}', body_template: 'Dear {{parent_name}}' }

  it('creates a template and audits it', async () => {
    const chain = setup()

    const res = await POST(req('/api/email-templates', { method: 'POST', body }))

    expect(res.status).toBe(201)
    expect(chain.insert).toHaveBeenCalledWith([expect.objectContaining(body)])
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'email_templates', TEMPLATE.id, 'Invoice')
  })

  it('rejects a missing name or body', async () => {
    setup()
    expect((await POST(req('/api/email-templates', { method: 'POST', body: { ...body, name: '' } }))).status).toBe(400)
    expect((await POST(req('/api/email-templates', { method: 'POST', body: { ...body, body_template: '' } }))).status).toBe(400)
  })

  it('refuses an appointment template that uses clinical or billing variables', async () => {
    const chain = setup()

    const res = await POST(req('/api/email-templates', {
      method: 'POST',
      body: { ...body, category: 'appointment', subject_template: '{{consult_type}} visit', body_template: '{{invoice_total}}' },
    }))

    expect(res.status).toBe(422)
    expect((await res.json()).unsafe_variables).toEqual(['consult_type', 'invoice_total'])
    expect(chain.insert).not.toHaveBeenCalled()
  })
})
