import { render, screen, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SentEmailHistory } from './SentEmailHistory'

const EMAILS = [
  { id: 'e1', recipient_email: 'jane@example.com', subject: 'Invoice INV-1 from Lara Kaplan', status: 'sent',
    attachment_filename: 'invoice-INV-1-Jane.pdf', sent_at: '2026-12-28T10:00:00Z' },
  { id: 'e2', recipient_email: 'jane@example.com', subject: 'Hello', status: 'failed',
    attachment_filename: null, sent_at: '2026-12-27T08:00:00Z' },
]

function renderHistory(props: { parentId?: string; invoiceId?: string }, emails: unknown[] = EMAILS) {
  const urls: string[] = []
  global.fetch = vi.fn().mockImplementation((url: string) => {
    urls.push(url)
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ emails }) })
  }) as typeof global.fetch
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><SentEmailHistory {...props} /></QueryClientProvider>)
  return urls
}

beforeEach(() => vi.clearAllMocks())

describe('SentEmailHistory', () => {
  it('shows recipient, subject, time, attachment and delivery status for a parent', async () => {
    const urls = renderHistory({ parentId: 'p1' })

    const row = (await screen.findByText('Invoice INV-1 from Lara Kaplan')).closest('tr') as HTMLElement
    expect(urls[0]).toBe('/api/parents/p1/emails')
    expect(within(row).getByText('jane@example.com')).toBeInTheDocument()
    expect(within(row).getByText('invoice-INV-1-Jane.pdf')).toBeInTheDocument()
    expect(within(row).getByText('Sent')).toBeInTheDocument()
    expect(within(row).getByText(/28\/12\/2026/)).toBeInTheDocument()

    const failed = screen.getByText('Hello').closest('tr') as HTMLElement
    expect(within(failed).getByText('Failed')).toBeInTheDocument()
  })

  it('loads the history of a single invoice', async () => {
    const urls = renderHistory({ invoiceId: 'i1' })
    await screen.findByText('Hello')
    expect(urls[0]).toBe('/api/invoices/i1/emails')
  })

  it('says so when nothing has been sent', async () => {
    renderHistory({ parentId: 'p1' }, [])
    expect(await screen.findByText(/no emails sent yet/i)).toBeInTheDocument()
  })
})
