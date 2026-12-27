import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { createEmailTemplate, listEmailTemplates, TEMPLATE_CATEGORIES } from '@/lib/db/emailTemplates'
import { unsafeAppointmentVariables } from '@/lib/emailTemplates'

const CreateTemplateSchema = z.object({
  name: z.string().min(1, 'name is required'),
  category: z.enum(TEMPLATE_CATEGORIES),
  subject_template: z.string().min(1, 'subject is required'),
  body_template: z.string().min(1, 'body is required'),
  is_default: z.boolean().optional(),
})

export async function GET(req: NextRequest) {
  const raw = new URL(req.url).searchParams.get('category')
  const category = raw === null ? undefined : z.enum(TEMPLATE_CATEGORIES).safeParse(raw)
  if (category && !category.success) return NextResponse.json({ error: 'Invalid category' }, { status: 400 })

  const { data, error } = await listEmailTemplates(category?.data)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ templates: data })
}

export async function POST(req: NextRequest) {
  const parsed = CreateTemplateSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

  if (parsed.data.category === 'appointment') {
    const unsafe = unsafeAppointmentVariables(parsed.data)
    if (unsafe.length) {
      return NextResponse.json({ error: 'Appointment templates may not use clinical or billing variables', unsafe_variables: unsafe }, { status: 422 })
    }
  }

  const { data, error } = await createEmailTemplate(parsed.data)
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'Failed' }, { status: 500 })

  await logAudit('CREATE', 'email_templates', data.id, data.name)
  return NextResponse.json({ template: data }, { status: 201 })
}
