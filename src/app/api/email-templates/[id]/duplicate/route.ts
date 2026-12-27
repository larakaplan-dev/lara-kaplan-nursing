import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { createEmailTemplate, getEmailTemplate } from '@/lib/db/emailTemplates'

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: RouteContext) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const { data: source, error: findError } = await getEmailTemplate(id)
  if (findError || !source) return NextResponse.json({ error: 'Template not found' }, { status: findError?.code === 'PGRST116' ? 404 : 500 })

  const name = `${source.name} (copy)`
  const { data, error } = await createEmailTemplate({
    name, category: source.category,
    subject_template: source.subject_template, body_template: source.body_template, is_default: false,
  })
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'Failed' }, { status: 500 })

  await logAudit('CREATE', 'email_templates', data.id, name)
  return NextResponse.json({ template: data }, { status: 201 })
}
