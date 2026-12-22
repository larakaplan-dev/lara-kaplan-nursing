import { createAdminClient } from '@/lib/supabase/admin'
import type { VaccineLot } from '@/types'

export function listVaccineLots() {
  return createAdminClient()
    .from('vaccine_lots')
    .select('*, vaccine_catalog(name)')
    .order('expiry_date', { ascending: true })
}

export function listStockMovements(lotId: string) {
  return createAdminClient()
    .from('stock_movements')
    .select('*')
    .eq('lot_id', lotId)
    .order('created_at', { ascending: false })
}

export function recordStockMovement(input: {
  lot_id: string
  movement_type: 'wastage' | 'expired_write_off' | 'adjustment'
  quantity_delta: number
  reason: string
}) {
  return createAdminClient()
    .rpc('record_stock_movement', {
      p_lot_id: input.lot_id,
      p_movement_type: input.movement_type,
      p_quantity_delta: input.quantity_delta,
      p_reason: input.reason,
    })
    .single<VaccineLot>()
}

export function receiveVaccineLot(input: {
  vaccine_id: string
  batch_number: string
  expiry_date: string
  quantity: number
  reason?: string | null
}) {
  return createAdminClient()
    .rpc('receive_vaccine_lot', {
      p_vaccine_id: input.vaccine_id,
      p_batch_number: input.batch_number,
      p_expiry_date: input.expiry_date,
      p_quantity: input.quantity,
      p_reason: input.reason ?? null,
    })
    .single<VaccineLot>()
}
