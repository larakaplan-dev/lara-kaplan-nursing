// PROTOTYPE - throwaway. Made-up families and amounts; nothing here is real.
// Shapes follow the Appointment Log decision: one row per Appointment.

export const TODAY = '2026-12-30'
export const TYPES = ['Clinic Visit', 'Vaccination', 'Consult', 'Ante Natal Class', 'Bris'] as const
export type ApptType = (typeof TYPES)[number]
export type Status = 'Booked' | 'Done' | 'Cancelled' | 'No-show'
export type Payment = 'EFT' | 'Cash' | 'Card' | 'Not recorded' | 'Unpaid' | 'Draft' | 'Not invoiced' | 'No charge' | ''

export interface Row {
  id: number
  date: string
  time: string
  parent: string
  patients: string
  type: ApptType
  status: Status
  fee: number // cents
  payment: Payment
  invoice: string
}

const PARENTS = ['Test Adams', 'Sample Botha', 'Demo Cele', 'Example Dlamini', 'Mock Evans', 'Trial Fourie', 'Specimen Govender', 'Dummy Hendricks', 'Placeholder Isaacs', 'Pretend Jacobs', 'Fictional Khumalo', 'Made-up Levin']
const KIDS = ['Baby One', 'Baby Two', 'Child Three', 'Child Four', 'Baby Five', 'Child Six']
const FEES: Record<ApptType, number> = { 'Clinic Visit': 45000, Vaccination: 118000, Consult: 68000, 'Ante Natal Class': 35000, Bris: 150000 }
const WEIGHTS: ApptType[] = ['Clinic Visit', 'Clinic Visit', 'Clinic Visit', 'Vaccination', 'Vaccination', 'Vaccination', 'Vaccination', 'Consult', 'Consult', 'Ante Natal Class', 'Bris']

let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]
export const addDays = (d: string, n: number) => {
  const x = new Date(d + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

export const ROWS: Row[] = (() => {
  const out: Row[] = []
  let id = 1
  let inv = 101
  for (let d = '2026-01-05'; d <= '2027-01-14'; d = addDays(d, 1)) {
    const dow = new Date(d + 'T12:00:00Z').getUTCDay()
    if (dow === 0 || dow === 6) continue
    const n = rnd() < 0.45 ? 1 : rnd() < 0.35 ? 2 : 0
    for (let i = 0; i < n; i++) {
      const type = pick(WEIGHTS)
      const future = d > TODAY
      const daysAgo = (Date.parse(TODAY) - Date.parse(d)) / 864e5
      const r = rnd()
      const status: Status = future ? 'Booked' : daysAgo < 9 && r < 0.2 ? 'Booked' : r > 0.96 ? 'No-show' : r > 0.91 ? 'Cancelled' : 'Done'
      let payment: Payment = ''
      let fee = 0
      let invoice = ''
      if (status === 'Done') {
        const p = rnd()
        if (p < 0.05) payment = 'No charge'
        else if (daysAgo < 40 && p < 0.16) payment = 'Not invoiced'
        else {
          fee = Math.round((FEES[type] * (0.8 + rnd() * 0.5)) / 1000) * 1000
          invoice = `INV-${inv++}`
          const q = rnd()
          payment = daysAgo < 60 && q < 0.3 ? (q < 0.07 ? 'Draft' : 'Unpaid') : daysAgo < 120 && q < 0.05 ? 'Unpaid' : q < 0.68 ? 'EFT' : q < 0.82 ? 'Cash' : q < 0.97 ? 'Card' : 'Not recorded'
        }
      }
      out.push({
        id: id++, date: d, time: `${String(8 + Math.floor(rnd() * 8)).padStart(2, '0')}:${rnd() < 0.5 ? '00' : '30'}`,
        parent: pick(PARENTS), patients: rnd() < 0.2 ? `${pick(KIDS)}, ${pick(KIDS)}` : pick(KIDS), type, status, fee, payment, invoice,
      })
    }
  }
  return out
})()

/** Charges with no Appointment, kept out of every figure. */
export const UNLINKED = [
  { date: '2026-12-08', amount: 72000 },
  { date: '2026-12-17', amount: 48000 },
  { date: '2026-10-21', amount: 95000 },
]

export const isPaid = (r: Row) => ['EFT', 'Cash', 'Card', 'Not recorded'].includes(r.payment)
export const isUnpaid = (r: Row) => r.payment === 'Unpaid' || r.payment === 'Draft'
export const sum = (rows: Row[]) => rows.reduce((s, r) => s + r.fee, 0)

export interface Filters { period: string; from: string; to: string; type: string; status: string; payment: string }
export const DEFAULT: Filters = { period: 'This month', from: '2026-12-01', to: '2026-12-31', type: 'All', status: 'All', payment: 'All' }
export const PERIODS: Record<string, [string, string]> = {
  'This month': ['2026-12-01', '2026-12-31'],
  'Last month': ['2026-11-01', '2026-11-30'],
  'Last 3 months': ['2026-10-01', '2026-12-31'],
  'Last 12 months': ['2026-01-01', '2026-12-31'],
}
export const PAYMENTS = ['Paid', 'EFT', 'Cash', 'Card', 'Not recorded', 'Unpaid', 'Not invoiced', 'No charge']

export function match(r: Row, f: Filters) {
  if (r.date < f.from || r.date > f.to) return false
  if (f.type !== 'All' && r.type !== f.type) return false
  if (f.status !== 'All' && r.status !== f.status) return false
  if (f.payment === 'All') return true
  if (f.payment === 'Paid') return isPaid(r)
  if (f.payment === 'Unpaid') return isUnpaid(r)
  return r.payment === f.payment
}
