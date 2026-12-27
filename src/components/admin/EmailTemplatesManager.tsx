'use client'

import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { TEMPLATE_CATEGORIES, type EmailTemplate, type TemplateCategory } from '@/lib/db/emailTemplates'
import { APPOINTMENT_SAFE_VARIABLES, TEMPLATE_VARIABLES } from '@/lib/emailTemplates'

const CATEGORY_LABEL: Record<TemplateCategory, string> = { invoice: 'Invoice', appointment: 'Appointment', general: 'General' }

interface Draft { id: string | null; name: string; category: TemplateCategory; subject: string; body: string }
const blank: Draft = { id: null, name: '', category: 'general', subject: '', body: '' }

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    const unsafe = Array.isArray(json?.unsafe_variables) ? `: ${json.unsafe_variables.join(', ')}` : ''
    throw new Error(typeof json?.error === 'string' ? `${json.error}${unsafe}` : 'Request failed')
  }
  return json
}

export function EmailTemplatesManager() {
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  const { data } = useQuery<{ templates: EmailTemplate[] }>({
    queryKey: ['email-templates', 'all'],
    queryFn: () => fetch('/api/email-templates').then(r => r.json()),
    staleTime: 0,
  })
  const templates = data?.templates ?? []

  const done = (message: string) => () => {
    toast.success(message)
    qc.invalidateQueries({ queryKey: ['email-templates'] })
  }
  const fail = (e: Error) => toast.error(e.message)

  const save = useMutation({
    mutationFn: (d: Draft) => d.id
      ? call(`/api/email-templates/${d.id}`, 'PATCH', { name: d.name, subject_template: d.subject, body_template: d.body })
      : call('/api/email-templates', 'POST', { name: d.name, category: d.category, subject_template: d.subject, body_template: d.body }),
    onSuccess: () => { done('Template saved')(); setDraft(null) },
    onError: fail,
  })
  const duplicate = useMutation({ mutationFn: (id: string) => call(`/api/email-templates/${id}/duplicate`, 'POST'), onSuccess: done('Template duplicated'), onError: fail })
  const makeDefault = useMutation({ mutationFn: (id: string) => call(`/api/email-templates/${id}`, 'PATCH', { is_default: true }), onSuccess: done('Default updated'), onError: fail })
  const remove = useMutation({ mutationFn: (id: string) => call(`/api/email-templates/${id}`, 'DELETE'), onSuccess: done('Template deleted'), onError: fail })

  const insertVariable = (variable: string) => {
    if (!draft) return
    const el = bodyRef.current
    const token = `{{${variable}}}`
    const start = el?.selectionStart ?? draft.body.length
    const end = el?.selectionEnd ?? draft.body.length
    setDraft({ ...draft, body: draft.body.slice(0, start) + token + draft.body.slice(end) })
  }

  const chips = draft?.category === 'appointment' ? APPOINTMENT_SAFE_VARIABLES : TEMPLATE_VARIABLES

  return (
    <div className="space-y-6 max-w-3xl">
      <Button onClick={() => setDraft(blank)}>New template</Button>

      {draft && (
        <div className="border rounded-md p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="tpl-name">Name</Label>
              <Input id="tpl-name" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tpl-category">Category</Label>
              <select id="tpl-category" className="w-full border rounded-md h-9 px-2 bg-background" value={draft.category} disabled={draft.id !== null}
                onChange={e => setDraft({ ...draft, category: e.target.value as TemplateCategory })}>
                {TEMPLATE_CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="tpl-subject">Subject</Label>
            <Input id="tpl-subject" value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tpl-body">Message</Label>
            <Textarea id="tpl-body" ref={bodyRef} rows={8} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} />
          </div>
          <div className="flex flex-wrap gap-1">
            {chips.map(v => <Button key={v} type="button" size="sm" variant="outline" onClick={() => insertVariable(v)}>{v}</Button>)}
          </div>
          {draft.category === 'appointment' && (
            <p className="text-xs text-muted-foreground">Appointment emails may only contain date, time and clinic details (POPIA).</p>
          )}
          <div className="flex gap-2">
            <Button disabled={!draft.name.trim() || !draft.subject.trim() || !draft.body.trim() || save.isPending} onClick={() => save.mutate(draft)}>Save template</Button>
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </div>
      )}

      {TEMPLATE_CATEGORIES.map(category => (
        <section key={category} className="space-y-2">
          <h2 className="text-sm font-medium">{CATEGORY_LABEL[category]} templates</h2>
          <ul className="space-y-2">
            {templates.filter(t => t.category === category).map(t => (
              <li key={t.id} aria-label={t.name} className="border rounded-md px-3 py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-medium">{t.name}</span>
                  {t.is_default && <span className="ml-2 text-xs rounded bg-emerald-50 text-emerald-700 px-1.5 py-0.5">Default</span>}
                  <p className="text-xs text-muted-foreground">{t.subject_template}</p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => setDraft({ id: t.id, name: t.name, category: t.category, subject: t.subject_template, body: t.body_template })}>Edit</Button>
                  <Button size="sm" variant="outline" onClick={() => duplicate.mutate(t.id)}>Duplicate</Button>
                  {!t.is_default && <Button size="sm" variant="outline" onClick={() => makeDefault.mutate(t.id)}>Make default</Button>}
                  <Button size="sm" variant="outline" onClick={() => { if (confirm(`Delete template "${t.name}"?`)) remove.mutate(t.id) }}>Delete</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
