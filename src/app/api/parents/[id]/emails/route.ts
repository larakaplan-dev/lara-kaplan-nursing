import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { getParent } from '@/lib/db/parents'
import { updateInvoice } from '@/lib/db/invoices'
import { listSentEmails, logSentEmail } from '@/lib/db/sentEmails'
import { renderInvoicePdf } from '@/lib/invoicePdf'
import { GraphNotConnected, GraphReconnectRequired, sendMail, type MailAttachment } from '@/lib/graph/client'

const UUID = z.string().uuid()

const SendEmailSchema = z.object({
  subject: z.string().min(1, 'subject is required'),
  body: z.string().min(1, 'body is required'),
  invoice_id: UUID.optional(),
  appointment_id: UUID.optional(),
  template_id: UUID.optional(),
})

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: RouteContext) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })
  const { data, error } = await listSentEmails({ parent_id: id })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ emails: data })
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const parsed = SendEmailSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  const input = parsed.data

  const { data: parent, error: parentError } = await getParent(id)
  if (parentError || !parent) {
    return NextResponse.json({ error: parentError?.message ?? 'Parent not found' }, { status: parentError?.code === 'PGRST116' ? 404 : 500 })
  }
  if (!parent.email) {
    return NextResponse.json({ error: 'This parent has no email address on file', code: 'NO_EMAIL' }, { status: 422 })
  }

  let attachment: MailAttachment | undefined
  let invoiceStatus: string | undefined
  if (input.invoice_id) {
    const pdf = await renderInvoicePdf(input.invoice_id)
    if (!pdf) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    if (pdf.invoice.parent_id !== id) {
      return NextResponse.json({ error: 'Invoice does not belong to this parent' }, { status: 422 })
    }
    attachment = { filename: pdf.filename, contentType: 'application/pdf', content: pdf.buffer }
    invoiceStatus = pdf.invoice.status
  }

  const record = {
    parent_id: id,
    invoice_id: input.invoice_id ?? null,
    appointment_id: input.appointment_id ?? null,
    template_id: input.template_id ?? null,
    recipient_email: parent.email as string,
    subject: input.subject,
    body_text: input.body,
    attachment_filename: attachment?.filename ?? null,
  }

  try {
    await sendMail({ to: record.recipient_email, subject: input.subject, body: input.body, attachment })
  } catch (e) {
    await logSentEmail({ ...record, status: 'failed', error_message: e instanceof Error ? e.message : 'Send failed' })
    if (e instanceof GraphReconnectRequired || e instanceof GraphNotConnected) {
      return NextResponse.json({ error: e.message, code: 'RECONNECT_REQUIRED' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Failed to send email' }, { status: 502 })
  }

  const { data: logged } = await logSentEmail({ ...record, status: 'sent' })
  if (input.invoice_id && invoiceStatus === 'draft') await updateInvoice(input.invoice_id, { status: 'sent' })

  const emailId = (logged as { id: string } | null)?.id
  if (emailId) await logAudit('CREATE', 'sent_emails', emailId, `Email to ${record.recipient_email} · ${input.subject}`)
  return NextResponse.json({ email: { id: emailId, ...record, status: 'sent' } }, { status: 201 })
}
