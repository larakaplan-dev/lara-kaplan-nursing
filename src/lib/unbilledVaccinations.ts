/**
 * Practice Vaccinations that can still be billed: not administered by a third party
 * and not already linked to an invoice line.
 */
export function selectUnbilled<T extends { id: string; administered_by_third_party: boolean }>(
  vaccinations: T[],
  billedVaccinationIds: string[],
): T[] {
  const billed = new Set(billedVaccinationIds)
  return vaccinations.filter(v => !v.administered_by_third_party && !billed.has(v.id))
}
