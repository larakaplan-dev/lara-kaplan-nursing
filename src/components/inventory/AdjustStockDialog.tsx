'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { VaccineLotWithStatus } from '@/types'

type ManualMovement = 'wastage' | 'expired_write_off' | 'adjustment'

const MOVEMENT_LABELS: Record<ManualMovement, string> = {
  wastage: 'Wastage / damaged',
  expired_write_off: 'Expired write-off',
  adjustment: 'Count adjustment',
}

type Props = {
  lot: VaccineLotWithStatus | null
  onClose: () => void
  onRecorded: () => void
}

export function AdjustStockDialog({ lot, onClose, onRecorded }: Props) {
  const [movementType, setMovementType] = useState<ManualMovement | ''>('')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const reset = () => { setMovementType(''); setAmount(''); setReason(''); setError(null) }
  const close = () => { reset(); onClose() }

  const n = parseInt(amount, 10)
  const isAdjustment = movementType === 'adjustment'
  const amountValid = Number.isInteger(n) && (isAdjustment ? n !== 0 : n > 0)
  const canSubmit = !!movementType && amountValid && reason.trim() !== ''

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!lot || !canSubmit) return
    setSaving(true)
    setError(null)
    try {
      const body = isAdjustment
        ? { movement_type: 'adjustment', quantity_delta: n, reason: reason.trim() }
        : { movement_type: movementType, doses: n, reason: reason.trim() }
      const res = await fetch(`/api/vaccine-lots/${lot.id}/movements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        setError(typeof json.error === 'string' ? json.error : 'Could not record stock movement')
        return
      }
      reset()
      onRecorded()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!lot} onOpenChange={open => { if (!open) close() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust stock{lot ? ` · ${lot.vaccine_name ?? ''} ${lot.batch_number}` : ''}</DialogTitle>
        </DialogHeader>
        {lot && (
          <form onSubmit={onSubmit} className="space-y-3 mt-2">
            <p className="text-xs text-muted-foreground">{lot.remaining_quantity} doses remaining</p>
            <div className="space-y-1.5">
              <Label htmlFor="movement-type" className="text-xs">Movement</Label>
              <Select value={movementType} onValueChange={v => setMovementType(v as ManualMovement)}>
                <SelectTrigger id="movement-type" className="w-full"><SelectValue placeholder="Select movement" /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(MOVEMENT_LABELS) as ManualMovement[]).map(t => (
                    <SelectItem key={t} value={t}>{MOVEMENT_LABELS[t]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {movementType && (
              <div className="space-y-1.5">
                <Label htmlFor="movement-amount" className="text-xs">
                  {isAdjustment ? 'Change in doses (+ or −)' : 'Doses removed'}
                </Label>
                <Input
                  id="movement-amount"
                  type="number"
                  step="1"
                  min={isAdjustment ? undefined : 1}
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="movement-reason" className="text-xs">Reason</Label>
              <Textarea id="movement-reason" rows={2} value={reason} onChange={e => setReason(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={!canSubmit || saving}>
              {saving ? 'Recording…' : 'Record movement'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
