import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { POST } from '../route'

const ID = '77777777-7777-4777-8777-777777777777'
const TEMPLATE = {
  id: ID, name: 'Invoice', category: 'invoice',
  subject_template: 'Invoice {{invoice_number}}', body_template: 'Dear {{parent_name}}', is_default: true,
}
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = () => new NextRequest(new URL(`http://localhost/api/email-templates/${ID}/duplicate`), { method: 'POST' })

beforeEach(() => vi.clearAllMocks())

describe('POST /api/email-templates/[id]/duplicate', () => {
  it('copies the template as a non-default "(copy)" and audits it', async () => {
    const chain = makeChain({ data: TEMPLATE, error: null })
    vi.mocked(createAdminClient).mockReturnValue({ from: vi.fn(() => chain) } as never)

    const res = await POST(req(), ctx())

    expect(res.status).toBe(201)
    expect(chain.insert).toHaveBeenCalledWith([{
      name: 'Invoice (copy)', category: 'invoice',
      subject_template: TEMPLATE.subject_template, body_template: TEMPLATE.body_template, is_default: false,
    }])
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'email_templates', ID, 'Invoice (copy)')
  })

  it('rejects a non-UUID id', async () => {
    expect((await POST(req(), ctx('nope'))).status).toBe(400)
  })
})
