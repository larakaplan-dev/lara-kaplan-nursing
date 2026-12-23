import { createAdminClient } from '@/lib/supabase/admin'
import type { VaccinationRecord } from '@/types'

type CreateVaccinationInput = {
  vaccine_name: string
  administered_date: string
} & Partial<Omit<VaccinationRecord, 'id' | 'patient_id' | 'created_at' | 'vaccine_name' | 'administered_date'>>

type UpdateVaccinationInput = Partial<Omit<VaccinationRecord, 'id' | 'patient_id' | 'created_at'>>

export function listVaccinationRecords(patientId: string) {
  return createAdminClient()
    .from('vaccination_records')
    .select('*')
    .eq('patient_id', patientId)
    .order('administered_date', { ascending: true })
}

/** Maps each given Vaccination to the invoice it is billed on, if any. */
export async function getBillingInvoiceIds(vaccinationIds: string[]): Promise<Map<string, string>> {
  const billed = new Map<string, string>()
  if (vaccinationIds.length === 0) return billed
  const { data } = await createAdminClient()
    .from('invoice_vaccine_lines')
    .select('vaccination_record_id, invoice_id')
    .in('vaccination_record_id', vaccinationIds)
  for (const line of (data ?? []) as { vaccination_record_id: string; invoice_id: string }[]) {
    billed.set(line.vaccination_record_id, line.invoice_id)
  }
  return billed
}

export function createVaccinationRecord(patientId: string, input: CreateVaccinationInput) {
  return createAdminClient()
    .from('vaccination_records')
    .insert([{ ...input, patient_id: patientId }])
    .select()
    .single()
}

/** Practice Vaccination: inserts the record and draws one dose from the lot atomically. */
export function recordPracticeVaccination(patientId: string, lotId: string, record: object) {
  return createAdminClient()
    .rpc('record_practice_vaccination', { p_patient_id: patientId, p_lot_id: lotId, p_record: record })
    .single<VaccinationRecord>()
}

/** Edits fields and moves the Vaccination to `lotId` (null releases its lot) in one transaction. */
export function updateVaccinationWithLot(patientId: string, recordId: string, fields: object, lotId: string | null) {
  return createAdminClient()
    .rpc('update_vaccination', { p_patient_id: patientId, p_record_id: recordId, p_fields: fields, p_lot_id: lotId })
    .single<VaccinationRecord>()
}

export function updateVaccinationRecord(patientId: string, recordId: string, input: UpdateVaccinationInput) {
  return createAdminClient()
    .from('vaccination_records')
    .update(input)
    .eq('id', recordId)
    .eq('patient_id', patientId)
    .select()
    .single()
}

/** Blocks billed Vaccinations (LK005); otherwise returns any lot dose and deletes, atomically. */
export function deleteVaccinationRecord(recordId: string) {
  return createAdminClient().rpc('delete_vaccination', { p_record_id: recordId })
}
