import type { ApplianceDefinition, ApplianceEntry, ScenarioDoc } from './types'

export type Comparison = {
  /** Lo que B ahorra al mes frente a A. Negativo: B gasta más. */
  monthlySaving: number
  /** Meses para recuperar lo que B cuesta de más, o null si no se recupera. */
  months: number | null
}

export function compareCosts(kwhA: number, kwhB: number, pricePerKwh: number, extraPrice: number): Comparison {
  const monthlySaving = (kwhA - kwhB) * pricePerKwh
  return { monthlySaving, months: monthlySaving > 0 ? extraPrice / monthlySaving : null }
}

/** Lee un número escrito a mano. Devuelve null si no está entre los límites. */
export function readNumber(text: string, min: number, max: number): number | null {
  const clean = text.trim().replace(',', '.')
  if (clean === '') return null
  const value = Number(clean)
  return Number.isFinite(value) && value >= min && value <= max ? value : null
}

/** El valor del kWh: el de la boleta si la persona lo escribió, o el de referencia. */
export function pricePerKwh(own: string | null, reference: number) {
  const value = own === null ? null : readNumber(own, 1, 2000)
  return value === null ? { value: reference, own: false } : { value, own: true }
}

/**
 * Antes los refrigeradores se guardaban con una potencia 2,4 veces mayor que la media de su consumo.
 * Una entrada guardada que conserva esa potencia pasa a la potencia media y a 24 horas.
 */
export function fixOldEntries(entries: ApplianceEntry[], catalog: ApplianceDefinition[]): ApplianceEntry[] {
  return entries.map((entry) => {
    const def = catalog.find((d) => d.name === entry.name)
    if (!def?.oldWatts || entry.watts !== def.oldWatts) return entry
    return { ...entry, watts: def.watts, hoursPerDay: 24 }
  })
}

/** Dónde guarda el navegador lo de cada persona. El precio, además, cambia con la región. */
const same = (rut: string) => rut.replace(/[^0-9kK]/g, '').toUpperCase()
export const scenariosKey = (rut: string) => `mec_scenarios:${same(rut)}`
export const priceKey = (rut: string, region: string) => `mec_price:${same(rut)}:${region}`

const isScenario = (s: any): s is ScenarioDoc =>
  !!s && typeof s.name === 'string' && typeof s.createdAt === 'string' && Array.isArray(s.entries) && typeof s.totals?.kwh === 'number'

const localId = (s: ScenarioDoc) => s.id ?? `local-${s.createdAt}`

/** Los escenarios guardados en este navegador. Lo que no se entiende se descarta. */
export function readLocalScenarios(text: string | null): ScenarioDoc[] {
  try {
    const list = JSON.parse(text ?? '[]')
    return Array.isArray(list) ? list.filter(isScenario).map((s) => ({ ...s, id: localId(s) })) : []
  } catch {
    return []
  }
}

/** Los de este navegador y los de la base de datos, el más nuevo primero y sin repetir el mismo. */
export function mergeScenarios(local: ScenarioDoc[], remote: ScenarioDoc[]): ScenarioDoc[] {
  const same = (a: ScenarioDoc, b: ScenarioDoc) => a.createdAt === b.createdAt && a.name === b.name
  return [...remote, ...local.filter((l) => !remote.some((r) => same(l, r)))]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export const isLocal = (id: string) => id.startsWith('local-')

/** Promedio de los escenarios, o null si no hay ninguno. */
export function averageKwh(values: number[]): { avgKwh: number; count: number } | null {
  const valid = values.filter((v) => Number.isFinite(v) && v > 0)
  if (valid.length === 0) return null
  return { avgKwh: valid.reduce((a, b) => a + b, 0) / valid.length, count: valid.length }
}
