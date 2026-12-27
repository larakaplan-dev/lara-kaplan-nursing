'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PRACTICE } from '@/lib/practiceConfig'
import { formatZAR } from '@/lib/utils'
import { appointmentVariables, renderTemplate, unresolvedPlaceholders } from '@/lib/emailTemplates'
import type { EmailTemplate } from '@/lib/db/emailTemplates'

export interface ComposerInvoice {
  id: string
  invoice_number: string
  status: string
  patient_name: string
  grand_total_cents?: number
}

export interface ComposerAppointment {
  id: string
  starts_at: string
}

interface Props {
  open: boolean
  parentId: string
  /** When given, the Invoice / Paid receipt PDF is attached by the server. */
  invoice?: ComposerInvoice
  /** When given (and no invoice), composes an appointment confirmation/reminder logged against it. */
  appointment?: ComposerAppointment
  /** Template to start from, by name; falls back to the category default when absent. */
  preferredTemplateName?: string
  onClose: () => void
}

class SendError extends Error {
  constructor(message: string, public code?: string) { super(message) }
}

function firstName(full: string | undefined) {
  return full?.trim().split(/\s+/)[0] ?? ''
}

function defaults(invoice: ComposerInvoice | undefined, parentName: string | undefined) {
  if (!invoice) return { subject: '', body: `Dear ${firstName(parentName)},\n\n\nKind regards,\nLara Kaplan` }
  const paid = invoice.status === 'paid'
  return {
    subject: `${paid ? 'Receipt' : 'Invoice'} ${invoice.invoice_number} from Lara Kaplan`,
    body: `Dear ${firstName(parentName)},\n\nPlease find attached ${paid ? 'your receipt' : 'your invoice'} ${invoice.invoice_number} for ${invoice.patient_name}.\n\nKind regards,\nLara Kaplan\n${PRACTICE.phone ?? ''}`.trim(),
  }
}

export function EmailComposerDialog({ open, parentId, invoice, appointment, preferredTemplateName, onClose }: Props) {
  const qc = useQueryClient()
  const [subject, setSubject] = useState<string | null>(null)
  const [body, setBody] = useState<string | null>(null)
  const [newEmail, setNewEmail] = useState('')
  const [savedEmail, setSavedEmail] = useState<string | null>(null)
  const [reconnect, setReconnect] = useState(false)
  // undefined: follow the category default; null: no template; string: chosen template id
  const [templateId, setTemplateId] = useState<string | null | undefined>(undefined)
  const category = invoice ? 'invoice' : appointment ? 'appointment' : 'general'

  const { data } = useQuery<{ parent: { client_name: string; email: string | null } }>({
    queryKey: ['parent', parentId],
    queryFn: () => fetch(`/api/parents/${parentId}`).then(r => r.json()),
    enabled: open,
  })
  const parent = data?.parent
  const email = savedEmail ?? parent?.email ?? null

  const { data: templateData } = useQuery<{ templates: EmailTemplate[] }>({
    queryKey: ['email-templates', category],
    queryFn: () => fetch(`/api/email-templates?category=${category}`).then(r => r.json()),
    enabled: open,
  })
  const templates = templateData?.templates ?? []
  const template = templateId === null ? undefined
    : templateId ? templates.find(t => t.id === templateId)
    : templates.find(t => t.name === preferredTemplateName) ?? templates.find(t => t.is_default)

  const initial = template
    ? (({ subject, body }) => ({ subject, body }))(renderTemplate(template, {
        parent_name: parent?.client_name,
        invoice_number: invoice?.invoice_number,
        invoice_total: invoice?.grand_total_cents === undefined ? undefined : formatZAR(invoice.grand_total_cents),
        ...(appointment && appointmentVariables(appointment.starts_at)),
        practice_name: PRACTICE.name,
        practice_address: PRACTICE.address,
        practice_phone: PRACTICE.phone,
      }))
    : defaults(invoice, parent?.client_name)
  const subjectValue = subject ?? initial.subject
  const bodyValue = body ?? initial.body
  const unresolved = unresolvedPlaceholders(`${subjectValue}\n${bodyValue}`)

  const saveEmail = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/parents/${parentId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: newEmail.trim() }),
      })
      if (!res.ok) throw new Error('Failed to save email')
    },
    onSuccess: () => { setSavedEmail(newEmail.trim()); qc.invalidateQueries({ queryKey: ['parent', parentId] }) },
    onError: (e: Error) => toast.error(e.message),
  })

  const send = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/parents/${parentId}/emails`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(invoice && { invoice_id: invoice.id }),
          ...(appointment && { appointment_id: appointment.id }),
          ...(template && { template_id: template.id }),
          subject: subjectValue, body: bodyValue,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new SendError(typeof json?.error === 'string' ? json.error : 'Failed to send email', json?.code)
    },
    onSuccess: () => {
      toast.success(`Email sent to ${email}`)
      for (const key of ['sent-emails', 'invoice', 'invoices-all']) qc.invalidateQueries({ queryKey: [key] })
      onClose()
    },
    onError: (e: SendError) => {
      if (e.code === 'RECONNECT_REQUIRED') setReconnect(true)
      else toast.error(e.message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Send email</DialogTitle></DialogHeader>

        <div className="space-y-3 text-sm">
          {email ? (
            <p><span className="text-muted-foreground">To: </span><span>{email}</span></p>
          ) : (
            <div className="space-y-1">
              <Label htmlFor="parent-email">Parent email</Label>
              <p className="text-xs text-muted-foreground">No email on file. Enter one to save it to the parent&apos;s profile.</p>
              <div className="flex gap-2">
                <Input id="parent-email" type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} />
                <Button type="button" size="sm" disabled={!newEmail.trim() || saveEmail.isPending} onClick={() => saveEmail.mutate()}>Save email</Button>
              </div>
            </div>
          )}

          {templates.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor="email-template">Template</Label>
              <select id="email-template" className="w-full border rounded-md h-9 px-2 bg-background" value={template?.id ?? ''}
                onChange={e => { setTemplateId(e.target.value || null); setSubject(null); setBody(null) }}>
                <option value="">No template</option>
                {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="email-subject">Subject</Label>
            <Input id="email-subject" value={subjectValue} onChange={e => setSubject(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="email-body">Message</Label>
            <Textarea id="email-body" rows={8} value={bodyValue} onChange={e => setBody(e.target.value)} />
          </div>
          {invoice && (
            <p className="text-xs text-muted-foreground">
              Attachment: invoice-{invoice.invoice_number}-{invoice.patient_name.replace(/\s+/g, '-')}.pdf
            </p>
          )}
          {unresolved.length > 0 && (
            <p className="text-xs text-destructive">
              Fill in or remove before sending: {unresolved.map(v => `{{${v}}}`).join(', ')}
            </p>
          )}
          {reconnect && (
            <p className="text-xs text-destructive">Outlook connection expired. Reconnect Outlook in Settings, then try again.</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!email || !subjectValue.trim() || !bodyValue.trim() || unresolved.length > 0 || send.isPending} onClick={() => send.mutate()}>
            Send email
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
