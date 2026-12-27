'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CONSULT_TYPES, type ConsultType } from '@/lib/db/appointments'

export interface ExternalEvent { id: string; subject: string | null; starts_at: string; ends_at: string | null }

/** Promotes an unlinked Outlook event to a full Appointment for an existing or new Parent. */
export function LinkExternalEventDialog({ event, onClose }: { event: ExternalEvent | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [parent, setParent] = useState<{ id: string; client_name: string } | null>(null)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [consultType, setConsultType] = useState<ConsultType | null>(null)

  const { data } = useQuery<{ parents: { id: string; client_name: string }[] }>({
    queryKey: ['parents-search', search],
    queryFn: () => fetch(`/api/parents?search=${encodeURIComponent(search)}&limit=8`).then(r => r.json()),
    enabled: !!event && !creating && search.length >= 2,
  })

  const ready = !!consultType && (creating ? newName.trim().length > 0 : !!parent)

  const link = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/appointments/external/${encodeURIComponent(event!.id)}/link`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(creating
          ? { new_parent: { client_name: newName.trim() }, consult_type: consultType }
          : { parent_id: parent!.id, consult_type: consultType }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(typeof json?.error === 'string' ? json.error : 'Could not link event')
    },
    onSuccess: () => {
      toast.success('Event linked to appointment')
      qc.invalidateQueries({ queryKey: ['appointments'] })
      qc.invalidateQueries({ queryKey: ['appointments-sync'] })
      onClose()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Dialog open={!!event} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link Outlook event</DialogTitle>
        </DialogHeader>
        {event && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {event.subject || 'Outlook event'} · {format(parseISO(event.starts_at), 'EEE d MMM, HH:mm')}
            </p>

            {creating ? (
              <div className="space-y-2">
                <Label htmlFor="new-parent-name">New parent name</Label>
                <Input id="new-parent-name" value={newName} onChange={e => setNewName(e.target.value)} />
                <Button type="button" variant="link" size="sm" onClick={() => setCreating(false)}>Choose existing parent</Button>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="parent-search">Search parents</Label>
                <Input id="parent-search" value={search} onChange={e => { setSearch(e.target.value); setParent(null) }} />
                <div className="flex flex-wrap gap-2">
                  {(data?.parents ?? []).map(p => (
                    <Button key={p.id} type="button" size="sm" variant={parent?.id === p.id ? 'default' : 'outline'} onClick={() => setParent(p)}>
                      {p.client_name}
                    </Button>
                  ))}
                </div>
                <Button type="button" variant="link" size="sm" onClick={() => setCreating(true)}>Create new parent</Button>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {CONSULT_TYPES.map(t => (
                <Button key={t} type="button" size="sm" variant={consultType === t ? 'default' : 'outline'} onClick={() => setConsultType(t)}>{t}</Button>
              ))}
            </div>

            <Button type="button" disabled={!ready || link.isPending} onClick={() => link.mutate()}>Link</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
