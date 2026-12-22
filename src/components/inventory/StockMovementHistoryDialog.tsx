'use client'

import { useQuery } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import type { StockMovement, StockMovementType, VaccineLotWithStatus } from '@/types'

const TYPE_LABELS: Record<StockMovementType, string> = {
  receive: 'Received',
  administer: 'Administered',
  reverse: 'Vaccination reversed',
  wastage: 'Wastage',
  expired_write_off: 'Expired write-off',
  adjustment: 'Count adjustment',
}

const dateTime = new Intl.DateTimeFormat('en-ZA', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Johannesburg',
})

type Props = { lot: VaccineLotWithStatus | null; onClose: () => void }

export function StockMovementHistoryDialog({ lot, onClose }: Props) {
  const { data, isLoading } = useQuery<{ movements: StockMovement[] }>({
    queryKey: ['stock-movements', lot?.id],
    queryFn: () => fetch(`/api/vaccine-lots/${lot!.id}/movements`).then(r => r.json()),
    enabled: !!lot,
    staleTime: 0,
  })
  const movements = data?.movements ?? []

  return (
    <Dialog open={!!lot} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Stock history{lot ? ` · ${lot.vaccine_name ?? ''} ${lot.batch_number}` : ''}</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <div className="h-24 rounded-lg bg-muted animate-pulse" />
        ) : movements.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">No stock movements recorded.</p>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  {['When', 'Movement', 'Doses', 'Reason'].map(h => (
                    <th key={h} className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {movements.map(m => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">{dateTime.format(new Date(m.created_at))}</td>
                    <td className="px-3 py-2 text-xs">{TYPE_LABELS[m.movement_type]}</td>
                    <td className={cn('px-3 py-2 text-xs font-mono', m.quantity_delta < 0 ? 'text-destructive' : 'text-emerald-700')}>
                      {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{m.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
