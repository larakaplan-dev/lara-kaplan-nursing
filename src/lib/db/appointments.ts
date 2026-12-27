import { createAdminClient } from '@/lib/supabase/admin'

export const CONSULT_TYPES = ['Ante natal class', 'Bris', 'Consult Vaccine', 'Clinic'] as const
export type ConsultType = (typeof CONSULT_TYPES)[number]

export const APPOINTMENT_STATUSES = ['scheduled', 'completed', 'cancelled', 'no-show'] as const
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number]

export interface CreateAppointmentInput {
  parent_id: string
  starts_at: string
  consult_type: ConsultType
  notes?: string | null
  patient_ids: string[]
  /** Set when promoting an existing Outlook event, so it is linked rather than duplicated. */
  external_event_id?: string
}

export async function createAppointment(input: CreateAppointmentInput) {
  const supabase = createAdminClient()
  const { patient_ids, ...row } = input
  const { data, error } = await supabase.from('appointments').insert(row).select().single()
  if (error || !data) return { data: null, error }

  if (patient_ids.length > 0) {
    const { error: linkError } = await supabase
      .from('appointment_patients')
      .insert(patient_ids.map(patient_id => ({ appointment_id: data.id, patient_id })))
    if (linkError) return { data: null, error: linkError }
  }
  return { data, error: null }
}

export function listAppointments(range: { from: string; to: string }) {
  return createAdminClient()
    .from('appointments')
    .select('*, parents(client_name), appointment_patients(patient_id, patients(id, baby_name))')
    .gte('starts_at', range.from)
    .lt('starts_at', range.to)
    .order('starts_at', { ascending: true })
}

export interface UpdateAppointmentInput {
  starts_at?: string
  consult_type?: ConsultType
  status?: AppointmentStatus
  notes?: string | null
}

export async function updateAppointment(id: string, fields: UpdateAppointmentInput, patientIds?: string[]) {
  const supabase = createAdminClient()
  const { data, error } = await supabase.from('appointments').update(fields).eq('id', id).select().single()
  if (error || !data) return { data: null, error }

  if (patientIds) {
    const { error: delError } = await supabase.from('appointment_patients').delete().eq('appointment_id', id)
    if (delError) return { data: null, error: delError }
    if (patientIds.length > 0) {
      const { error: linkError } = await supabase
        .from('appointment_patients')
        .insert(patientIds.map(patient_id => ({ appointment_id: id, patient_id })))
      if (linkError) return { data: null, error: linkError }
    }
  }
  return { data, error: null }
}

export function getAppointment(id: string) {
  return createAdminClient()
    .from('appointments')
    .select('*, parents(client_name), appointment_patients(patient_id)')
    .eq('id', id)
    .single()
}

export function listAppointmentsForSummary(range: { from: string; to: string }) {
  return createAdminClient()
    .from('appointments')
    .select(
      'id, starts_at, consult_type, notes, parents(client_name), appointment_patients(patients(baby_name)), invoices(id, invoice_number, grand_total_cents, status, payment_method)',
    )
    .gte('starts_at', range.from)
    .lt('starts_at', range.to)
    .neq('status', 'cancelled')
    .order('starts_at', { ascending: true })
}
