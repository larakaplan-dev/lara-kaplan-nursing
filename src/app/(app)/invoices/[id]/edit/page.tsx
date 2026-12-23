'use client'

import { use } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { InvoiceBuilder } from '@/components/invoices/InvoiceForm'
import { ChevronLeft } from 'lucide-react'
import type { Invoice } from '@/types'

export default function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)

  const { data, isLoading } = useQuery<{ invoice: Invoice }>({
    queryKey: ['invoice', id],
    queryFn: () => fetch(`/api/invoices/${id}`).then(r => r.json()),
    staleTime: 0,
  })

  const invoice = data?.invoice

  if (isLoading) return <div className="p-6 text-muted-foreground">Loading…</div>
  if (!invoice) return <div className="p-6 text-muted-foreground">Invoice not found.</div>

  return (
    <div>
      <TopBar
        title={`Edit ${invoice.invoice_number}`}
        actions={
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/invoices/${id}`}><ChevronLeft className="w-4 h-4 mr-1" />Back</Link>
          </Button>
        }
      />
      {invoice.status === 'draft' ? (
        <InvoiceBuilder invoice={invoice} />
      ) : (
        <p className="text-sm text-muted-foreground">
          Only draft invoices can be edited. {invoice.invoice_number} is {invoice.status}.
        </p>
      )}
    </div>
  )
}
