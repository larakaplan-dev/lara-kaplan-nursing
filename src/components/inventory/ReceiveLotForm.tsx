'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { VaccineCatalog, VaccineLot } from '@/types'

type Props = {
  onReceived: (lot: VaccineLot) => void
  onCancel: () => void
  /** Pre-selects the vaccine, e.g. when receiving stock from the vaccination dialog. */
  defaultVaccineId?: string
}

export function ReceiveLotForm({ onReceived, onCancel, defaultVaccineId }: Props) {
  const [vaccineId, setVaccineId] = useState(defaultVaccineId ?? '')
  const [batchNumber, setBatchNumber] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [doses, setDoses] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const { data } = useQuery<{ vaccines: VaccineCatalog[] }>({
    queryKey: ['vaccine-catalog'],
    queryFn: () => fetch('/api/vaccines').then(r => r.json()),
  })
  const vaccines = data?.vaccines ?? []

  const quantity = parseInt(doses, 10)
  const canSubmit = !!vaccineId && batchNumber.trim() !== '' && expiryDate !== '' && quantity > 0

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/vaccine-lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vaccine_id: vaccineId, batch_number: batchNumber.trim(), expiry_date: expiryDate, quantity }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(typeof json.error === 'string' ? json.error : 'Could not receive lot')
        return
      }
      onReceived(json.lot as VaccineLot)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardContent className="pt-4">
        <form aria-label="Receive vaccine lot" onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div className="space-y-1.5">
            <Label htmlFor="receive-vaccine" className="text-xs">Vaccine</Label>
            <Select value={vaccineId} onValueChange={setVaccineId}>
              <SelectTrigger id="receive-vaccine" className="w-full"><SelectValue placeholder="Select vaccine" /></SelectTrigger>
              <SelectContent>
                {vaccines.filter(v => v.active).map(v => (
                  <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="receive-batch" className="text-xs">Batch number</Label>
            <Input id="receive-batch" value={batchNumber} onChange={e => setBatchNumber(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="receive-expiry" className="text-xs">Expiry date</Label>
            <Input id="receive-expiry" type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="receive-doses" className="text-xs">Doses</Label>
            <Input id="receive-doses" type="number" min="1" step="1" value={doses} onChange={e => setDoses(e.target.value)} />
          </div>
          {error && <p role="alert" className="sm:col-span-4 text-xs text-destructive">{error}</p>}
          <div className="sm:col-span-4 flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!canSubmit || saving}>{saving ? 'Receiving…' : 'Receive'}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
