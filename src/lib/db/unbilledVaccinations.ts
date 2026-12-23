import { createAdminClient } from '@/lib/supabase/admin'
import { selectUnbilled } from '@/lib/unbilledVaccinations'
import type { VaccinationRecord } from '@/types'

type DbError = { message: string; code?: string }
export type UnbilledVaccination = VaccinationRecord & { patient_name: string | null }

/** Unbilled practice Vaccinations across every Patient under a Parent. */
export async function listUnbilledVaccinationsForParent(parentId: string): Promise<{
  data: UnbilledVaccination[] | null
  error: DbError | null
}> {
  const db = createAdminClient()

  const parentRes = await db.from('parents').select('id').eq('id', parentId).single()
  if (parentRes.error) return { data: null, error: parentRes.error }

  const patientsRes = await db
    .from('patients')
    .select('id, baby_name')
    .eq('parent_id', parentId)
    .is('deleted_at', null)
  if (patientsRes.error) return { data: null, error: patientsRes.error }

  const patients = (patientsRes.data ?? []) as { id: string; baby_name: string | null }[]
  if (patients.length === 0) return { data: [], error: null }

  const vaccinationsRes = await db
    .from('vaccination_records')
    .select('*')
    .in('patient_id', patients.map(p => p.id))
    .eq('administered_by_third_party', false)
    .order('administered_date', { ascending: true })
  if (vaccinationsRes.error) return { data: null, error: vaccinationsRes.error }

  const vaccinations = (vaccinationsRes.data ?? []) as VaccinationRecord[]
  if (vaccinations.length === 0) return { data: [], error: null }

  const linesRes = await db
    .from('invoice_vaccine_lines')
    .select('vaccination_record_id')
    .in('vaccination_record_id', vaccinations.map(v => v.id))
  if (linesRes.error) return { data: null, error: linesRes.error }

  const billedIds = ((linesRes.data ?? []) as { vaccination_record_id: string | null }[])
    .flatMap(l => (l.vaccination_record_id ? [l.vaccination_record_id] : []))

  const names = new Map(patients.map(p => [p.id, p.baby_name]))
  return {
    data: selectUnbilled(vaccinations, billedIds).map(v => ({ ...v, patient_name: names.get(v.patient_id) ?? null })),
    error: null,
  }
}
