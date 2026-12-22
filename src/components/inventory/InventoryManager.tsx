'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { History, Plus, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ReceiveLotForm } from './ReceiveLotForm'
import { AdjustStockDialog } from './AdjustStockDialog'
import { StockMovementHistoryDialog } from './StockMovementHistoryDialog'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { VaccineLotWithStatus } from '@/types'

function LotAlerts({ lot }: { lot: VaccineLotWithStatus }) {
  const { state, lowStock, expiringSoon } = lot.status
  if (state === 'depleted') return null
  return (
    <div className="flex flex-wrap gap-1">
      {state === 'expired' && (
        <Badge variant="destructive" className="text-xs">Expired</Badge>
      )}
      {state !== 'expired' && expiringSoon && (
        <Badge variant="outline" className="text-xs text-amber-700 border-amber-300 bg-amber-50">Expiring soon</Badge>
      )}
      {lowStock && (
        <Badge variant="outline" className="text-xs text-orange-700 border-orange-300 bg-orange-50">Low stock</Badge>
      )}
    </div>
  )
}

function LotTable({ lots, onAdjust, onHistory }: {
  lots: VaccineLotWithStatus[]
  onAdjust?: (lot: VaccineLotWithStatus) => void
  onHistory: (lot: VaccineLotWithStatus) => void
}) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted/40 border-b border-border">
              {['Vaccine', 'Batch', 'Expiry', 'Remaining', 'Alerts', ''].map(h => (
                <th key={h} className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {lots.map(lot => (
              <tr key={lot.id} className={cn('hover:bg-muted/20', lot.status.state === 'depleted' && 'opacity-60')}>
                <td className="px-4 py-2.5 font-medium">{lot.vaccine_name ?? '—'}</td>
                <td className="px-4 py-2.5 text-xs font-mono">{lot.batch_number}</td>
                <td className="px-4 py-2.5 text-xs">{lot.expiry_date}</td>
                <td className="px-4 py-2.5 text-xs">{lot.remaining_quantity} / {lot.initial_quantity}</td>
                <td className="px-4 py-2.5"><LotAlerts lot={lot} /></td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <Button variant="ghost" size="sm" onClick={() => onHistory(lot)} aria-label={`Stock history for ${lot.batch_number}`}>
                    <History className="w-3.5 h-3.5" />
                  </Button>
                  {onAdjust && lot.status.state !== 'depleted' && (
                    <Button variant="ghost" size="sm" onClick={() => onAdjust(lot)} aria-label={`Adjust stock for ${lot.batch_number}`}>
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

export function InventoryManager() {
  const queryClient = useQueryClient()
  const [receiving, setReceiving] = useState(false)
  const [adjusting, setAdjusting] = useState<VaccineLotWithStatus | null>(null)
  const [viewingHistory, setViewingHistory] = useState<VaccineLotWithStatus | null>(null)
  const refreshLots = () => queryClient.invalidateQueries({ queryKey: ['vaccine-lots'] })

  const { data, isLoading } = useQuery<{ lots: VaccineLotWithStatus[] }>({
    queryKey: ['vaccine-lots'],
    queryFn: () => fetch('/api/vaccine-lots').then(r => r.json()),
    staleTime: 0,
  })

  const lots = data?.lots ?? []
  const active = lots.filter(l => l.status.state !== 'depleted')
  const depleted = lots.filter(l => l.status.state === 'depleted')

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[...Array(4)].map((_, i) => <div key={i} className="h-12 rounded-lg bg-muted animate-pulse" />)}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {receiving ? (
        <ReceiveLotForm
          onReceived={() => { setReceiving(false); toast.success('Vaccine lot received'); refreshLots() }}
          onCancel={() => setReceiving(false)}
        />
      ) : (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setReceiving(true)}>
            <Plus className="w-4 h-4 mr-1" />Receive lot
          </Button>
        </div>
      )}

      <section aria-labelledby="active-lots-heading" className="space-y-2">
        <h2 id="active-lots-heading" className="text-sm font-semibold">Active lots</h2>
        {active.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No vaccine stock on hand.</CardContent></Card>
        ) : (
          <LotTable lots={active} onAdjust={setAdjusting} onHistory={setViewingHistory} />
        )}
      </section>

      <AdjustStockDialog
        lot={adjusting}
        onClose={() => setAdjusting(null)}
        onRecorded={() => { setAdjusting(null); toast.success('Stock movement recorded'); refreshLots() }}
      />

      {depleted.length > 0 && (
        <section aria-labelledby="depleted-lots-heading" className="space-y-2">
          <h2 id="depleted-lots-heading" className="text-sm font-semibold text-muted-foreground">Depleted lots</h2>
          <LotTable lots={depleted} onHistory={setViewingHistory} />
        </section>
      )}

      <StockMovementHistoryDialog lot={viewingHistory} onClose={() => setViewingHistory(null)} />
    </div>
  )
}
