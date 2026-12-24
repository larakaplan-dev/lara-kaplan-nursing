'use client'

import { useQuery } from '@tanstack/react-query'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate } from '@/lib/utils'
import type { SentEmail } from '@/lib/db/sentEmails'

export function SentEmailHistory({ parentId, invoiceId }: { parentId?: string; invoiceId?: string }) {
  const url = invoiceId ? `/api/invoices/${invoiceId}/emails` : `/api/parents/${parentId}/emails`
  const { data, isLoading } = useQuery<{ emails: SentEmail[] }>({
    queryKey: ['sent-emails', invoiceId ?? parentId],
    queryFn: () => fetch(url).then(r => r.json()),
    staleTime: 0,
  })

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  const emails = data?.emails ?? []
  if (emails.length === 0) return <p className="text-sm text-muted-foreground">No emails sent yet.</p>

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Sent</TableHead>
          <TableHead>To</TableHead>
          <TableHead>Subject</TableHead>
          <TableHead>Attachment</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {emails.map(e => (
          <TableRow key={e.id}>
            <TableCell>{formatDate(e.sent_at)}</TableCell>
            <TableCell>{e.recipient_email}</TableCell>
            <TableCell>{e.subject}</TableCell>
            <TableCell>{e.attachment_filename}</TableCell>
            <TableCell className={e.status === 'failed' ? 'text-destructive' : ''}>{e.status === 'sent' ? 'Sent' : 'Failed'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
