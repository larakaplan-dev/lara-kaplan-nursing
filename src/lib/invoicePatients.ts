type LineWithPatient = { patient_id?: string | null }

const UNNAMED = 'Unnamed baby'

/**
 * Resolves which Patients an Invoice bills and how to present them (ADR-0001).
 * A line with no patient falls back to the invoice's default patient (legacy single-patient invoices).
 * One patient: the invoice is headed by that patient. Zero or several: it is headed by the parent.
 */
export function describeInvoicePatients(input: {
  serviceLines: LineWithPatient[]
  vaccineLines: LineWithPatient[]
  defaultPatientId?: string | null
  patientNames: Record<string, string | null>
  parentName: string
}) {
  const { serviceLines, vaccineLines, defaultPatientId, patientNames, parentName } = input

  const resolve = (line: LineWithPatient) => line.patient_id ?? defaultPatientId ?? null
  const nameOf = (id: string | null) => (id ? patientNames[id] || UNNAMED : null)

  const ids = new Set(
    [...serviceLines, ...vaccineLines].flatMap(l => {
      const id = resolve(l)
      return id ? [id] : []
    }),
  )
  const [onlyId] = ids

  return {
    patientIds: [...ids],
    patientCount: ids.size,
    patientName: ids.size === 1 ? nameOf(onlyId)! : parentName,
    serviceLineNames: serviceLines.map(l => nameOf(resolve(l))),
    vaccineLineNames: vaccineLines.map(l => nameOf(resolve(l))),
  }
}
