'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { APPOINTMENT_STATUSES, type AppointmentStatus } from '@/lib/db/appointments'
import { EmailComposerDialog } from '@/components/email/EmailComposerDialog'
import { formatZAR } from '@/lib/utils'
import type { ProcedureCode } from '@/types'
import type { AppointmentListItem } from './types'

const STATUS_LABEL: Record<AppointmentStatus, string> = {
  scheduled: 'Scheduled', completed: 'Completed', cancelled: 'Cancelled', 'no-show': 'No-show',
}

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(typeof json?.error === 'string' ? json.error : 'Request failed')
  return json
}

export function AppointmentDrawer({ appointment, onClose }: { appointment: AppointmentListItem | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [receiptCode, setReceiptCode] = useState<ProcedureCode | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [composing, setComposing] = useState<'confirmation' | 'reminder' | null>(null)

  const { data: codes } = useQuery<{ codes: ProcedureCode[] }>({
    queryKey: ['procedure-codes'],
    queryFn: () => fetch('/api/procedure-codes').then(r => r.json()),
    enabled: receiptOpen,
  })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['appointments'] })
    qc.invalidateQueries({ queryKey: ['appointment-summary'] })
  }

  const setStatus = useMutation({
    mutationFn: (status: AppointmentStatus) => send(`/api/appointments/${appointment!.id}`, 'PATCH', { status }),
    onSuccess: () => { toast.success('Status updated'); refresh() },
    onError: (e: Error) => toast.error(e.message),
  })

  const quickReceipt = useMutation({
    mutationFn: (payment_method: 'Cash' | 'Cash at Clinic') => {
      const code = receiptCode!
      const patients = appointment!.appointment_patients
      return send(`/api/appointments/${appointment!.id}/quick-receipt`, 'POST', {
        payment_method,
        service_lines: [{
          patient_id: patients.length === 1 ? patients[0].patient_id : null,
          service_date: format(parseISO(appointment!.starts_at), 'yyyy-MM-dd'),
          description: code.description,
          procedure_code: code.code,
          unit_price_cents: code.price_cents,
          quantity: 1,
          total_cents: code.price_cents,
        }],
        services_total_cents: code.price_cents,
        grand_total_cents: code.price_cents,
      })
    },
    onSuccess: () => {
      toast.success('Receipt recorded')
      setReceiptOpen(false); setReceiptCode(null); refresh(); onClose()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!appointment) return null
  const a = appointment

  return (
    <Dialog open onOpenChange={open => { if (!open) { setReceiptOpen(false); setReceiptCode(null); onClose() } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{a.consult_type} · {a.parents?.client_name}</DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">{format(parseISO(a.starts_at), 'EEE d MMM yyyy, HH:mm')}</p>
        {a.notes && <p className="text-sm">{a.notes}</p>}

        <div className="text-sm">
          <p className="font-medium mb-1">Patients</p>
          {a.appointment_patients.length === 0 ? (
            <p className="text-muted-foreground">No patients linked</p>
          ) : (
            <ul className="space-y-1">
              {a.appointment_patients.map(p => (
                <li key={p.patient_id}>
                  <Link className="underline" href={`/patients/${p.patient_id}`}>{p.patients?.baby_name || 'Unnamed baby'}</Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {APPOINTMENT_STATUSES.map(s => (
            <Button key={s} size="sm" variant={a.status === s ? 'default' : 'outline'}
              disabled={setStatus.isPending} onClick={() => a.status !== s && setStatus.mutate(s)}>
              {STATUS_LABEL[s]}
            </Button>
          ))}
        </div>

        <div className="flex gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href={`/invoices/new?parent=${a.parent_id}&appointment=${a.id}`}>Create Invoice</Link>
          </Button>
          <Button size="sm" onClick={() => setReceiptOpen(true)}>Quick Cash / Clinic Receipt</Button>
        </div>

        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setComposing('confirmation')}>Send Confirmation</Button>
          <Button size="sm" variant="outline" onClick={() => setComposing('reminder')}>Send Reminder</Button>
        </div>

        <EmailComposerDialog
          open={composing !== null}
          parentId={a.parent_id}
          appointment={{ id: a.id, starts_at: a.starts_at }}
          preferredTemplateName={composing === 'reminder' ? 'Appointment reminder' : 'Appointment confirmation'}
          onClose={() => setComposing(null)}
        />

        {receiptOpen && (
          <div className="border-t pt-3 space-y-2">
            {!receiptCode ? (
              <>
                <p className="text-sm font-medium">Fee</p>
                <div className="flex flex-wrap gap-2">
                  {(codes?.codes ?? []).map(c => (
                    <Button key={c.id} size="sm" variant="outline" onClick={() => setReceiptCode(c)}>
                      {`${c.description} (${formatZAR(c.price_cents)})`}
                    </Button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-medium">{receiptCode.description} · {formatZAR(receiptCode.price_cents)} — paid by</p>
                <div className="flex gap-2">
                  {(['Cash', 'Cash at Clinic'] as const).map(m => (
                    <Button key={m} size="sm" disabled={quickReceipt.isPending} onClick={() => quickReceipt.mutate(m)}>{m}</Button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
