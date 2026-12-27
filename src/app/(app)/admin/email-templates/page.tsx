'use client'

import { TopBar } from '@/components/layout/TopBar'
import { EmailTemplatesManager } from '@/components/admin/EmailTemplatesManager'

export default function EmailTemplatesPage() {
  return (
    <div>
      <TopBar title="Email Templates" subtitle="Reusable messages for invoices, appointments and general email" />
      <EmailTemplatesManager />
    </div>
  )
}
