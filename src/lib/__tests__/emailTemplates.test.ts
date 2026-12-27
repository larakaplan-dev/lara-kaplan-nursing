import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderTemplate, unsafeAppointmentVariables } from '../emailTemplates'

const template = {
  subject_template: 'Invoice {{invoice_number}} from {{practice_name}}',
  body_template: 'Dear {{parent_name}},\n\nPlease find invoice {{invoice_number}} for {{invoice_total}}.\n\nRegards',
}

describe('renderTemplate', () => {
  it('fills placeholders in the subject and body, every occurrence', () => {
    const out = renderTemplate(
      { subject_template: '{{parent_name}} / {{parent_name}}', body_template: template.body_template },
      { parent_name: 'Jane Smith', invoice_number: 'INV-12', invoice_total: 'R 450.00' },
    )

    expect(out.subject).toBe('Jane Smith / Jane Smith')
    expect(out.body).toBe('Dear Jane Smith,\n\nPlease find invoice INV-12 for R 450.00.\n\nRegards')
    expect(out.missing).toEqual([])
  })

  it('tolerates spaces inside the braces', () => {
    expect(renderTemplate({ subject_template: '{{ parent_name }}', body_template: 'x' }, { parent_name: 'Jane' }).subject).toBe('Jane')
  })

  it('leaves unresolved placeholders visible and reports them once each', () => {
    const out = renderTemplate(template, { parent_name: 'Jane Smith', practice_name: 'Lara Kaplan Nursing' })

    expect(out.subject).toBe('Invoice {{invoice_number}} from Lara Kaplan Nursing')
    expect(out.body).toContain('{{invoice_total}}')
    expect(out.missing).toEqual(['invoice_number', 'invoice_total'])
  })
})

describe('unsafeAppointmentVariables', () => {
  it('accepts a confirmation using only name, date, time and clinic details', () => {
    expect(unsafeAppointmentVariables({
      subject_template: 'Appointment on {{appointment_date}}',
      body_template: 'Dear {{parent_name}}, see you at {{appointment_time}}, {{practice_name}}, {{practice_address}}, {{practice_phone}}.',
    })).toEqual([])
  })

  it('flags anything that could reveal clinical or financial detail', () => {
    expect(unsafeAppointmentVariables({
      subject_template: 'Your {{consult_type}} visit',
      body_template: 'Baby {{patient_name}} owes {{invoice_total}} ({{invoice_number}}) {{parent_name}}',
    })).toEqual(['consult_type', 'patient_name', 'invoice_total', 'invoice_number'])
  })
})

describe('seeded default templates (migration)', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/20261224140000_email_templates.sql'), 'utf8')
  const rows = [...sql.matchAll(/\('([^']+)', '(invoice|appointment|general)',\s*'([^']*)',\s*E?'([^']*)',\s*(?:true|false)\)/g)]
    .map(m => ({ name: m[1], category: m[2], subject_template: m[3], body_template: m[4] }))

  it('seeds the practice defaults for every category', () => {
    expect([...new Set(rows.map(r => r.category))].sort()).toEqual(['appointment', 'general', 'invoice'])
  })

  it('keeps every seeded appointment template POPIA-safe', () => {
    const appointment = rows.filter(r => r.category === 'appointment')
    expect(appointment.length).toBeGreaterThanOrEqual(2)
    for (const t of appointment) expect(unsafeAppointmentVariables(t), t.name).toEqual([])
  })
})
