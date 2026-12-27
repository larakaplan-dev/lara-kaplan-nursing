import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AppointmentDrawer } from './AppointmentDrawer'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const APPOINTMENT = {
  id: 'a1', parent_id: PARENT_ID, starts_at: '2026-12-28T08:00:00.000Z', consult_type: 'Consult Vaccine' as const,
  status: 'scheduled' as const, notes: 'Hexavalent due', parents: { client_name: 'Jane Smith' },
  appointment_patients: [{ patient_id: 'pt1', patients: { id: 'pt1', baby_name: 'Mia' } }],
}
const TEMPLATES = [
  { id: 't-conf', name: 'Appointment confirmation', category: 'appointment', is_default: true,
    subject_template: 'Appointment confirmation: {{appointment_date}}',
    body_template: 'Dear {{parent_name}}, confirming {{appointment_date}} at {{appointment_time}}.' },
  { id: 't-rem', name: 'Appointment reminder', category: 'appointment', is_default: false,
    subject_template: 'Reminder: appointment on {{appointment_date}}',
    body_template: 'Dear {{parent_name}}, a reminder for {{appointment_time}}.' },
]

type Call = { url: string; method: string; body?: unknown }
function mockApi() {
  const calls: Call[] = []
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : undefined })
    const json = url.startsWith('/api/email-templates') ? { templates: TEMPLATES }
      : method === 'GET' ? { parent: { id: PARENT_ID, client_name: 'Jane Smith', email: 'jane@example.com' } }
      : { email: { id: 'e1' } }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(json) })
  }) as typeof global.fetch
  return calls
}

function renderDrawer() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppointmentDrawer appointment={APPOINTMENT} onClose={vi.fn()} /></QueryClientProvider>)
}

beforeEach(() => vi.clearAllMocks())

describe('AppointmentDrawer — emails', () => {
  it('Send Confirmation opens a POPIA-safe preview and logs the email against the parent and appointment', async () => {
    const user = userEvent.setup()
    const calls = mockApi()
    renderDrawer()

    await user.click(screen.getByRole('button', { name: /send confirmation/i }))

    const composer = (await screen.findAllByRole('dialog')).at(-1)!
    await vi.waitFor(() => expect(within(composer).getByLabelText('Subject')).toHaveValue('Appointment confirmation: Monday 28 December 2026'))
    expect(within(composer).getByLabelText('Message')).toHaveValue('Dear Jane Smith, confirming Monday 28 December 2026 at 10:00.')
    expect(calls.filter(c => c.method === 'POST')).toHaveLength(0)

    await user.click(within(composer).getByRole('button', { name: /send email/i }))
    await vi.waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      url: `/api/parents/${PARENT_ID}/emails`, method: 'POST',
      body: expect.objectContaining({ appointment_id: 'a1', template_id: 't-conf' }),
    })))
  })

  it('never puts clinical detail from the appointment into the email', async () => {
    const user = userEvent.setup()
    mockApi()
    renderDrawer()

    await user.click(screen.getByRole('button', { name: /send confirmation/i }))

    const composer = (await screen.findAllByRole('dialog')).at(-1)!
    await vi.waitFor(() => expect((within(composer).getByLabelText('Message') as HTMLTextAreaElement).value).toContain('Jane Smith'))
    const text = (within(composer).getByLabelText('Subject') as HTMLInputElement).value + (within(composer).getByLabelText('Message') as HTMLTextAreaElement).value
    expect(text).not.toMatch(/hexavalent|vaccine|mia/i)
  })

  it('Send Reminder opens the reminder template instead', async () => {
    const user = userEvent.setup()
    mockApi()
    renderDrawer()

    await user.click(screen.getByRole('button', { name: /send reminder/i }))

    const composer = (await screen.findAllByRole('dialog')).at(-1)!
    await vi.waitFor(() => expect(within(composer).getByLabelText('Subject')).toHaveValue('Reminder: appointment on Monday 28 December 2026'))
  })
})
