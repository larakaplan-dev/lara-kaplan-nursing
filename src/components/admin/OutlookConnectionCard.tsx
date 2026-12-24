'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

const CONNECT_URL = '/api/integrations/microsoft/connect'

interface Status { connected: boolean; email: string | null; needsReconnect: boolean }

export function OutlookConnectionCard() {
  const qc = useQueryClient()
  const { data } = useQuery<Status>({
    queryKey: ['outlook-status'],
    queryFn: () => fetch('/api/integrations/microsoft/status').then(r => r.json()),
    staleTime: 0,
  })

  const disconnect = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/integrations/microsoft', { method: 'DELETE' })
      if (!res.ok) throw new Error('Failed to disconnect')
    },
    onSuccess: () => { toast.success('Outlook disconnected'); qc.invalidateQueries({ queryKey: ['outlook-status'] }) },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Mail className="w-4 h-4 text-muted-foreground" />
          Outlook (email &amp; calendar)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {!data ? (
          <p className="text-xs text-muted-foreground">Checking connection…</p>
        ) : !data.connected ? (
          <>
            <p className="text-xs text-muted-foreground">Connect nurselarak@outlook.com to email invoices and sync appointments.</p>
            <Button asChild size="sm"><a href={CONNECT_URL}>Connect Outlook</a></Button>
          </>
        ) : (
          <>
            <p className="text-xs">Connected as <span className="font-medium">{data.email}</span></p>
            {data.needsReconnect && (
              <p className="text-xs text-destructive">Connection expired. Reconnect to resume sending email and calendar sync.</p>
            )}
            <div className="flex gap-2">
              {data.needsReconnect && <Button asChild size="sm"><a href={CONNECT_URL}>Reconnect Outlook</a></Button>}
              <Button size="sm" variant="outline" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>Disconnect</Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
