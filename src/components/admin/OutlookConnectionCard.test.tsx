import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { OutlookConnectionCard } from './OutlookConnectionCard'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

function mockStatus(status: unknown) {
  const calls: { url: string; method: string }[] = []
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET' })
    return Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith('/status') ? status : { ok: true }) })
  }) as typeof global.fetch
  return calls
}
function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><OutlookConnectionCard /></QueryClientProvider>)
}

beforeEach(() => vi.clearAllMocks())

describe('OutlookConnectionCard', () => {
  it('offers Connect Outlook when not connected', async () => {
    mockStatus({ connected: false, email: null, needsReconnect: false })
    renderCard()
    const link = await screen.findByRole('link', { name: /connect outlook/i })
    expect(link).toHaveAttribute('href', '/api/integrations/microsoft/connect')
    expect(screen.queryByRole('button', { name: /disconnect/i })).toBeNull()
  })

  it('shows the connected mailbox and a Disconnect control', async () => {
    const calls = mockStatus({ connected: true, email: 'nurselarak@outlook.com', needsReconnect: false })
    const user = userEvent.setup()
    renderCard()

    expect(await screen.findByText('nurselarak@outlook.com')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /disconnect/i }))

    await vi.waitFor(() => expect(calls).toContainEqual({ url: '/api/integrations/microsoft', method: 'DELETE' }))
  })

  it('prompts to reconnect when the token refresh failed', async () => {
    mockStatus({ connected: true, email: 'nurselarak@outlook.com', needsReconnect: true })
    renderCard()

    expect(await screen.findByText(/connection expired/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /reconnect outlook/i })).toHaveAttribute('href', '/api/integrations/microsoft/connect')
  })
})
