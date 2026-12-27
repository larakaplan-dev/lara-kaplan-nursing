import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { PATCH, DELETE } from '../route'

const ID = '77777777-7777-4777-8777-777777777777'
const TEMPLATE = {
  id: ID, name: 'Invoice', category: 'invoice',
  subject_template: 'Invoice {{invoice_number}}', body_template: 'Dear {{parent_name}}', is_default: false,
}

function setup(data: unknown = TEMPLATE) {
  const chain = makeChain({ data, error: null })
  vi.mocked(createAdminClient).mockReturnValue({ from: vi.fn(() => chain) } as never)
  return chain
}
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = (method: string, body?: unknown) => new NextRequest(new URL(`http://localhost/api/email-templates/${ID}`), {
  method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
})

beforeEach(() => vi.clearAllMocks())

describe('PATCH /api/email-templates/[id]', () => {
  it('edits a template and audits the change', async () => {
    const chain = setup()

    const res = await PATCH(req('PATCH', { name: 'Invoice (new)' }), ctx())

    expect(res.status).toBe(200)
    expect(chain.update).toHaveBeenCalledWith({ name: 'Invoice (new)' })
    expect(logAudit).toHaveBeenCalledWith('UPDATE', 'email_templates', ID, 'Invoice', { name: 'Invoice (new)' })
  })

  it('making a template the default clears the default of its category first', async () => {
    const chain = setup()

    await PATCH(req('PATCH', { is_default: true }), ctx())

    expect(chain.update).toHaveBeenNthCalledWith(1, { is_default: false })
    expect(chain.neq).toHaveBeenCalledWith('id', ID)
    expect(chain.update).toHaveBeenNthCalledWith(2, { is_default: true })
  })

  it('refuses to put clinical variables into an appointment template', async () => {
    const chain = setup({ ...TEMPLATE, category: 'appointment' })

    const res = await PATCH(req('PATCH', { body_template: 'Vaccine for {{patient_name}}' }), ctx())

    expect(res.status).toBe(422)
    expect(chain.update).not.toHaveBeenCalled()
  })

  it('rejects a non-UUID id', async () => {
    setup()
    expect((await PATCH(req('PATCH', { name: 'x' }), ctx('nope'))).status).toBe(400)
  })
})

describe('DELETE /api/email-templates/[id]', () => {
  it('deletes the template and audits it', async () => {
    const chain = setup()

    const res = await DELETE(req('DELETE'), ctx())

    expect(res.status).toBe(200)
    expect(chain.delete).toHaveBeenCalled()
    expect(logAudit).toHaveBeenCalledWith('DELETE', 'email_templates', ID, 'Invoice')
  })
})
