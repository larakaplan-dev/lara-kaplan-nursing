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

export interface ComposerInvoice {
  id: string
  invoice_number: string
  status: string
  patient_name: string
}

interface Props {
  open: boolean
  parentId: string
  /** When given, the Invoice / Paid receipt PDF is attached by the server. */
  invoice?: ComposerInvoice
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

export function EmailComposerDialog({ open, parentId, invoice, onClose }: Props) {
  const qc = useQueryClient()
  const [subject, setSubject] = useState<string | null>(null)
  const [body, setBody] = useState<string | null>(null)
  const [newEmail, setNewEmail] = useState('')
  const [savedEmail, setSavedEmail] = useState<string | null>(null)
  const [reconnect, setReconnect] = useState(false)

  const { data } = useQuery<{ parent: { client_name: string; email: string | null } }>({
    queryKey: ['parent', parentId],
    queryFn: () => fetch(`/api/parents/${parentId}`).then(r => r.json()),
    enabled: open,
  })
  const parent = data?.parent
  const email = savedEmail ?? parent?.email ?? null
  const initial = defaults(invoice, parent?.client_name)
  const subjectValue = subject ?? initial.subject
  const bodyValue = body ?? initial.body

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
        body: JSON.stringify({ ...(invoice && { invoice_id: invoice.id }), subject: subjectValue, body: bodyValue }),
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
          {reconnect && (
            <p className="text-xs text-destructive">Outlook connection expired. Reconnect Outlook in Settings, then try again.</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!email || !subjectValue.trim() || !bodyValue.trim() || send.isPending} onClick={() => send.mutate()}>
            Send email
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
