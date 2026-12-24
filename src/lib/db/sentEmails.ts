import { createAdminClient } from '@/lib/supabase/admin'

export interface SentEmail {
  id: string
  parent_id: string
  invoice_id: string | null
  appointment_id: string | null
  template_id: string | null
  recipient_email: string
  subject: string
  body_text: string
  attachment_filename: string | null
  status: 'sent' | 'failed'
  error_message: string | null
  provider_message_id: string | null
  sent_at: string
}

export type NewSentEmail = Omit<SentEmail, 'id' | 'sent_at' | 'provider_message_id' | 'error_message'> & {
  error_message?: string | null
}

export function logSentEmail(row: NewSentEmail) {
  return createAdminClient().from('sent_emails').insert(row).select('id').single()
}

export function listSentEmails(filter: { parent_id?: string; invoice_id?: string }) {
  let q = createAdminClient().from('sent_emails').select('*').order('sent_at', { ascending: false })
  if (filter.parent_id) q = q.eq('parent_id', filter.parent_id)
  if (filter.invoice_id) q = q.eq('invoice_id', filter.invoice_id)
  return q
}
