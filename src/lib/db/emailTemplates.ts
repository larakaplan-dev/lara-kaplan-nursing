import { createAdminClient } from '@/lib/supabase/admin'

export const TEMPLATE_CATEGORIES = ['invoice', 'appointment', 'general'] as const
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]

export interface EmailTemplate {
  id: string
  name: string
  category: TemplateCategory
  subject_template: string
  body_template: string
  is_default: boolean
}

export type NewEmailTemplate = Omit<EmailTemplate, 'id' | 'is_default'> & { is_default?: boolean }

export function listEmailTemplates(category?: TemplateCategory) {
  let q = createAdminClient().from('email_templates').select('*').order('category').order('name')
  if (category) q = q.eq('category', category)
  return q
}

export function createEmailTemplate(input: NewEmailTemplate) {
  return createAdminClient().from('email_templates').insert([input]).select().single()
}

export function getEmailTemplate(id: string) {
  return createAdminClient().from('email_templates').select('*').eq('id', id).single()
}

export type EmailTemplateUpdate = Partial<Omit<EmailTemplate, 'id'>>

/** Making a template the default first clears the category's current default (one default per category). */
export async function updateEmailTemplate(id: string, category: TemplateCategory, fields: EmailTemplateUpdate) {
  const supabase = createAdminClient()
  if (fields.is_default) {
    const { error } = await supabase.from('email_templates')
      .update({ is_default: false }).eq('category', category).neq('id', id)
    if (error) return { data: null, error }
  }
  return supabase.from('email_templates').update(fields).eq('id', id).select().single()
}

export function deleteEmailTemplate(id: string) {
  return createAdminClient().from('email_templates').delete().eq('id', id)
}
