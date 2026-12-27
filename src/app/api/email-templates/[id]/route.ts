import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { deleteEmailTemplate, getEmailTemplate, updateEmailTemplate } from '@/lib/db/emailTemplates'
import { unsafeAppointmentVariables } from '@/lib/emailTemplates'

const UUID = z.string().uuid()

const UpdateTemplateSchema = z.object({
  name: z.string().min(1).optional(),
  subject_template: z.string().min(1).optional(),
  body_template: z.string().min(1).optional(),
  is_default: z.boolean().optional(),
})

type RouteContext = { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const parsed = UpdateTemplateSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

  const { data: current, error: findError } = await getEmailTemplate(id)
  if (findError || !current) return NextResponse.json({ error: 'Template not found' }, { status: findError?.code === 'PGRST116' ? 404 : 500 })

  if (current.category === 'appointment') {
    const unsafe = unsafeAppointmentVariables({ ...current, ...parsed.data })
    if (unsafe.length) {
      return NextResponse.json({ error: 'Appointment templates may not use clinical or billing variables', unsafe_variables: unsafe }, { status: 422 })
    }
  }

  const { data, error } = await updateEmailTemplate(id, current.category, parsed.data)
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'Failed' }, { status: 500 })

  await logAudit('UPDATE', 'email_templates', id, current.name, parsed.data)
  return NextResponse.json({ template: data })
}

export async function DELETE(_req: NextRequest, { params }: RouteContext) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const { data: current } = await getEmailTemplate(id)
  const { error } = await deleteEmailTemplate(id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit('DELETE', 'email_templates', id, current?.name)
  return NextResponse.json({ success: true })
}
