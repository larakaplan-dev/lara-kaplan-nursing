'use client'

import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { InventoryManager } from '@/components/inventory/InventoryManager'

export default function InventoryAdminPage() {
  return (
    <div>
      <TopBar
        title="Vaccine Inventory"
        subtitle="Vaccine Lots, stock alerts and Stock Movements"
        actions={
          <Button variant="ghost" size="sm" asChild>
            <Link href="/admin"><ChevronLeft className="w-4 h-4 mr-1" />Settings</Link>
          </Button>
        }
      />
      <InventoryManager />
    </div>
  )
}
