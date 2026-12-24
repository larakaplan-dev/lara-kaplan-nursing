'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { addMonths, format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatZAR } from '@/lib/utils'
import { summaryToCsv } from '@/lib/appointmentSummaryCsv'
import { CONSULT_TYPES } from '@/lib/db/appointments'
import type { SummaryRow, SummarySnapshot } from '@/lib/appointmentSummary'

function StatCard({ id, label, value }: { id: string; label: string; value: string | number }) {
  return (
    <Card data-testid={`card-${id}`}>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-lg font-semibold">{value}</p>
      </CardContent>
    </Card>
  )
}

export default function MonthlySummaryPage() {
  const [monthStart, setMonthStart] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const month = format(monthStart, 'yyyy-MM')

  const { data, isLoading } = useQuery<{ snapshot: SummarySnapshot; rows: SummaryRow[] }>({
    queryKey: ['appointment-summary', month],
    queryFn: () => fetch(`/api/appointments/summary?month=${month}`).then(r => r.json()),
    staleTime: 0,
  })

  const exportCsv = () => {
    if (!data) return
    const blob = new Blob([summaryToCsv(data.rows)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `appointments-${month}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const s = data?.snapshot

  return (
    <div>
      <TopBar
        title="Monthly Appointments Summary"
        subtitle={format(monthStart, 'MMMM yyyy')}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setMonthStart(m => addMonths(m, -1))}>
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setMonthStart(m => addMonths(m, 1))}>
              <ChevronRight className="w-4 h-4" />
            </Button>
            <Button size="sm" onClick={exportCsv} disabled={!data}>
              <Download className="w-4 h-4 mr-1" />Export CSV
            </Button>
          </div>
        }
      />

      {isLoading || !s || !data ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
            <StatCard id="total-appointments" label="Appointments" value={s.total} />
            {CONSULT_TYPES.map(t => (
              <StatCard key={t} id={`consult-${t}`} label={t} value={s.by_consult_type[t]} />
            ))}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
            <StatCard id="total-billed" label="Total Billed" value={formatZAR(s.billed_cents)} />
            <StatCard id="paid-eft-card" label="Paid EFT / Card" value={formatZAR(s.paid_eft_card_cents)} />
            <StatCard id="paid-cash" label="Paid Cash" value={formatZAR(s.paid_cash_cents)} />
            <StatCard id="paid-cash-at-clinic" label="Paid Cash at Clinic" value={formatZAR(s.paid_cash_at_clinic_cents)} />
            <StatCard id="unpaid" label="Unpaid" value={formatZAR(s.unpaid_cents)} />
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Parent</TableHead>
                <TableHead>Patients</TableHead>
                <TableHead>Consult Type</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead className="text-right">Fee</TableHead>
                <TableHead>Payment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map(r => (
                <TableRow key={r.appointment_id}>
                  <TableCell>
                    <Link className="underline" href={`/appointments?appointment=${r.appointment_id}`}>
                      {format(parseISO(r.date), 'd MMM')}
                    </Link>
                  </TableCell>
                  <TableCell>{r.parent_name}</TableCell>
                  <TableCell>{r.patient_names.join(', ')}</TableCell>
                  <TableCell>{r.consult_type}</TableCell>
                  <TableCell>{r.notes}</TableCell>
                  <TableCell>
                    {r.invoice_id && <Link className="underline" href={`/invoices/${r.invoice_id}`}>{r.invoice_number}</Link>}
                  </TableCell>
                  <TableCell className="text-right">{formatZAR(r.fee_cents)}</TableCell>
                  <TableCell>{r.payment_status}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </div>
  )
}
