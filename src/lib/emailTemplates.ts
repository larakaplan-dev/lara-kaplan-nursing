export interface TemplateText { subject_template: string; body_template: string }

const PLACEHOLDER = /\{\{\s*([a-z_]+)\s*\}\}/g

/** Fills `{{variable}}` placeholders. Unresolved ones stay visible so the practitioner sees them in the preview. */
export function renderTemplate(template: TemplateText, vars: Record<string, string | undefined>) {
  const missing: string[] = []
  const fill = (text: string) => text.replace(PLACEHOLDER, (whole, key: string) => {
    const value = vars[key]
    if (value === undefined) {
      if (!missing.includes(key)) missing.push(key)
      return whole.replace(/\s+/g, '')
    }
    return value
  })
  return { subject: fill(template.subject_template), body: fill(template.body_template), missing }
}

/** POPIA: appointment emails go over plain email, so they may carry only logistics, never clinical or billing detail. */
export const APPOINTMENT_SAFE_VARIABLES = [
  'parent_name', 'appointment_date', 'appointment_time', 'practice_name', 'practice_address', 'practice_phone',
] as const

export function unsafeAppointmentVariables(template: TemplateText): string[] {
  const used = new Set<string>()
  for (const text of [template.subject_template, template.body_template]) {
    for (const m of text.matchAll(PLACEHOLDER)) used.add(m[1])
  }
  return [...used].filter(v => !(APPOINTMENT_SAFE_VARIABLES as readonly string[]).includes(v))
}

const PRACTICE_TIME_ZONE = 'Africa/Johannesburg'

/** Date and time as the parent should read them: in the practice's time zone, not the server's. */
export function appointmentVariables(startsAtIso: string) {
  const d = new Date(startsAtIso)
  const parts = (opts: Intl.DateTimeFormatOptions) =>
    Object.fromEntries(new Intl.DateTimeFormat('en-ZA', { timeZone: PRACTICE_TIME_ZONE, ...opts })
      .formatToParts(d).map(p => [p.type, p.value]))
  const date = parts({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const time = parts({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return {
    appointment_date: `${date.weekday} ${date.day} ${date.month} ${date.year}`,
    appointment_time: `${time.hour}:${time.minute}`,
  }
}

/** Placeholders still present in text (e.g. after rendering with missing data). */
export function unresolvedPlaceholders(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map(m => m[1]))]
}

/** Every variable the composer can resolve, for the template editor's clickable chips. */
export const TEMPLATE_VARIABLES = [
  'parent_name', 'invoice_number', 'invoice_total', 'appointment_date', 'appointment_time',
  'practice_name', 'practice_address', 'practice_phone',
] as const
