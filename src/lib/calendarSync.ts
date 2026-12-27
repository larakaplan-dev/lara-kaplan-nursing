import {
  createEvent, deleteEvent, deltaEvents, updateEvent, GraphNotConnected, GraphReconnectRequired, type CalendarEventInput,
} from '@/lib/graph/client'
import { createAdminClient } from '@/lib/supabase/admin'
import type { ConsultType } from '@/lib/db/appointments'

// Appointments have no end time; Outlook needs one, so every visit is shown as a fixed slot.
export const APPOINTMENT_SLOT_MINUTES = 60

export interface SyncableAppointment {
  starts_at: string
  consult_type: ConsultType
  parentName: string
  // Deliberately accepted and ignored: notes must never reach Outlook (POPIA).
  notes?: string | null
}

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('')

/** Outlook shows only initials, consult type and time: no clinical notes, DOBs, medical aid or vaccine names. */
export function toOutlookEvent(a: SyncableAppointment): CalendarEventInput {
  const start = new Date(a.starts_at)
  const end = new Date(start.getTime() + APPOINTMENT_SLOT_MINUTES * 60_000)
  return {
    subject: `Visit: ${initials(a.parentName)} · ${a.consult_type}`,
    start: start.toISOString(),
    end: end.toISOString(),
  }
}

export type PushResult =
  | { synced: true }
  | { synced: false; reason: 'not_found' | 'not_connected' | 'reconnect_required' | 'error' }

/** Pushes one appointment to Outlook. Never throws: local appointment workflows must not depend on Outlook. */
export async function pushAppointment(id: string): Promise<PushResult> {
  const supabase = createAdminClient()
  const { data: a } = await supabase
    .from('appointments').select('*, parents(client_name)').eq('id', id).single()
  if (!a) return { synced: false, reason: 'not_found' }

  try {
    if (a.status === 'cancelled') {
      if (a.external_event_id) {
        await deleteEvent(a.external_event_id)
        await supabase.from('appointments').update({ external_event_id: null, external_etag: null }).eq('id', id)
      }
      return { synced: true }
    }

    const payload = toOutlookEvent({ ...a, parentName: a.parents?.client_name ?? '' })
    if (a.external_event_id) {
      const event = await updateEvent(a.external_event_id, payload)
      await supabase.from('appointments').update({ external_etag: event['@odata.etag'] ?? null }).eq('id', id)
    } else {
      const event = await createEvent(payload)
      await supabase.from('appointments')
        .update({ external_event_id: event.id, external_etag: event['@odata.etag'] ?? null }).eq('id', id)
    }
    return { synced: true }
  } catch (e) {
    if (e instanceof GraphNotConnected) return { synced: false, reason: 'not_connected' }
    if (e instanceof GraphReconnectRequired) return { synced: false, reason: 'reconnect_required' }
    console.error('[calendarSync] push failed', id, e instanceof Error ? e.message : e)
    return { synced: false, reason: 'error' }
  }
}

export type SyncResult =
  | { synced: true; updated: number }
  | { synced: false; reason: 'not_connected' | 'reconnect_required' | 'error' }

// Graph returns event times in UTC without an offset (we never request another time zone).
const toIso = (dateTime: string) => new Date(`${dateTime.replace(/\.0+$/, '')}Z`).toISOString()

/** Incremental pull of Outlook changes into the app. Never throws. */
export async function syncFromOutlook(range: { from: string; to: string }): Promise<SyncResult> {
  const supabase = createAdminClient()
  try {
    const { events } = await deltaEvents(range)
    const { data: linkedRows } = await supabase
      .from('appointments').select('id, external_event_id, starts_at, status')
      .in('external_event_id', events.map(e => e.id))
    const byEvent = new Map((linkedRows ?? []).map((r: { external_event_id: string }) => [r.external_event_id, r]))

    let updated = 0
    const unlinked: { id: string; subject: string | null; starts_at: string; ends_at: string | null }[] = []
    const gone: string[] = []
    for (const event of events) {
      const appt = byEvent.get(event.id) as { id: string; starts_at: string } | undefined
      if (!appt) {
        if (event['@removed']) gone.push(event.id)
        else if (event.start) {
          unlinked.push({
            id: event.id, subject: event.subject ?? null, starts_at: toIso(event.start.dateTime),
            ends_at: event.end ? toIso(event.end.dateTime) : null,
          })
        }
        continue
      }

      if (event['@removed']) {
        // Never hard-delete: HPCSA retention. The appointment stays, cancelled and unlinked.
        await supabase.from('appointments')
          .update({ status: 'cancelled', external_event_id: null, external_etag: null }).eq('id', appt.id)
        updated++
        continue
      }
      if (!event.start) continue
      const startsAt = toIso(event.start.dateTime)
      if (startsAt === new Date(appt.starts_at).toISOString()) continue
      await supabase.from('appointments')
        .update({ starts_at: startsAt, external_etag: event['@odata.etag'] ?? null })
        .eq('id', appt.id)
      updated++
    }
    if (unlinked.length) await supabase.from('external_calendar_events').upsert(unlinked)
    if (gone.length) await supabase.from('external_calendar_events').delete().in('id', gone)
    return { synced: true, updated }
  } catch (e) {
    if (e instanceof GraphNotConnected) return { synced: false, reason: 'not_connected' }
    if (e instanceof GraphReconnectRequired) return { synced: false, reason: 'reconnect_required' }
    console.error('[calendarSync] pull failed', e instanceof Error ? e.message : e)
    return { synced: false, reason: 'error' }
  }
}
