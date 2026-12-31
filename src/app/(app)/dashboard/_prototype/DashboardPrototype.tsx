'use client'

// PROTOTYPE - throwaway, not production code.
// Question: what does the filterable dashboard based on the Appointment Log show?
// Three variants on the existing /dashboard route, switchable via ?variant=A|B|C.
// Made-up data only; nothing is read from or written to the database.

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowLeft, ArrowRight, AlertCircle, CalendarClock, FileWarning, Wallet, X } from 'lucide-react'
import { TopBar } from '@/components/layout/TopBar'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { formatZAR, formatDate, cn } from '@/lib/utils'
import { DEFAULT, PAYMENTS, PERIODS, ROWS, TODAY, TYPES, UNLINKED, addDays, isPaid, isUnpaid, match, sum, type Filters, type Row } from './data'

const PAID = '#00879b'
const UNPAID = '#d97706'
const NAMES: Record<string, string> = { A: 'Money overview', B: 'To-do list first', C: 'Summary table' }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const rand = (c: number) => `R ${Math.round(c / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`

type Open = (title: string, rows: Row[]) => void

// ---------------------------------------------------------------- shared bits

function Pick({ label, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void }) {
  return (
    <label className="text-xs text-muted-foreground flex flex-col gap-1">
      {label}
      <select value={value} onChange={e => onChange(e.target.value)} className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground">
        {options.map(o => <option key={o}>{o}</option>)}
      </select>
    </label>
  )
}

function FilterRow({ f, set, only }: { f: Filters; set: (f: Filters) => void; only?: string[] }) {
  const show = (k: string) => !only || only.includes(k)
  const date = 'h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground'
  return (
    <div className="flex flex-wrap items-end gap-3 mb-5">
      {show('period') && (
        <Pick label="Period" value={f.period} options={[...Object.keys(PERIODS), 'Custom']}
          onChange={p => set(p === 'Custom' ? { ...f, period: p } : { ...f, period: p, from: PERIODS[p][0], to: PERIODS[p][1] })} />
      )}
      {show('period') && f.period === 'Custom' && (
        <>
          <label className="text-xs text-muted-foreground flex flex-col gap-1">From<input type="date" value={f.from} onChange={e => set({ ...f, from: e.target.value })} className={date} /></label>
          <label className="text-xs text-muted-foreground flex flex-col gap-1">To<input type="date" value={f.to} onChange={e => set({ ...f, to: e.target.value })} className={date} /></label>
        </>
      )}
      {show('type') && <Pick label="Type" value={f.type} options={['All', ...TYPES]} onChange={type => set({ ...f, type })} />}
      {show('status') && <Pick label="Status" value={f.status} options={['All', 'Done', 'Booked', 'Cancelled', 'No-show']} onChange={status => set({ ...f, status })} />}
      {show('payment') && <Pick label="Payment" value={f.payment} options={['All', ...PAYMENTS]} onChange={payment => set({ ...f, payment })} />}
      {JSON.stringify(f) !== JSON.stringify(DEFAULT) && <Button variant="ghost" size="sm" onClick={() => set(DEFAULT)}>Clear</Button>}
    </div>
  )
}

function Unlinked({ f }: { f: Filters }) {
  const u = UNLINKED.filter(x => x.date >= f.from && x.date <= f.to)
  if (!u.length) return null
  return (
    <p className="text-sm text-muted-foreground mt-4">
      Not included: {u.length} charge{u.length > 1 ? 's' : ''} ({formatZAR(u.reduce((s, x) => s + x.amount, 0))}) not linked to an Appointment.
    </p>
  )
}

function LogTable({ rows, max = 100 }: { rows: Row[]; max?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground text-left">
            {['Date', 'Parent', 'Patients', 'Type', 'Status', 'Fee', 'Payment', 'Invoice'].map(h => (
              <th key={h} className={cn('px-3 py-2 font-medium', h === 'Fee' && 'text-right')}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {[...rows].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, max).map(r => (
            <tr key={r.id}>
              <td className="px-3 py-2 whitespace-nowrap">{formatDate(r.date)} {r.time}</td>
              <td className="px-3 py-2">{r.parent}</td>
              <td className="px-3 py-2">{r.patients}</td>
              <td className="px-3 py-2 whitespace-nowrap">{r.type}</td>
              <td className="px-3 py-2">{r.status}</td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.fee ? formatZAR(r.fee) : ''}</td>
              <td className="px-3 py-2 whitespace-nowrap">{isPaid(r) ? `Paid, ${r.payment}` : r.payment}</td>
              <td className="px-3 py-2 text-primary">{r.invoice}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="p-6 text-sm text-muted-foreground">No Appointments match.</p>}
    </div>
  )
}

function LogPanel({ title, rows, close }: { title: string; rows: Row[]; close: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={close}>
      <div className="bg-card rounded-lg w-full max-w-4xl max-h-[80vh] flex flex-col shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between p-4 border-b border-border">
          <div>
            <p className="font-semibold">{title}</p>
            <p className="text-xs text-muted-foreground">In the real app this opens the Appointment Log with the same filters. {rows.length} Appointments.</p>
          </div>
          <button onClick={close} aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        <div className="overflow-y-auto"><LogTable rows={rows} /></div>
      </div>
    </div>
  )
}

function Tile({ label, value, note, onClick }: { label: string; value: string; note?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="text-left rounded-lg border border-border bg-card p-4 hover:border-ring transition-colors">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold mt-1">{value}</p>
      <p className="text-xs text-muted-foreground mt-1 min-h-4">{note}</p>
    </button>
  )
}

function RankedBars({ items, format, onPick }: { items: { name: string; value: number; rows: Row[] }[]; format: (n: number) => string; onPick: Open }) {
  const max = Math.max(1, ...items.map(i => i.value))
  return (
    <ul className="space-y-1">
      {items.map(i => (
        <li key={i.name}>
          <button onClick={() => onPick(i.name, i.rows)} className="w-full grid grid-cols-[8rem_1fr] items-center gap-3 text-sm py-1.5 rounded hover:bg-muted/60 text-left">
            <span>{i.name}</span>
            <span className="flex items-center gap-2">
              <span className="h-4 rounded-r" style={{ width: `${(i.value / max) * 70}%`, background: PAID, minWidth: i.value ? 2 : 0 }} />
              <span className="tabular-nums whitespace-nowrap">{format(i.value)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- A: money overview

function buckets(f: Filters, rows: Row[]) {
  const long = Date.parse(f.to) - Date.parse(f.from) > 45 * 864e5
  const out: { label: string; paid: number; unpaid: number; rows: Row[] }[] = []
  const add = (label: string, from: string, to: string) => {
    const r = rows.filter(x => x.date >= from && x.date <= to)
    out.push({ label, paid: sum(r.filter(isPaid)) / 100, unpaid: sum(r.filter(isUnpaid)) / 100, rows: r })
  }
  if (long) {
    for (let m = f.from.slice(0, 7); m <= f.to.slice(0, 7); m = addDays(m + '-28', 5).slice(0, 7)) add(MONTHS[+m.slice(5) - 1], m + '-01', m + '-31')
  } else {
    for (let d = f.from; d <= f.to; d = addDays(d, 7)) {
      const e = addDays(d, 6) > f.to ? f.to : addDays(d, 6)
      add(`${+d.slice(8)}–${+e.slice(8)} ${MONTHS[+e.slice(5, 7) - 1]}`, d, e)
    }
  }
  return { long, out }
}

function VariantA({ open }: { open: Open }) {
  const [f, set] = useState(DEFAULT)
  const [table, setTable] = useState(false)
  const rows = ROWS.filter(r => match(r, f))
  const paid = rows.filter(isPaid)
  const unpaid = rows.filter(isUnpaid)
  const done = rows.filter(r => r.status === 'Done')
  const missing = rows.filter(r => r.payment === 'Not invoiced')
  const lost = rows.filter(r => r.status === 'No-show' || r.status === 'Cancelled')
  const { long, out } = buckets(f, rows)
  const byType = TYPES.map(t => { const r = rows.filter(x => x.type === t); return { name: t, value: sum(r), rows: r } }).sort((a, b) => b.value - a.value)
  const byMethod = ['EFT', 'Card', 'Cash', 'Not recorded'].map(m => { const r = rows.filter(x => x.payment === m); return { name: m, value: sum(r), rows: r } })

  return (
    <>
      <TopBar title="Dashboard" subtitle="Fees by Appointment date" />
      <FilterRow f={f} set={set} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Tile label="Total fees" value={rand(sum(rows))} note={`${done.length} done Appointments`} onClick={() => open('Done Appointments', done)} />
        <Tile label="Paid" value={rand(sum(paid))} note={`${paid.length} Appointments`} onClick={() => open('Paid', paid)} />
        <Tile label="Unpaid" value={rand(sum(unpaid))} note={`${unpaid.length} Appointments, drafts included`} onClick={() => open('Unpaid', unpaid)} />
        <Tile label="Not invoiced" value={String(missing.length)} note={`${lost.length} cancelled or no-show`} onClick={() => open('Done but not invoiced', missing)} />
      </div>
      <Card className="mb-4 py-0">
        <CardContent className="p-5">
          <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
            <h2 className="font-semibold text-sm">Fees by {long ? 'month' : 'week'}</h2>
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded-sm" style={{ background: PAID }} />Paid</span>
              <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded-sm" style={{ background: UNPAID }} />Unpaid</span>
              <button className="text-primary underline" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show as table'}</button>
            </div>
          </div>
          {table ? (
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-muted-foreground text-right border-b border-border"><th className="text-left py-2 font-medium">{long ? 'Month' : 'Week'}</th><th className="font-medium">Paid</th><th className="font-medium">Unpaid</th></tr></thead>
              <tbody className="divide-y divide-border">{out.map(b => <tr key={b.label} className="text-right tabular-nums"><td className="text-left py-2">{b.label}</td><td>{rand(b.paid * 100)}</td><td>{rand(b.unpaid * 100)}</td></tr>)}</tbody>
            </table>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={out} barSize={24} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}
                onClick={s => { const b = out[Number(s?.activeTooltipIndex)]; if (b) open(b.label, b.rows) }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#e2e8f0' }} tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tickLine={false} axisLine={false} width={80} tick={{ fontSize: 12, fill: '#64748b' }} tickFormatter={v => rand(v * 100)} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} formatter={(v, n) => [rand(Number(v) * 100), n]} />
                <Bar dataKey="paid" name="Paid" stackId="f" fill={PAID} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="unpaid" name="Unpaid" stackId="f" fill={UNPAID} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
      <div className="grid md:grid-cols-2 gap-4">
        <Card className="py-0"><CardContent className="p-5"><h2 className="font-semibold text-sm mb-3">Fees by type</h2><RankedBars items={byType} format={rand} onPick={open} /></CardContent></Card>
        <Card className="py-0"><CardContent className="p-5"><h2 className="font-semibold text-sm mb-3">How it was paid</h2><RankedBars items={byMethod} format={rand} onPick={open} /></CardContent></Card>
      </div>
      <Unlinked f={f} />
    </>
  )
}

// ---------------------------------------------------------------- B: to-do list first

function VariantB({ open }: { open: Open }) {
  const [f, set] = useState(DEFAULT)
  const stale = ROWS.filter(r => r.status === 'Booked' && r.date < TODAY)
  const missing = ROWS.filter(r => r.payment === 'Not invoiced')
  const drafts = ROWS.filter(r => r.payment === 'Draft')
  const owed = ROWS.filter(r => r.payment === 'Unpaid')
  const next = ROWS.filter(r => r.date >= TODAY && r.status === 'Booked').slice(0, 6)
  const rows = ROWS.filter(r => match(r, f))
  const age = (r: Row) => Math.round((Date.parse(TODAY) - Date.parse(r.date)) / 864e5)
  const groups = [
    { icon: CalendarClock, title: 'Past Appointments still marked booked', action: 'Mark done', rows: stale },
    { icon: FileWarning, title: 'Done but not invoiced', action: 'Create invoice', rows: missing },
    { icon: AlertCircle, title: 'Draft invoices not sent', action: 'Open invoice', rows: drafts },
    { icon: Wallet, title: 'Waiting for payment, oldest first', action: 'Mark paid', rows: owed },
  ]
  return (
    <>
      <TopBar title="Dashboard" subtitle={`${groups.reduce((s, g) => s + g.rows.length, 0)} things need attention`} />
      <div className="grid lg:grid-cols-[1fr_20rem] gap-6 items-start">
        <div className="space-y-6">
          {groups.map(g => (
            <section key={g.title}>
              <div className="flex items-center gap-2 mb-1">
                <g.icon className="w-4 h-4 text-muted-foreground" />
                <h2 className="font-semibold text-sm">{g.title}</h2>
                <span className="text-sm text-muted-foreground">{g.rows.length}{sum(g.rows) ? `, ${rand(sum(g.rows))}` : ''}</span>
                {g.rows.length > 4 && <button className="ml-auto text-xs text-primary underline" onClick={() => open(g.title, g.rows)}>See all</button>}
              </div>
              <ul className="divide-y divide-border border-y border-border bg-card">
                {g.rows.slice(0, 4).map(r => (
                  <li key={r.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <span className="flex-1 min-w-0">
                      <span className="font-medium">{r.parent}</span>
                      <span className="text-muted-foreground"> · {r.type} · {formatDate(r.date)} ({age(r)} day{age(r) === 1 ? '' : 's'} ago)</span>
                    </span>
                    {r.fee > 0 && <span className="tabular-nums whitespace-nowrap">{rand(r.fee)}</span>}
                    <Button variant="outline" size="sm" className="hidden sm:inline-flex" onClick={() => alert(`Prototype: "${g.action}" would happen here.`)}>{g.action}</Button>
                  </li>
                ))}
                {!g.rows.length && <li className="px-3 py-2.5 text-sm text-muted-foreground">Nothing here.</li>}
              </ul>
            </section>
          ))}
        </div>
        <aside className="space-y-6">
          <section>
            <h2 className="font-semibold text-sm mb-1">Coming up</h2>
            <ul className="divide-y divide-border border-y border-border bg-card">
              {next.map(r => (
                <li key={r.id} className="px-3 py-2 text-sm">
                  <p className="font-medium">{r.parent}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(r.date)} {r.time} · {r.type}</p>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="font-semibold text-sm mb-2">Figures</h2>
            <FilterRow f={f} set={set} only={['period', 'type']} />
            <dl className="text-sm divide-y divide-border border-y border-border bg-card">
              {([
                ['Done Appointments', String(rows.filter(r => r.status === 'Done').length), rows.filter(r => r.status === 'Done')],
                ['Total fees', rand(sum(rows)), rows.filter(r => r.fee)],
                ['Paid', rand(sum(rows.filter(isPaid))), rows.filter(isPaid)],
                ['Unpaid', rand(sum(rows.filter(isUnpaid))), rows.filter(isUnpaid)],
              ] as [string, string, Row[]][]).map(([k, v, r]) => (
                <button key={k} onClick={() => open(k, r)} className="w-full flex justify-between px-3 py-2 hover:bg-muted/60">
                  <dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd>
                </button>
              ))}
            </dl>
            <Unlinked f={f} />
          </section>
        </aside>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- C: summary table

const MEASURES: Record<string, { get: (r: Row[]) => number; rows: (r: Row) => boolean; money: boolean }> = {
  'Total fees': { get: sum, rows: r => r.fee > 0, money: true },
  Paid: { get: r => sum(r.filter(isPaid)), rows: isPaid, money: true },
  Unpaid: { get: r => sum(r.filter(isUnpaid)), rows: isUnpaid, money: true },
  'Done Appointments': { get: r => r.filter(x => x.status === 'Done').length, rows: r => r.status === 'Done', money: false },
  'No-shows and cancellations': { get: r => r.filter(x => x.status === 'No-show' || x.status === 'Cancelled').length, rows: r => r.status === 'No-show' || r.status === 'Cancelled', money: false },
}

function VariantC() {
  const [measure, setMeasure] = useState('Total fees')
  const [by, setBy] = useState('Type')
  const [span, setSpan] = useState('Last 6 months')
  const [cell, setCell] = useState<{ g: string | null; m: string | null }>({ g: null, m: '2026-12' })
  const M = MEASURES[measure]
  const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`).slice(span === 'Last 6 months' ? 6 : 0)
  const groups: string[] = by === 'Type' ? [...TYPES] : ['EFT', 'Card', 'Cash', 'Not recorded', 'Unpaid', 'Draft']
  const key = (r: Row) => (by === 'Type' ? r.type : r.payment)
  const inMonths = ROWS.filter(r => months.includes(r.date.slice(0, 7)))
  const at = (g: string | null, m: string | null) => inMonths.filter(r => (!g || key(r) === g) && (!m || r.date.startsWith(m)))
  const max = Math.max(1, ...groups.flatMap(g => months.map(m => M.get(at(g, m)))))
  const fmt = (n: number) => (n === 0 ? '–' : M.money ? rand(n).slice(2) : String(n))
  const shown = at(cell.g, cell.m).filter(M.rows)
  const on = (g: string | null, m: string | null) => cell.g === g && cell.m === m

  const cellFor = (g: string | null, m: string | null, strong = false) => {
    const v = M.get(at(g, m))
    return (
      <td key={m ?? 'total'} className="p-0.5">
        <button onClick={() => setCell({ g, m })}
          className={cn('w-full text-right tabular-nums px-2 py-2 rounded text-sm whitespace-nowrap hover:ring-1 hover:ring-ring', strong && 'font-semibold', on(g, m) && 'ring-2 ring-primary hover:ring-2 hover:ring-primary')}
          style={!strong && v ? { background: `rgba(0,135,155,${0.06 + (v / max) * 0.34})` } : undefined}>{fmt(v)}</button>
      </td>
    )
  }
  return (
    <>
      <TopBar title="Dashboard" subtitle="Click any figure to see the Appointments behind it" />
      <div className="flex flex-wrap items-end gap-3 mb-5">
        <Pick label="Show" value={measure} options={Object.keys(MEASURES)} onChange={setMeasure} />
        <Pick label="Broken down by" value={by} options={['Type', 'Payment']} onChange={v => { setBy(v); setCell({ g: null, m: cell.m }) }} />
        <Pick label="Period" value={span} options={['Last 6 months', 'Last 12 months']} onChange={setSpan} />
      </div>
      <div className="overflow-x-auto bg-card border border-border rounded-lg p-3 mb-6">
        <table className="w-full">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="text-left font-medium px-2 py-1">{M.money ? 'Rand' : 'Number'}</th>
              {months.map(m => <th key={m} className="text-right font-medium px-2 py-1">{MONTHS[+m.slice(5) - 1]}</th>)}
              <th className="text-right font-medium px-2 py-1">Total</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(g => (
              <tr key={g}><th className="text-left font-normal text-sm px-2 whitespace-nowrap">{g}</th>{months.map(m => cellFor(g, m))}{cellFor(g, null, true)}</tr>
            ))}
            <tr className="border-t border-border"><th className="text-left text-sm font-semibold px-2">Total</th>{months.map(m => cellFor(null, m, true))}{cellFor(null, null, true)}</tr>
          </tbody>
        </table>
      </div>
      <h2 className="font-semibold text-sm mb-2">
        {measure}{cell.g ? `, ${cell.g}` : ''}{cell.m ? `, ${MONTHS[+cell.m.slice(5) - 1]} 2026` : `, ${span.toLowerCase()}`}: {shown.length} Appointments
      </h2>
      <div className="bg-card border border-border rounded-lg"><LogTable rows={shown} max={12} /></div>
      {shown.length > 12 && <p className="text-xs text-muted-foreground mt-2">First 12 shown. The real page would link to the rest in the Appointment Log.</p>}
      <Unlinked f={{ ...DEFAULT, from: `${cell.m ?? months[0]}-01`, to: `${cell.m ?? months[months.length - 1]}-31` }} />
    </>
  )
}

// ---------------------------------------------------------------- switcher

export function DashboardPrototype({ variant }: { variant: string }) {
  const router = useRouter()
  const keys = Object.keys(NAMES)
  const v = keys.includes(variant) ? variant : 'A'
  const [panel, setPanel] = useState<{ title: string; rows: Row[] } | null>(null)
  const go = (n: number) => router.replace(`/dashboard?variant=${keys[(keys.indexOf(v) + n + keys.length) % keys.length]}`)

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) return
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'Escape') setPanel(null)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  const open: Open = (title, rows) => setPanel({ title, rows })
  return (
    <div className="pb-24 max-w-[calc(100vw-3rem)] md:max-w-none">
      {v === 'A' && <VariantA open={open} />}
      {v === 'B' && <VariantB open={open} />}
      {v === 'C' && <VariantC />}
      {panel && <LogPanel {...panel} close={() => setPanel(null)} />}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-full bg-black text-white px-4 py-2 text-sm shadow-lg whitespace-nowrap">
        <button onClick={() => go(-1)} aria-label="Previous version"><ArrowLeft className="w-4 h-4" /></button>
        <span>{v}: {NAMES[v]} (made-up data)</span>
        <button onClick={() => go(1)} aria-label="Next version"><ArrowRight className="w-4 h-4" /></button>
      </div>
    </div>
  )
}
