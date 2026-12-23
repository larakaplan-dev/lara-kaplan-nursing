import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import {
  getBillingInvoiceIds,
  listVaccinationRecords,
  createVaccinationRecord,
  recordPracticeVaccination,
  updateVaccinationRecord,
  updateVaccinationWithLot,
  deleteVaccinationRecord,
} from '@/lib/db/vaccinations'

const UUID = z.string().uuid()

// SQLSTATEs raised by the vaccination/lot RPCs (see 20261222140000_vaccinations_draw_from_lots.sql)
const RPC_ERROR_STATUS: Record<string, number> = {
  LK001: 422, // lot expired before administered date
  LK002: 422, // lot has no remaining doses
  LK003: 422, // lot inactive
  LK004: 422, // lot is for a different vaccine
  LK005: 409, // vaccination is on an invoice
  P0002: 404, // lot or vaccination not found
}

function errorResponse(error: { message: string; code?: string } | null, fallback: string) {
  const status = (error?.code && RPC_ERROR_STATUS[error.code]) || 500
  return NextResponse.json({ error: error?.message ?? fallback }, { status })
}

const CreateVaccinationSchema = z.object({
  vaccine_name: z.string().min(1, 'vaccine_name is required'),
  administered_date: z.string().min(1, 'administered_date is required'),
  vaccine_lot_id: z.string().uuid('vaccine_lot_id must be a valid UUID').nullable().optional(),
  administered_by_third_party: z.boolean().optional(),
  ocr_imported: z.boolean().optional(),
}).refine(
  // Only practice Vaccinations draw from stock; third-party and OCR imports never do.
  v => v.administered_by_third_party || v.ocr_imported || !!v.vaccine_lot_id,
  { message: 'A Vaccine Lot is required for practice vaccinations', path: ['vaccine_lot_id'] },
)

const UpdateVaccinationSchema = z.object({
  recordId:                    z.string().uuid('Invalid recordId'),
  vaccine_id:                  z.string().uuid().nullable().optional(),
  vaccine_name:                z.string().min(1, 'vaccine_name is required'),
  age_group_label:             z.string().nullable().optional(),
  administered_date:           z.string().min(1, 'administered_date is required'),
  batch_number:                z.string().nullable().optional(),
  expiry_date:                 z.string().nullable().optional(),
  site:                        z.string().nullable().optional(),
  nappi_code:                  z.string().nullable().optional(),
  price_cents:                 z.number().int().nullable().optional(),
  administered_by_third_party: z.boolean().optional(),
  third_party_notes:           z.string().nullable().optional(),
  vaccine_lot_id:              z.string().uuid('vaccine_lot_id must be a valid UUID').nullable().optional(),
})

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const { data, error } = await listVaccinationRecords(id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const records = (data ?? []) as { id: string }[]
  const billedOn = await getBillingInvoiceIds(records.map(r => r.id))
  return NextResponse.json({ records: records.map(r => ({ ...r, invoice_id: billedOn.get(r.id) ?? null })) })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })
  const body = await req.json()

  const parsed = CreateVaccinationSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

  const { vaccine_lot_id, ...fields } = body
  const drawsFromStock = !parsed.data.administered_by_third_party && !parsed.data.ocr_imported
  const { data, error } = drawsFromStock
    ? await recordPracticeVaccination(id, vaccine_lot_id, fields)
    : await createVaccinationRecord(id, fields)
  if (error || !data) return errorResponse(error, 'Failed to record vaccination')

  await logAudit('CREATE', 'vaccination_records', data.id,
    `Patient ${id} · ${data.vaccine_name} · ${data.administered_date}` +
    (data.batch_number ? ` · lot ${data.batch_number}` : ''))
  return NextResponse.json({ record: data }, { status: 201 })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const body = await req.json()
  const parsed = UpdateVaccinationSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

  const { recordId, vaccine_lot_id, ...fields } = parsed.data

  // Any edit that sets the lot, or makes the Vaccination third-party, goes through
  // the RPC so the field edit and the stock movement commit together.
  const isThirdParty = fields.administered_by_third_party === true
  const touchesLot = 'vaccine_lot_id' in parsed.data || isThirdParty

  let result
  if (touchesLot) {
    const lotId = isThirdParty ? null : (vaccine_lot_id ?? null)
    // Lot-backed records take batch and expiry from the lot, never from the form.
    const { batch_number, expiry_date, ...lotFields } = fields
    result = await updateVaccinationWithLot(id, recordId, lotId ? lotFields : { ...lotFields, batch_number, expiry_date }, lotId)
  } else {
    result = await updateVaccinationRecord(id, recordId, fields)
  }
  const { data, error } = result
  if (error || !data) return errorResponse(error, 'Failed to update vaccination')

  await logAudit('UPDATE', 'vaccination_records', recordId,
    `Patient ${id} · ${data.vaccine_name} · ${data.administered_date}`)
  return NextResponse.json({ record: data })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })
  const { searchParams } = new URL(req.url)
  const recordId = searchParams.get('recordId')

  if (!recordId) return NextResponse.json({ error: 'recordId required' }, { status: 400 })
  if (!UUID.safeParse(recordId).success) return NextResponse.json({ error: 'Invalid recordId' }, { status: 400 })

  const { error } = await deleteVaccinationRecord(recordId)
  if (error) return errorResponse(error, 'Failed to delete vaccination')

  await logAudit('DELETE', 'vaccination_records', recordId, `Patient ${id}`)
  return NextResponse.json({ success: true })
}
