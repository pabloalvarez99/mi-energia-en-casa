import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { averageKwh, compareCosts, fixOldEntries, mergeScenarios, priceKey, pricePerKwh, readLocalScenarios, readNumber, scenariosKey } from '../lib/energy.ts'
import { COMMON_APPLIANCES, ENERGY_SAVING_TIPS, SEASONAL_RECOMMENDATIONS } from '../lib/constants.ts'
import { calculateMonthlyKwh } from '../lib/calculations.ts'

test('un refrigerador consume lo que dice su ficha, con las horas que propone el formulario', () => {
  for (const [name, kwh] of [['Samsung RS65R', 40], ['Hisense RC-70WS', 35.91], ['Midea Bottom', 22.26]] as const) {
    const def = COMMON_APPLIANCES.find((a) => a.name.includes(name))!
    const got = calculateMonthlyKwh(def.watts, def.hoursPerDay ?? 4, 1)
    assert.ok(Math.abs(got - kwh) < 1, `${name}: ${got} kWh al mes, la ficha dice ${kwh}`)
  }
})

test('comprar algo que gasta más no se recupera nunca', () => {
  assert.deepEqual(compareCosts(10, 40, 200, 50000), { monthlySaving: -6000, months: null })
  assert.equal(compareCosts(10, 10, 200, 50000).months, null)
  assert.deepEqual(compareCosts(40, 10, 200, 60000), { monthlySaving: 6000, months: 10 })
})

test('el valor de la boleta manda; lo que no se entiende deja la referencia', () => {
  assert.deepEqual(pricePerKwh('257,31', 162), { value: 257.31, own: true })
  for (const bad of [null, '', 'abc', '-5', '0', '25731'])
    assert.deepEqual(pricePerKwh(bad, 162), { value: 162, own: false })
})

test('los números escritos a mano aceptan coma y respetan los límites', () => {
  assert.equal(readNumber('0,5', 0.1, 24), 0.5)
  assert.equal(readNumber('0', 0.1, 24), null)
  assert.equal(readNumber('25', 0.1, 24), null)
})

const scenario = (name: string, createdAt: string, id?: string) =>
  ({ id, name, region: 'RM', entries: [], totals: { kwh: 1, cost: 1, co2: 1 }, createdAt })

test('lo guardado en el navegador aparece en el historial', () => {
  const text = JSON.stringify([scenario('invierno', '2026-07-01T00:00:00.000Z'), { roto: true }])
  const local = readLocalScenarios(text)
  assert.deepEqual(local.map((s) => [s.id, s.name]), [['local-2026-07-01T00:00:00.000Z', 'invierno']])
  assert.deepEqual(readLocalScenarios('{'), [])
  assert.deepEqual(readLocalScenarios(null), [])
})

test('el mismo escenario en el navegador y en la base de datos sale una vez', () => {
  const a = scenario('a', '2026-07-01T00:00:00.000Z')
  const b = scenario('b', '2026-08-01T00:00:00.000Z', 'local-b')
  assert.deepEqual(mergeScenarios([{ ...a, id: 'local-a' }, b], [{ ...a, id: 'fb' }]).map((s) => s.id), ['local-b', 'fb'])
})

test('sin escenarios no hay promedio, en vez de 0 kWh', () => {
  assert.equal(averageKwh([]), null)
  assert.deepEqual(averageKwh([10, 20, NaN]), { avgKwh: 15, count: 2 })
})

test('lo guardado con la potencia antigua se corrige y lo editado a mano se respeta', () => {
  const name = COMMON_APPLIANCES[0].name
  const entry = { key: '0', name, watts: 133, hoursPerDay: 8, quantity: 1 }
  assert.deepEqual(fixOldEntries([entry], COMMON_APPLIANCES)[0], { ...entry, watts: 56, hoursPerDay: 24 })
  const edited = { ...entry, watts: 200 }
  assert.deepEqual(fixOldEntries([edited], COMMON_APPLIANCES)[0], edited)
})

test('el historial y el precio de la boleta son de cada RUT, escrito como sea', () => {
  assert.equal(scenariosKey('11.111.111-k'), scenariosKey('11111111K'))
  assert.notEqual(scenariosKey('11111111-1'), scenariosKey('22222222-2'))
  assert.notEqual(priceKey('11111111-1', 'RM'), priceKey('22222222-2', 'RM'))
  assert.notEqual(priceKey('11111111-1', 'RM'), priceKey('11111111-1', 'IX'))
})

test('ningún consejo de ahorro pone en peligro a quien lo sigue', () => {
  const page = readFileSync(new URL('../app/dashboard/page.tsx', import.meta.url), 'utf8')
  const tips = [
    ...ENERGY_SAVING_TIPS.flatMap((s) => s.tips),
    ...Object.values(SEASONAL_RECOMMENDATIONS).flatMap((r) => [...r.verano, ...r.invierno, ...r.tips]),
    ...[...page.matchAll(/(?:tip|desc): '([^']+)'/g)].map((m) => m[1]!),
  ]
  const rules: [RegExp, RegExp][] = [
    [/sell[eo]s?\b|hermeticidad|mejore ventanas/i, /celosías.*rejillas/], // el aire que evita el monóxido
    [/ventila tu hogar/i, /todo el tiempo que esté encendida/],
    [/temporizador|desconect[ae] (lo que|artefactos)/i, /equipos médicos/],
    [/regleta/i, /nunca para estufas/],
    [/potencia mínima|posición mínima/i, /4 °C/],
    [/comida caliente|alimentos calientes/i, /dos horas/],
  ]
  for (const [topic, limit] of rules) {
    const found = tips.filter((t) => topic.test(t))
    assert.ok(found.length > 0, `ningún consejo trata de ${topic}`)
    for (const tip of found) assert.match(tip, limit)
  }
})
