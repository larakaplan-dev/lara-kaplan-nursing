'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  addDays, addMonths, addWeeks, eachDayOfInterval, endOfMonth, format, parseISO, startOfMonth, startOfWeek,
} from 'date-fns'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { AppointmentDrawer } from '@/components/appointments/AppointmentDrawer'
import { LinkExternalEventDialog, type ExternalEvent } from '@/components/appointments/LinkExternalEventDialog'
import type { AppointmentListItem } from '@/components/appointments/types'

type View = 'Day' | 'Week' | 'Month'
const VIEWS: View[] = ['Day', 'Week', 'Month']
const ymd = (d: Date) => format(d, 'yyyy-MM-dd')

/** Inclusive days shown, plus the exclusive upper bound used by the API. */
function visibleRange(view: View, anchor: Date) {
  if (view === 'Day') return { days: [anchor], to: addDays(anchor, 1) }
  if (view === 'Week') {
    const from = startOfWeek(anchor, { weekStartsOn: 1 })
    return { days: eachDayOfInterval({ start: from, end: addDays(from, 6) }), to: addDays(from, 7) }
  }
  const from = startOfMonth(anchor)
  return { days: eachDayOfInterval({ start: from, end: endOfMonth(anchor) }), to: addMonths(from, 1) }
}

export default function AppointmentsPage() {
  const [view, setView] = useState<View>('Month')
  const [anchor, setAnchor] = useState(() => new Date())
  const preselected = useSearchParams().get('appointment')
  const [selectedId, setSelectedId] = useState<string | null>(preselected)
  const [linking, setLinking] = useState<ExternalEvent | null>(null)

  const { days, to } = visibleRange(view, anchor)
  const from = days[0]

  const { data, isLoading } = useQuery<{ appointments: AppointmentListItem[] }>({
    queryKey: ['appointments', view, ymd(from)],
    queryFn: () => fetch(`/api/appointments?from=${ymd(from)}&to=${ymd(to)}`).then(r => r.json()),
    staleTime: 0,
  })
  // Outlook sync is best-effort: a failure shows a notice but never blocks the calendar.
  const sync = useQuery<{ sync?: { synced: boolean; reason?: string }; unlinked?: ExternalEvent[] }>({
    queryKey: ['appointments-sync', view, ymd(from)],
    queryFn: () => fetch('/api/appointments/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: ymd(from), to: ymd(to) }),
    }).then(r => r.json()),
    staleTime: 0,
  })
  const unlinked = sync.data?.unlinked ?? []
  const syncFailed = sync.data?.sync && !sync.data.sync.synced
  const appointments = data?.appointments ?? []
  const selected = appointments.find(a => a.id === selectedId) ?? null

  const step = (dir: 1 | -1) =>
    setAnchor(a => (view === 'Day' ? addDays(a, dir) : view === 'Week' ? addWeeks(a, dir) : addMonths(a, dir)))

  return (
    <div>
      <TopBar
        title="Appointments"
        subtitle={view === 'Month' ? format(anchor, 'MMMM yyyy') : `${format(days[0], 'd MMM')} – ${format(days[days.length - 1], 'd MMM yyyy')}`}
        actions={
          <div className="flex items-center gap-2">
            {VIEWS.map(v => (
              <Button key={v} size="sm" variant={v === view ? 'default' : 'outline'} onClick={() => setView(v)}>{v}</Button>
            ))}
            <Button variant="outline" size="icon" aria-label="Previous" onClick={() => step(-1)}><ChevronLeft className="w-4 h-4" /></Button>
            <Button variant="outline" size="icon" aria-label="Next" onClick={() => step(1)}><ChevronRight className="w-4 h-4" /></Button>
            <Button size="sm" variant="outline" onClick={() => sync.refetch()} disabled={sync.isFetching}>
              <RefreshCw className={`w-4 h-4 mr-1 ${sync.isFetching ? 'animate-spin' : ''}`} />Sync Outlook
            </Button>
            <Button asChild size="sm" variant="outline"><Link href="/appointments/summary">Monthly summary</Link></Button>
          </div>
        }
      />

      {syncFailed && (
        <p role="status" className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mb-3">
          Outlook is not syncing. Reconnect Outlook in Admin Settings; your appointments are unaffected.
        </p>
      )}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className={view === 'Day' ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-1 md:grid-cols-7 gap-2'}>
          {days.map(day => {
            const items = appointments.filter(a => ymd(parseISO(a.starts_at)) === ymd(day))
            return (
              <div key={ymd(day)} className="border rounded-md p-2 min-h-20">
                <p className="text-xs text-muted-foreground mb-1">{format(day, 'EEE d')}</p>
                <div className="space-y-1">
                  {items.map(a => (
                    <button key={a.id} type="button" onClick={() => setSelectedId(a.id)}
                      className={`w-full text-left text-xs rounded px-1.5 py-1 bg-muted ${a.status === 'cancelled' ? 'line-through opacity-60' : ''}`}>
                      {format(parseISO(a.starts_at), 'HH:mm')} {a.consult_type} · {a.parents?.client_name}
                    </button>
                  ))}
                  {unlinked.filter(e => ymd(parseISO(e.starts_at)) === ymd(day)).map(e => (
                    <button key={e.id} type="button" onClick={() => setLinking(e)}
                      className="w-full text-left text-xs rounded px-1.5 py-1 border border-dashed text-muted-foreground">
                      {format(parseISO(e.starts_at), 'HH:mm')} {e.subject || 'Outlook event'} · not linked
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <LinkExternalEventDialog event={linking} onClose={() => setLinking(null)} />
      <AppointmentDrawer appointment={selected} onClose={() => setSelectedId(null)} />
    </div>
  )
}
