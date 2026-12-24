import path from 'node:path'
import { createElement } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { InvoiceDocument } from '@/components/invoices/InvoicePDF/InvoiceDocument'
import { getInvoiceWithLines } from '@/lib/db/invoices'
import type { Invoice, InvoicePDFData } from '@/types'

type InvoiceWithLines = NonNullable<Awaited<ReturnType<typeof getInvoiceWithLines>>['data']>

export function invoiceToPdfData(invoice: InvoiceWithLines): InvoicePDFData {
  const patientIds = new Set(
    [...invoice.service_lines, ...invoice.vaccine_lines].flatMap(l => (l.patient_id ? [l.patient_id] : [])),
  )
  return {
    invoiceNumber: invoice.invoice_number,
    invoiceDate: invoice.invoice_date,
    patientName: invoice.patient_name,
    patientDob: invoice.patient_dob,
    medicalAidName: invoice.medical_aid_name,
    medicalAidNumber: invoice.medical_aid_number,
    mainMemberName: invoice.main_member_name,
    mainMemberId: invoice.main_member_id,
    serviceLines: invoice.service_lines.map(l => ({
      service_date: l.service_date, description: l.description, icd10_code: l.icd10_code || '',
      procedure_code: l.procedure_code, unit_price_cents: l.unit_price_cents, quantity: l.quantity,
      patient_name: l.patient_name,
    })),
    vaccineLines: invoice.vaccine_lines.map(l => ({
      vaccine_date: l.vaccine_date, tariff_code: l.tariff_code, vaccine_name: l.vaccine_name,
      icd10_code: l.icd10_code || '', nappi_code: l.nappi_code || '', unit_price_cents: l.unit_price_cents,
      quantity: l.quantity, patient_name: l.patient_name,
    })),
    servicesTotalCents: invoice.services_total_cents,
    vaccinesTotalCents: invoice.vaccines_total_cents,
    grandTotalCents: invoice.grand_total_cents,
    isPaid: invoice.status === 'paid',
    paidAt: invoice.paid_at ?? null,
    paymentMethod: invoice.payment_method,
    patientCount: patientIds.size,
  }
}

/** Server-side Invoice / Paid receipt PDF. Null when the invoice does not exist. */
export async function renderInvoicePdf(invoiceId: string): Promise<{ buffer: Buffer; filename: string; invoice: Invoice } | null> {
  const { data: invoice } = await getInvoiceWithLines(invoiceId)
  if (!invoice) return null

  const data = invoiceToPdfData(invoice)
  const logoSrc = path.join(process.cwd(), 'public', 'logo-cropped.png')
  const buffer = await renderToBuffer(createElement(InvoiceDocument, { data, logoSrc }) as never)
  const filename = `invoice-${data.invoiceNumber}-${data.patientName.replace(/\s+/g, '-')}.pdf`
  return { buffer, filename, invoice }
}
