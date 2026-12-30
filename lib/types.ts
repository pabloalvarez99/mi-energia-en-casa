export type ApplianceDefinition = {
  name: string
  watts: number
  /** Horas al día cuando el aparato queda siempre enchufado. */
  hoursPerDay?: number
  /** Potencia que esta lista traía antes, solo para corregir lo ya guardado. */
  oldWatts?: number
}

export type ApplianceEntry = {
  key: string
  name: string
  watts: number
  hoursPerDay: number
  quantity: number
}

export type ScenarioDoc = {
  id?: string
  name: string
  region: string
  entries: ApplianceEntry[]
  totals: { kwh: number; cost: number; co2: number }
  createdAt: string
  /** Falta en los escenarios guardados con las potencias antiguas de los refrigeradores. */
  version?: number
}
