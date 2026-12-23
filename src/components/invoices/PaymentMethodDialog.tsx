'use client'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { PaymentMethod } from '@/types'

const PAYMENT_METHODS: PaymentMethod[] = ['EFT / Card', 'Cash', 'Cash at Clinic']

/** Prompt shown when marking an Invoice Paid: payment is all-or-nothing and always records a Payment Method. */
export function PaymentMethodDialog({ invoiceNumber, open, onSelect, onCancel }: {
  invoiceNumber: string
  open: boolean
  onSelect: (method: PaymentMethod) => void
  onCancel: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onCancel() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>How was this invoice paid?</DialogTitle>
          <DialogDescription>Choose the payment method to mark {invoiceNumber} as paid.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {PAYMENT_METHODS.map(m => (
            <Button key={m} variant="outline" onClick={() => onSelect(m)}>{m}</Button>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
