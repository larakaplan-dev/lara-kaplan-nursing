import type { AppointmentStatus, ConsultType } from '@/lib/db/appointments'

export interface AppointmentListItem {
  id: string
  parent_id: string
  starts_at: string
  consult_type: ConsultType
  status: AppointmentStatus
  notes: string | null
  parents: { client_name: string } | null
  appointment_patients: { patient_id: string; patients: { id: string; baby_name: string | null } | null }[]
}
