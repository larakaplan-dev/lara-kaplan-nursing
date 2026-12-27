'use client'

import { use, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PaymentMethodDialog } from '@/components/invoices/PaymentMethodDialog'
import { ChevronLeft, Mail } from 'lucide-react'
import { EmailComposerDialog } from '@/components/email/EmailComposerDialog'
import { SentEmailHistory } from '@/components/email/SentEmailHistory'
import { formatZAR, formatDate } from '@/lib/utils'
import { toast } from 'sonner'
import type { Invoice, InvoicePDFData, PaymentMethod } from '@/types'
import { BANKING } from '@/lib/practiceConfig'

const PDFDownloadButton = dynamic(() => import('@/components/invoices/InvoiceForm/PDFDownloadButton'), { ssr: false })

const statusColors: Record<string, string> = {
  draft: 'bg-muted text-muted-foreground',
  sent: 'bg-blue-50 text-blue-700',
  paid: 'bg-emerald-50 text-emerald-700',
}

export default function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery<{ invoice: Invoice }>({
    queryKey: ['invoice', id],
    queryFn: () => fetch(`/api/invoices/${id}`).then(r => r.json()),
  })

  const invoice = data?.invoice
  const [choosingPaymentMethod, setChoosingPaymentMethod] = useState(false)
  const [composing, setComposing] = useState(false)

  const updateStatus = async (status: string, paymentMethod?: PaymentMethod) => {
    const res = await fetch(`/api/invoices/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(paymentMethod ? { status, payment_method: paymentMethod } : { status }),
    })
    if (!res.ok) {
      const json = await res.json().catch(() => null)
      toast.error(typeof json?.error === 'string' ? json.error : 'Failed to update status')
      return
    }
    toast.success(`Status updated to ${status}`)
    queryClient.invalidateQueries({ queryKey: ['invoice', id] })
    queryClient.invalidateQueries({ queryKey: ['invoices-all'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  // Paid is all-or-nothing and needs a Payment Method, so it is confirmed in a prompt
  const handleStatusChange = (status: string) => {
    if (status === 'paid') setChoosingPaymentMethod(true)
    else updateStatus(status)
  }

  const markPaid = async (method: PaymentMethod) => {
    setChoosingPaymentMethod(false)
    await updateStatus('paid', method)
  }

  const linePatientIds = new Set(
    [...(invoice?.service_lines ?? []), ...(invoice?.vaccine_lines ?? [])].flatMap(l => (l.patient_id ? [l.patient_id] : [])),
  )
  const patientCount = linePatientIds.size
  const showLinePatient = patientCount > 1

  const pdfData: InvoicePDFData | null = invoice ? {
    invoiceNumber: invoice.invoice_number,
    invoiceDate: invoice.invoice_date,
    patientName: invoice.patient_name,
    patientDob: invoice.patient_dob,
    medicalAidName: invoice.medical_aid_name,
    medicalAidNumber: invoice.medical_aid_number,
    mainMemberName: invoice.main_member_name,
    mainMemberId: invoice.main_member_id,
    serviceLines: (invoice.service_lines || []).map(l => ({
      service_date: l.service_date,
      description: l.description,
      icd10_code: l.icd10_code || '',
      procedure_code: l.procedure_code,
      unit_price_cents: l.unit_price_cents,
      quantity: l.quantity,
      patient_name: l.patient_name,
    })),
    vaccineLines: (invoice.vaccine_lines || []).map(l => ({
      vaccine_date: l.vaccine_date,
      tariff_code: l.tariff_code,
      vaccine_name: l.vaccine_name,
      icd10_code: l.icd10_code || '',
      nappi_code: l.nappi_code || '',
      unit_price_cents: l.unit_price_cents,
      quantity: l.quantity,
      patient_name: l.patient_name,
    })),
    servicesTotalCents: invoice.services_total_cents,
    vaccinesTotalCents: invoice.vaccines_total_cents,
    grandTotalCents: invoice.grand_total_cents,
    isPaid: invoice.status === 'paid',
    paidAt: invoice.paid_at ?? null,
    paymentMethod: invoice.payment_method,
    patientCount,
  } : null

  if (isLoading) return <div className="p-6 text-muted-foreground">Loading…</div>
  if (!invoice) return <div className="p-6 text-muted-foreground">Invoice not found.</div>

  return (
    <div>
      <TopBar
        title={invoice.invoice_number}
        subtitle={`${invoice.patient_name} · ${formatDate(invoice.invoice_date)}`}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/invoices"><ChevronLeft className="w-4 h-4 mr-1" />Back</Link>
            </Button>
            {invoice.status === 'draft' && (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/invoices/${id}/edit`}>Edit</Link>
              </Button>
            )}
            {pdfData && <PDFDownloadButton invoiceData={pdfData} />}
            {invoice.parent_id && (
              <Button variant="outline" size="sm" onClick={() => setComposing(true)}>
                <Mail className="w-4 h-4 mr-1" />Email parent
              </Button>
            )}
            <Select value={invoice.status} onValueChange={handleStatusChange}>
              <SelectTrigger className="w-28 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="sent">Sent</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
      />

      <div className="space-y-4">
        {/* Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Status</p>
            <Badge className={`mt-1 ${statusColors[invoice.status]}`}>{invoice.status}</Badge>
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Date</p>
            <p className="text-sm font-semibold mt-1">{formatDate(invoice.invoice_date)}</p>
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Medical Aid</p>
            <p className="text-sm font-semibold mt-1">{invoice.medical_aid_name || '—'}</p>
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Invoice Total</p>
            <p className="text-lg font-bold mt-0.5 text-teal-900">{formatZAR(invoice.grand_total_cents)}</p>
            {invoice.status === 'paid' && (
              <p className="text-xs font-medium text-emerald-700 mt-0.5">Paid in full</p>
            )}
          </CardContent></Card>
        </div>

        {/* Services */}
        {(invoice.service_lines?.length ?? 0) > 0 && (
          <Card className="overflow-hidden">
            <CardHeader className="py-3 px-5 bg-muted/30">
              <CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">Services</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border">
                  {['Date', ...(showLinePatient ? ['Patient'] : []), 'Description', 'ICD-10', 'Code', 'Amount'].map(h => (
                    <th key={h} className="px-5 py-2 text-left text-xs font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {invoice.service_lines?.map(l => (
                    <tr key={l.id}>
                      <td className="px-5 py-2.5">{formatDate(l.service_date)}</td>
                      {showLinePatient && <td className="px-5 py-2.5">{l.patient_name || '—'}</td>}
                      <td className="px-5 py-2.5">{l.description}</td>
                      <td className="px-5 py-2.5 text-muted-foreground">{l.icd10_code || '—'}</td>
                      <td className="px-5 py-2.5 text-muted-foreground">{l.procedure_code}</td>
                      <td className="px-5 py-2.5 font-medium">{formatZAR(l.total_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Vaccines */}
        {(invoice.vaccine_lines?.length ?? 0) > 0 && (
          <Card className="overflow-hidden">
            <CardHeader className="py-3 px-5 bg-muted/30">
              <CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">Vaccines</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border">
                  {['Date', ...(showLinePatient ? ['Patient'] : []), 'Code', 'Vaccine', 'ICD-10', 'NAPPI', 'Amount'].map(h => (
                    <th key={h} className="px-5 py-2 text-left text-xs font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {invoice.vaccine_lines?.map(l => (
                    <tr key={l.id}>
                      <td className="px-5 py-2.5">{formatDate(l.vaccine_date)}</td>
                      {showLinePatient && <td className="px-5 py-2.5">{l.patient_name || '—'}</td>}
                      <td className="px-5 py-2.5 text-muted-foreground">{l.tariff_code}</td>
                      <td className="px-5 py-2.5 font-medium">{l.vaccine_name}</td>
                      <td className="px-5 py-2.5 text-muted-foreground">{l.icd10_code || '—'}</td>
                      <td className="px-5 py-2.5 text-muted-foreground">{l.nappi_code || '—'}</td>
                      <td className="px-5 py-2.5 font-medium">{formatZAR(l.total_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Totals */}
        <div className="flex justify-end">
          <div className="text-sm space-y-1.5 w-56">
            {invoice.services_total_cents > 0 && (
              <div className="flex justify-between"><span className="text-muted-foreground">Services</span><span>{formatZAR(invoice.services_total_cents)}</span></div>
            )}
            {invoice.vaccines_total_cents > 0 && (
              <div className="flex justify-between"><span className="text-muted-foreground">Vaccines</span><span>{formatZAR(invoice.vaccines_total_cents)}</span></div>
            )}
            <div className="border-t border-border pt-1.5 flex justify-between font-bold">
              <span>Invoice Total</span><span className="text-teal-900">{formatZAR(invoice.grand_total_cents)}</span>
            </div>
            {invoice.status === 'paid' && (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Paid</span>
                  <span>{formatZAR(invoice.grand_total_cents)}</span>
                </div>
                {invoice.payment_method && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Payment Method</span>
                    <span>{invoice.payment_method}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold">
                  <span>Total Due</span><span>{formatZAR(0)}</span>
                </div>
              </>
            )}
            <p className="text-xs text-muted-foreground pt-1">
              {BANKING.bank} · {BANKING.accountName} · {BANKING.accountNumber} · Branch {BANKING.branchCode}
            </p>
          </div>
        </div>

        <div>
          <h2 className="text-xs uppercase tracking-wide text-muted-foreground mb-2">Sent emails</h2>
          <SentEmailHistory invoiceId={id} />
        </div>
      </div>

      {invoice.parent_id && (
        <EmailComposerDialog
          open={composing}
          parentId={invoice.parent_id}
          invoice={{ id, invoice_number: invoice.invoice_number, status: invoice.status, patient_name: invoice.patient_name, grand_total_cents: invoice.grand_total_cents }}
          onClose={() => setComposing(false)}
        />
      )}

      <PaymentMethodDialog
        invoiceNumber={invoice.invoice_number}
        open={choosingPaymentMethod}
        onSelect={markPaid}
        onCancel={() => setChoosingPaymentMethod(false)}
      />
    </div>
  )
}
