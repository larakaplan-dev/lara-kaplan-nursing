'use client'

import { PDFDownloadLink } from '@react-pdf/renderer'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InvoiceDocument } from '@/components/invoices/InvoicePDF/InvoiceDocument'
import { usePracticeConfig } from '@/components/layout/PracticeConfigProvider'
import type { InvoicePDFData } from '@/types'

export default function PDFDownloadButton({ invoiceData }: { invoiceData: InvoicePDFData }) {
  const config = usePracticeConfig()
  return (
    <PDFDownloadLink
      document={<InvoiceDocument data={invoiceData} config={config} />}
      fileName={`invoice-${invoiceData.invoiceNumber}-${invoiceData.patientName.replace(/\s+/g, '-')}.pdf`}
    >
      {({ loading }) => (
        <Button variant="outline" disabled={loading}>
          <Download className="w-4 h-4 mr-1" />
          {loading ? 'Generating…' : invoiceData.isPaid ? 'Download Receipt' : 'Preview PDF'}
        </Button>
      )}
    </PDFDownloadLink>
  )
}
