'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { COMMON_APPLIANCES, REGIONS, CO2_FACTOR, ELECTRICITY_RATES, REGIONAL_CONTEXT, SEASONAL_RECOMMENDATIONS, REGIONAL_PROGRAMS, REGIONAL_CONSUMPTION_PATTERNS, CLIMATE_ZONES, ENERGY_SAVING_TIPS, GOVERNMENT_PROGRAMS } from '@/lib/constants'
import { calculateMonthlyKwh, calculateCostCLP, calculateEmissionsKg } from '@/lib/calculations'
import type { ApplianceDefinition, ApplianceEntry, ScenarioDoc } from '@/lib/types'
import { formatCurrencyCLP, formatNumber } from '@/lib/format'
import { getFirebase, maybeSaveScenario, listScenariosByRut, deleteScenarioById, maybeGetRegionAverage } from '@/lib/firebase'
import ConsumptionChart from '@/components/ConsumptionChart'
import SavingsCalculator from '@/components/SavingsCalculator'
import NumberField from '@/components/NumberField'
import { compareCosts, fixOldEntries, isLocal, mergeScenarios, priceKey, pricePerKwh, readLocalScenarios, scenariosKey } from '@/lib/energy'

const VERSION = 2
const localScenarios = (rut: string) => readLocalScenarios(localStorage.getItem(scenariosKey(rut)))

export default function DashboardPage() {
  const router = useRouter()
  const [profile, setProfile] = useState<{ rut: string; region: keyof typeof REGIONS } | null>(null)
  const [entries, setEntries] = useState<ApplianceEntry[]>([])
  const [selectedKey, setSelectedKey] = useState<string>('0') // Index del array
  const [potencia, setPotencia] = useState<number>(COMMON_APPLIANCES[0].watts)
  const [horas, setHoras] = useState<number>(COMMON_APPLIANCES[0].hoursPerDay ?? 4)
  const [count, setCount] = useState<number>(1)

  // Estados para los comparadores
  const [compareA, setCompareA] = useState<string>('0')
  const [compareB, setCompareB] = useState<string>('1')
  const [compareHours, setCompareHours] = useState<number>(4)
  const [priceDelta, setPriceDelta] = useState<number>(50000)
  const [history, setHistory] = useState<ScenarioDoc[]>([])
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false)
  const [regionAvg, setRegionAvg] = useState<{ avgKwh: number; count: number } | null>(null)
  const [ownPrice, setOwnPrice] = useState<string>('')
  const [savingScenario, setSavingScenario] = useState<boolean>(false)
  const [showMobileTable, setShowMobileTable] = useState(false)

  useEffect(() => {
    const saved = localStorage.getItem('mec_profile')
    if (!saved) {
      router.replace('/')
      return
    }
    try {
      const p = JSON.parse(saved)
      if (p?.rut && p?.region && typeof p.rut === 'string' && typeof p.region === 'string') {
        setProfile(p)
      } else {
        throw new Error('Invalid profile structure')
      }
    } catch (error) {
      console.warn('Error parsing profile:', error)
      localStorage.removeItem('mec_profile')
      router.replace('/')
      return
    }
    
    const savedEntries = localStorage.getItem('mec_entries')
    if (savedEntries) {
      try {
        const parsedEntries = JSON.parse(savedEntries)
        if (Array.isArray(parsedEntries)) {
          const old = localStorage.getItem('mec_entries_version') === null
          setEntries(old ? fixOldEntries(parsedEntries, COMMON_APPLIANCES) : parsedEntries)
        }
      } catch (error) {
        console.warn('Error parsing saved entries:', error)
        localStorage.removeItem('mec_entries')
      }
    }
    localStorage.setItem('mec_entries_version', String(VERSION))
  }, [router])

  // El precio y el historial son de quien entró: otra persona en el mismo navegador no los recibe.
  useEffect(() => {
    if (!profile) return
    setOwnPrice(localStorage.getItem(priceKey(profile.rut, profile.region)) ?? '')
    setHistory(localScenarios(profile.rut))
  }, [profile])

  useEffect(() => {
    localStorage.setItem('mec_entries', JSON.stringify(entries))
  }, [entries])

  useEffect(() => {
    ;(async () => {
      const fb = await getFirebase()
      if (!fb || !profile?.rut) return
      setLoadingHistory(true)
      try {
        const items = await listScenariosByRut(fb, profile.rut, 20)
        setHistory(mergeScenarios(localScenarios(profile.rut), items))
        const avg = await maybeGetRegionAverage(fb, profile.region)
        if (avg) setRegionAvg(avg)
      } catch (error) {
        console.warn('No se pudo leer el historial en línea:', error)
      } finally {
        setLoadingHistory(false)
      }
    })()
  }, [profile])

  const regionCode = profile?.region ?? 'RM'
  const price = pricePerKwh(ownPrice, ELECTRICITY_RATES[regionCode as keyof typeof ELECTRICITY_RATES])
  const costKwh = price.value
  const cf = CO2_FACTOR

  const total = useMemo(() => {
    const kwh = entries.reduce((sum, e) => sum + calculateMonthlyKwh(e.watts, e.hoursPerDay, e.quantity), 0)
    const cost = calculateCostCLP(kwh, costKwh)
    const co2 = calculateEmissionsKg(kwh, cf)
    return { kwh, cost, co2 }
  }, [entries, costKwh, cf])

  const totalAnnual = useMemo(() => ({
    kwh: total.kwh * 12,
    cost: total.cost * 12,
    co2: total.co2 * 12,
  }), [total])

  const ranked = useMemo(() => {
    return [...entries].map((e, index) => {
      const kwh = calculateMonthlyKwh(e.watts, e.hoursPerDay, e.quantity)
      const cost = calculateCostCLP(kwh, costKwh)
      return { index, ...e, kwh, cost }
    }).sort((a, b) => b.cost - a.cost)
  }, [entries, costKwh])

  const addEntry = () => {
    const selectedIndex = parseInt(selectedKey)
    const def = COMMON_APPLIANCES[selectedIndex]
    const entry: ApplianceEntry = {
      key: selectedKey,
      name: def.name,
      watts: potencia,
      hoursPerDay: horas,
      quantity: count
    }
    setEntries([...entries, entry])
  }

  const updateEntry = (index: number, patch: Partial<ApplianceEntry>) => {
    setEntries((prev) => prev.map((e, i) => i === index ? { ...e, ...patch } : e))
  }

  const removeEntry = (index: number) => {
    setEntries((prev) => prev.filter((_, i) => i !== index))
  }

  const severityColor = (kwh: number) => {
    if (kwh < 10) return 'text-success'
    if (kwh < 30) return 'text-warning'
    return 'text-danger'
  }

  const getSeverityIndicator = (kwh: number) => {
    if (kwh < 10) return 'Bajo'
    if (kwh < 30) return 'Medio'
    return 'Alto'
  }

  const onSaveScenario = async () => {
    if (!profile) return
    const rut = profile.rut
    const name = prompt('Ingrese un nombre para el escenario:')
    if (!name) return
    
    const scenario: ScenarioDoc = {
      name,
      region: regionCode,
      entries,
      totals: total,
      createdAt: new Date().toISOString(),
      version: VERSION,
    }
    try {
      localStorage.setItem(scenariosKey(rut), JSON.stringify([...localScenarios(rut), scenario]))
    } catch (e) {
      console.warn('No se pudo guardar en el navegador:', e)
      alert('No se pudo guardar el escenario: el navegador no lo permitió.')
      return
    }
    setHistory((prev) => mergeScenarios(localScenarios(rut), prev.filter((s) => !isLocal(s.id!))))

    setSavingScenario(true)
    try {
      const fb = await getFirebase()
      if (fb) {
        await maybeSaveScenario(fb, rut, scenario)
        setHistory(mergeScenarios(localScenarios(rut), await listScenariosByRut(fb, rut, 20)))
      }
      alert('Escenario guardado')
    } catch (e) {
      console.warn('No se pudo sincronizar con Firebase:', e)
      alert('Escenario guardado solo en este navegador')
    } finally {
      setSavingScenario(false)
    }
  }

  const loadScenario = (item: ScenarioDoc) => {
    setEntries(item.version ? item.entries : fixOldEntries(item.entries, COMMON_APPLIANCES))
    window.scrollTo({ top: 0, behavior: 'smooth' })
    alert(`Escenario "${item.name}" cargado`)
  }

  const deleteScenario = async (item: ScenarioDoc) => {
    if (!profile) return
    const rut = profile.rut
    if (!confirm(`¿Está seguro de eliminar el escenario "${item.name}"?`)) return
    try {
      if (!isLocal(item.id!)) {
        const fb = await getFirebase()
        if (!fb) throw new Error('sin conexión con la base de datos')
        await deleteScenarioById(fb, rut, item.id!)
      }
      // La copia de este navegador también se va; si no, volvería a aparecer.
      const same = (s: ScenarioDoc) => s.createdAt === item.createdAt && s.name === item.name
      localStorage.setItem(scenariosKey(rut), JSON.stringify(localScenarios(rut).filter((s) => !same(s))))
      setHistory((prev) => prev.filter((s) => !same(s)))
    } catch (e) {
      console.warn('No se pudo eliminar:', e)
      alert('No se pudo eliminar el escenario. Intente de nuevo.')
    }
  }

  const compareDef = (key: string): ApplianceDefinition => {
    const index = parseInt(key)
    return COMMON_APPLIANCES[index]
  }

  const hoursOf = (key: string) => compareDef(key).hoursPerDay ?? compareHours
  const compareMonthlyKwh = (key: string) => calculateMonthlyKwh(compareDef(key).watts, hoursOf(key), 1)
  const comparison = compareCosts(compareMonthlyKwh(compareA), compareMonthlyKwh(compareB), costKwh, priceDelta)

  const signOut = () => {
    localStorage.removeItem('mec_profile')
    router.replace('/')
  }

  if (!profile) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="loading text-2xl">Cargando...</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen py-8">
      <main className="space-y-8 fade-in">
        {/* Header with user info */}
        <section className="card">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl lg:text-3xl font-bold gradient-text mb-2">
                Panel de Control Energético
              </h1>
              <p className="text-white/70">
                Análisis y optimización del consumo residencial
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div className="text-right">
                <div className="text-xs text-white/60">Usuario</div>
                <div className="font-medium">{profile.rut}</div>
                <div className="text-xs text-white/60">
                  {REGIONS[regionCode].name}
                </div>
              </div>
              <button 
                className="btn-secondary text-sm px-4 py-2" 
                onClick={signOut}
              >
                Cerrar Sesión
              </button>
            </div>
          </div>
        </section>

        {/* Add appliance form */}
        <section className="card">
          <h2 className="text-xl font-semibold mb-4">
            Agregar Electrodoméstico
          </h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-sm font-medium mb-2">Aparato</label>
              <select 
                className="input" 
                value={selectedKey} 
                onChange={(e) => {
                  const k = e.target.value
                  setSelectedKey(k)
                  const def = COMMON_APPLIANCES[parseInt(k)]
                  setPotencia(def.watts)
                  setHoras(def.hoursPerDay ?? 4)
                }}
              >
                {COMMON_APPLIANCES.map((a, index) => (
                  <option key={index} value={index}>{a.name}</option>
                ))}
              </select>
            </div>
            
            <div>
              <label className="block text-sm font-medium mb-2">Potencia (W)</label>
              <NumberField label="Potencia (W)" value={potencia} min={1} max={10000} onChange={setPotencia} />
            </div>
            
            <div>
              <label className="block text-sm font-medium mb-2">Horas/día</label>
              <NumberField label="Horas al día" value={horas} min={0.1} max={24} onChange={setHoras} />
            </div>
            
            <div>
              <label className="block text-sm font-medium mb-2">Cantidad</label>
              <NumberField label="Cantidad" value={count} min={1} max={50} onChange={(v) => setCount(Math.round(v))} />
            </div>
            
            <div className="flex items-end">
              <button 
                className="btn w-full" 
                onClick={addEntry}
                disabled={!potencia || !horas || !count}
              >
                Agregar
              </button>
            </div>
          </div>
        </section>

        {/* Appliances list and ranking */}
        <section className="card">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6">
            <h3 className="text-xl font-semibold">
              Listado de Consumo ({entries.length} elementos)
            </h3>
            {entries.length > 0 && (
              <div className="flex gap-2 mt-2 sm:mt-0">
                <button 
                  className="btn text-sm px-4 py-2" 
                  onClick={onSaveScenario}
                  disabled={savingScenario}
                >
                  {savingScenario ? 'Guardando...' : 'Guardar Escenario'}
                </button>
              </div>
            )}
          </div>
          
          {entries.length === 0 ? (
            <div className="text-center py-12 text-white/70">
              <p className="text-lg mb-2">No hay electrodomésticos registrados</p>
              <p className="text-sm">Agregue electrodomésticos para comenzar el análisis</p>
            </div>
          ) : (
            <>
              {/* Desktop table view */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="text-white/70">
                      <th className="text-left p-3">Aparato</th>
                      <th className="text-center p-3">Consumo</th>
                      <th className="text-right p-3">Potencia (W)</th>
                      <th className="text-right p-3">Horas/día</th>
                      <th className="text-right p-3">Cant.</th>
                      <th className="text-right p-3">kWh/mes</th>
                      <th className="text-right p-3">Costo/mes</th>
                      <th className="text-center p-3">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranked.map((e) => {
                      const kwh = calculateMonthlyKwh(e.watts, e.hoursPerDay, e.quantity)
                      const cost = calculateCostCLP(kwh, costKwh)
                      return (
                        <tr key={e.index} className="border-t border-white/10 hover:bg-white/5">
                          <td className="p-3 font-medium">{e.name}</td>
                          <td className="p-3 text-center">
                            <span className={`text-xs font-medium ${severityColor(kwh)}`}>
                              {getSeverityIndicator(kwh)}
                            </span>
                          </td>
                          <td className="p-3 text-right">
                            <NumberField className="input w-20 text-right text-xs" label={`Potencia (W): ${e.name}`} value={e.watts} min={1} max={10000} onChange={(v) => updateEntry(e.index, { watts: v })} />
                          </td>
                          <td className="p-3 text-right">
                            <NumberField className="input w-16 text-right text-xs" label={`Horas al día: ${e.name}`} value={e.hoursPerDay} min={0.1} max={24} onChange={(v) => updateEntry(e.index, { hoursPerDay: v })} />
                          </td>
                          <td className="p-3 text-right">
                            <NumberField className="input w-14 text-right text-xs" label={`Cantidad: ${e.name}`} value={e.quantity} min={1} max={50} onChange={(v) => updateEntry(e.index, { quantity: Math.round(v) })} />
                          </td>
                          <td className={`p-3 text-right font-medium ${severityColor(kwh)}`}>
                            {formatNumber(kwh)}
                          </td>
                          <td className="p-3 text-right font-medium">
                            {formatCurrencyCLP(cost)}
                          </td>
                          <td className="p-3 text-center">
                            <button 
                              className="text-danger hover:underline text-sm"
                              onClick={() => removeEntry(e.index)}
                            >
                              Eliminar
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile/tablet card view */}
              <div className="lg:hidden space-y-4">
                {ranked.map((e) => {
                  const kwh = calculateMonthlyKwh(e.watts, e.hoursPerDay, e.quantity)
                  const cost = calculateCostCLP(kwh, costKwh)
                  return (
                    <div key={e.index} className="card bg-white/3 border-white/5">
                      <div className="flex items-start justify-between mb-3">
                        <div>
                          <h4 className="font-medium">{e.name}</h4>
                          <p className="text-xs text-white/60">
                            {formatNumber(kwh)} kWh/mes · {formatCurrencyCLP(cost)}
                          </p>
                          <span className={`text-xs font-medium ${severityColor(kwh)}`}>
                            Consumo: {getSeverityIndicator(kwh)}
                          </span>
                        </div>
                        <button 
                          className="text-danger hover:underline text-sm"
                          onClick={() => removeEntry(e.index)}
                        >
                          Eliminar
                        </button>
                      </div>
                      
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs text-white/60 mb-1">Potencia (W)</label>
                          <NumberField className="input text-xs" label={`Potencia (W): ${e.name}`} value={e.watts} min={1} max={10000} onChange={(v) => updateEntry(e.index, { watts: v })} />
                        </div>
                        <div>
                          <label className="block text-xs text-white/60 mb-1">Horas/día</label>
                          <NumberField className="input text-xs" label={`Horas al día: ${e.name}`} value={e.hoursPerDay} min={0.1} max={24} onChange={(v) => updateEntry(e.index, { hoursPerDay: v })} />
                        </div>
                        <div>
                          <label className="block text-xs text-white/60 mb-1">Cantidad</label>
                          <NumberField className="input text-xs" label={`Cantidad: ${e.name}`} value={e.quantity} min={1} max={50} onChange={(v) => updateEntry(e.index, { quantity: Math.round(v) })} />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </section>

        {/* Summary cards and Chart */}
        <section className="card">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-xl font-semibold text-white">Mi Consumo Energético</h2>
              <p className="text-white/60 text-sm">Análisis personalizado para Chile</p>
            </div>
            {profile && CLIMATE_ZONES[profile.region as keyof typeof CLIMATE_ZONES] && (
              <div className="text-right">
                <div className="text-sm text-green-400 bg-green-900/20 px-3 py-1 rounded-full">
                  Zona {CLIMATE_ZONES[profile.region as keyof typeof CLIMATE_ZONES].zone}
                </div>
                <div className="text-xs text-white/40 mt-1">
                  {CLIMATE_ZONES[profile.region as keyof typeof CLIMATE_ZONES].type}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
            <div className="bg-blue-900/20 rounded-lg p-4 border border-blue-500/20">
              <div className="text-center">
                <div className="text-3xl font-bold text-blue-400 mb-1">{formatNumber(total.kwh)}</div>
                <div className="text-sm text-white/60 mb-2">kWh/mes</div>
              </div>
            </div>
            
            <div className="bg-green-900/20 rounded-lg p-4 border border-green-500/20">
              <div className="text-center">
                <div className="text-3xl font-bold text-green-400 mb-1">{formatCurrencyCLP(total.cost)}</div>
                <div className="text-sm text-white/60 mb-2">CLP/mes</div>
                <div className="text-xs text-white/60">
                  {formatNumber(costKwh)} CLP/kWh, {price.own ? 'de su boleta' : 'referencia antigua'}
                </div>
              </div>
            </div>
            
            <div className="bg-orange-900/20 rounded-lg p-4 border border-orange-500/20">
              <div className="text-center">
                <div className="text-3xl font-bold text-orange-400 mb-1">{formatNumber(total.co2)}</div>
                <div className="text-sm text-white/60 mb-2">kg CO₂/mes</div>
                <div className="text-xs text-white/60">
                  {formatNumber(cf, 4)} kg/kWh, promedio 2024 del Sistema Eléctrico Nacional
                </div>
              </div>
            </div>
          </div>

          <div className="bg-gray-700/50 rounded-lg p-4 mb-4">
            <label htmlFor="precio-kwh" className="block text-sm font-medium mb-2">
              Valor del kWh en su boleta (CLP)
            </label>
            <input
              id="precio-kwh"
              className="input"
              inputMode="decimal"
              placeholder="Por ejemplo: 257"
              value={ownPrice}
              onChange={(e) => {
                setOwnPrice(e.target.value)
                if (profile) localStorage.setItem(priceKey(profile.rut, profile.region), e.target.value)
              }}
            />
            <p className="text-xs text-white/70 mt-2" role="status">
              {ownPrice.trim() !== '' && !price.own
                ? 'No se entiende ese valor: escriba solo el número, sin puntos de miles. Se usa la referencia. '
                : ''}
              {price.own
                ? 'Los costos usan el valor de su boleta. No incluyen el cargo fijo.'
                : `Sin su valor, los costos usan ${costKwh} CLP/kWh, una referencia antigua: en junio de 2026 el promedio nacional era de $257, así que su cuenta puede ser más alta.`}
            </p>
          </div>

          {/* Proyección anual */}
          {profile && CLIMATE_ZONES[profile.region as keyof typeof CLIMATE_ZONES] && (
            <div className="bg-purple-900/20 rounded-lg p-4 border border-purple-500/20">
              <h4 className="text-white font-medium mb-3">Proyección Anual Estimada</h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-center">
                <div>
                  <div className="text-xl font-bold text-purple-400">
                    {formatNumber(total.kwh * 12)}
                  </div>
                  <div className="text-xs text-white/60">kWh/año</div>
                </div>
                <div>
                  <div className="text-xl font-bold text-green-400">
                    {formatCurrencyCLP(total.cost * 12)}
                  </div>
                  <div className="text-xs text-white/60">CLP/año</div>
                </div>
                <div>
                  <div className="text-xl font-bold text-orange-400">
                    {formatNumber(total.co2 * 12)}
                  </div>
                  <div className="text-xs text-white/60">kg CO₂/año</div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Consumption Chart */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ConsumptionChart 
            data={ranked.map(e => ({
              name: e.name,
              kwh: e.kwh,
              cost: e.cost
            }))}
            title="Top 5 Consumidores de Energía"
          />
          
          <div className="card">
            <h3 className="text-lg font-semibold mb-4">Análisis de Consumo</h3>
            <div className="space-y-4">
              <div className="p-3 bg-white/5 rounded-lg">
                <div className="text-sm text-white/70 mb-1">Consumo diario promedio</div>
                <div className="text-xl font-semibold">{formatNumber(total.kwh / 30)} kWh</div>
              </div>
              
              <div className="p-3 bg-white/5 rounded-lg">
                <div className="text-sm text-white/70 mb-1">Mayor consumidor</div>
                {ranked.length > 0 && (
                  <>
                    <div className="text-lg font-semibold">{ranked[0].name}</div>
                    <div className="text-xs text-white/60">
                      {formatNumber(ranked[0].kwh)} kWh/mes ({((ranked[0].kwh / total.kwh) * 100).toFixed(1)}% del total)
                    </div>
                  </>
                )}
              </div>
              
            </div>
          </div>
        </section>

        {/* Additional info cards */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="card">
            <h4 className="font-semibold mb-2">
              Valores usados
            </h4>
            <div className="text-sm text-white/80">
              <p>Tarifa: {formatCurrencyCLP(costKwh)}/kWh</p>
              <p>Factor CO₂: {formatNumber(cf, 4)} kg/kWh</p>
            </div>
          </div>
          
          <div className="card">
            <h4 className="font-semibold mb-2">
              Escenarios de su región
            </h4>
            <div className="text-sm text-white/80">
              {regionAvg ? (
                <>
                  <p>{formatNumber(regionAvg.avgKwh)} kWh/mes</p>
                  <p className="text-xs text-white/60">
                    Según {regionAvg.count} escenarios guardados con esta aplicación
                  </p>
                </>
              ) : (
                <p className="text-white/60">No disponible</p>
              )}
            </div>
          </div>
          
          <div className="card">
            <h4 className="font-semibold mb-2">
              Comparación
            </h4>
            <div className="text-sm text-white/80">
              {regionAvg && total.kwh > 0 ? (
                <>
                  <p className={total.kwh > regionAvg.avgKwh ? 'text-warning' : 'text-success'}>
                    {total.kwh > regionAvg.avgKwh ? 'Sobre' : 'Bajo'} esos escenarios
                  </p>
                  <p className="text-xs text-white/60">
                    {Math.abs(((total.kwh - regionAvg.avgKwh) / regionAvg.avgKwh * 100)).toFixed(1)}% diferencia
                  </p>
                </>
              ) : (
                <p className="text-white/60">Sin datos para comparar</p>
              )}
            </div>
          </div>
        </section>

        {/* Comparator section */}
        <section className="card">
          <h3 className="text-xl font-semibold mb-4">
            Comparador de consumo
          </h3>
          <p className="text-sm text-white/70 mb-4">
            A es lo que tiene hoy; B, lo que compraría. Los aparatos que quedan siempre enchufados, como un refrigerador, se cuentan 24 horas.
          </p>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <div>
              <label className="block text-sm font-medium mb-2">Opción A</label>
              <select 
                className="input" 
                value={compareA} 
                onChange={(e) => setCompareA(e.target.value)}
              >
                {COMMON_APPLIANCES.map((a, index) => (
                  <option key={index} value={index}>{a.name}</option>
                ))}
              </select>
            </div>
            
            <div>
              <label className="block text-sm font-medium mb-2">Opción B</label>
              <select 
                className="input" 
                value={compareB} 
                onChange={(e) => setCompareB(e.target.value)}
              >
                {COMMON_APPLIANCES.map((a, index) => (
                  <option key={index} value={index}>{a.name}</option>
                ))}
              </select>
            </div>
            
            <div>
              <label className="block text-sm font-medium mb-2">Horas/día</label>
              <NumberField label="Horas al día" value={compareHours} min={0.1} max={24} onChange={setCompareHours} />
            </div>
            
            <div>
              <label className="block text-sm font-medium mb-2">Cuánto más cuesta B (CLP)</label>
              <NumberField label="Diferencia de precio (CLP)" value={priceDelta} min={0} max={100000000} onChange={setPriceDelta} />
            </div>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="card bg-white/3 border-white/5">
              <div className="mb-3">
                <span className="text-xs text-danger font-medium">OPCIÓN A</span>
                <h4 className="font-semibold mt-1">{compareDef(compareA).name}</h4>
              </div>
              <div className="space-y-2 text-sm text-white/80">
                <p>Potencia: <span className="font-medium">{formatNumber(compareDef(compareA).watts)} W</span></p>
                <p>Consumo: <span className="font-medium">{formatNumber(compareMonthlyKwh(compareA))} kWh/mes</span></p>
                <p>Costo: <span className="font-medium text-warning">{formatCurrencyCLP(calculateCostCLP(compareMonthlyKwh(compareA), costKwh))}/mes</span></p>
              </div>
            </div>
            
            <div className="card bg-white/3 border-white/5">
              <div className="mb-3">
                <span className="text-xs text-success font-medium">OPCIÓN B</span>
                <h4 className="font-semibold mt-1">{compareDef(compareB).name}</h4>
              </div>
              <div className="space-y-2 text-sm text-white/80">
                <p>Potencia: <span className="font-medium">{formatNumber(compareDef(compareB).watts)} W</span></p>
                <p>Consumo: <span className="font-medium">{formatNumber(compareMonthlyKwh(compareB))} kWh/mes</span></p>
                <p>Costo: <span className="font-medium text-success">{formatCurrencyCLP(calculateCostCLP(compareMonthlyKwh(compareB), costKwh))}/mes</span></p>
              </div>
            </div>
            
            <div className="card bg-gradient-to-r from-brand/10 to-success/10 border-brand/30">
              <div className="mb-3">
                <h4 className="font-semibold">Análisis de Retorno de Inversión</h4>
              </div>
              <div className="space-y-2 text-sm">
                <p className="text-white/80">
                  Inversión extra: <span className="font-medium">{formatCurrencyCLP(priceDelta)}</span>
                </p>
                <p className="text-white/80">
                  {comparison.monthlySaving < 0 ? 'B gasta más al mes: ' : 'B ahorra al mes: '}
                  <span className={`font-medium ${comparison.monthlySaving < 0 ? 'text-danger' : 'text-success'}`}>
                    {formatCurrencyCLP(Math.abs(comparison.monthlySaving))}
                  </span>
                </p>
                <p className="pt-2 border-t border-white/10 font-medium">
                  {comparison.months === null
                    ? 'La inversión no se recupera: B no gasta menos que A.'
                    : `Tiempo de recuperación: ${formatNumber(comparison.months, 1)} meses`}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* History section */}
        <section className="card">
          <h3 className="text-xl font-semibold mb-4">
            Historial de Escenarios ({history.length})
          </h3>
          
          {loadingHistory ? (
            <div className="text-center py-8">
              <div className="loading text-lg mb-2">Cargando...</div>
              <p className="text-white/70 text-sm">Cargando historial...</p>
            </div>
          ) : history.length === 0 ? (
            <div className="text-center py-12 text-white/70">
              <p className="text-lg mb-2">No hay escenarios guardados</p>
              <p className="text-sm">Guarde un escenario para comenzar el historial</p>
            </div>
          ) : (
            <>
              {/* Desktop table view */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="text-white/70">
                      <th className="text-left p-3">Escenario</th>
                      <th className="text-left p-3">Fecha</th>
                      <th className="text-right p-3">Consumo</th>
                      <th className="text-right p-3">Costo mensual</th>
                      <th className="text-center p-3">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h.id} className="border-t border-white/10 hover:bg-white/5">
                        <td className="p-3">
                          <div className="font-medium">{h.name}</div>
                          <div className="text-xs text-white/60">
                            {h.entries.length} aparatos
                          </div>
                        </td>
                        <td className="p-3 text-white/80">
                          {new Date(h.createdAt).toLocaleDateString('es-CL', {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric'
                          })}
                        </td>
                        <td className="p-3 text-right">
                          <div className="font-medium">{formatNumber(h.totals.kwh)} kWh/mes</div>
                          <div className="text-xs text-white/60">
                            {formatNumber(h.totals.co2)} kg CO₂
                          </div>
                        </td>
                        <td className="p-3 text-right font-medium text-warning">
                          {formatCurrencyCLP(h.totals.cost)}
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-2">
                            <button 
                              className="btn-secondary text-xs px-3 py-1 hover:bg-brand hover:text-white" 
                              onClick={() => loadScenario(h)}
                              title="Cargar escenario"
                            >
                              Cargar
                            </button>
                            <button 
                              className="text-danger hover:underline text-xs" 
                              onClick={() => deleteScenario(h)}
                              title="Eliminar escenario"
                            >
                              Eliminar
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile card view */}
              <div className="md:hidden space-y-4">
                {history.map((h) => (
                  <div key={h.id} className="card bg-white/3 border-white/5">
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <h4 className="font-medium">{h.name}</h4>
                        <p className="text-xs text-white/60">
                          {new Date(h.createdAt).toLocaleDateString('es-CL')} • {h.entries.length} aparatos
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button 
                          className="btn-secondary text-xs px-2 py-1" 
                          onClick={() => loadScenario(h)}
                        >
                          Cargar
                        </button>
                        <button 
                          className="text-danger hover:underline text-xs" 
                          onClick={() => deleteScenario(h)}
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-white/60 text-xs">Consumo mensual</p>
                        <p className="font-medium">{formatNumber(h.totals.kwh)} kWh</p>
                      </div>
                      <div>
                        <p className="text-white/60 text-xs">Costo mensual</p>
                        <p className="font-medium text-warning">{formatCurrencyCLP(h.totals.cost)}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Savings Calculator */}
        {entries.length > 0 && (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SavingsCalculator 
              currentMonthlyKwh={total.kwh}
              costPerKwh={costKwh}
            />
            
            <div className="card">
              <h3 className="text-lg font-semibold mb-4">Tips de Ahorro Rápido</h3>
              <div className="space-y-3">
                {[
                  { title: 'Climatización', desc: 'Configure el aire acondicionado en 24 °C en verano' },
                  { title: 'Mantenimiento', desc: 'Limpie los filtros del aire acondicionado cada mes' },
                  { title: 'Aislamiento', desc: 'Selle las rendijas de puertas y ventanas solo si adentro no hay estufa, calefón ni cocina a gas, parafina o leña. Nunca tape celosías ni rejillas: ese aire evita una intoxicación por monóxido' },
                  { title: 'Compras', desc: 'Compare los kWh al mes de la etiqueta de cada modelo, no solo la letra' },
                ].map((tip, index) => (
                  <div key={index} className="p-3 bg-white/5 rounded-lg hover:bg-white/10 transition-colors">
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <h4 className="font-medium text-sm mb-1">{tip.title}</h4>
                        <p className="text-xs text-white/70">{tip.desc}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Recommendations section */}
        <section className="card">
          <h3 className="text-xl font-semibold mb-4">
            Recomendaciones de Ahorro Energético
          </h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              {
                title: 'Iluminación Eficiente',
                tip: 'Reemplace ampolletas incandescentes por LED',
              },
              {
                title: 'Modo Standby',
                tip: 'Desconecte lo que no use, menos los equipos médicos. Una regleta con interruptor sirve para el televisor o los cargadores, nunca para estufas, hervidores ni hornos: puede incendiarse',
              },
              {
                title: 'Refrigeración Óptima',
                tip: 'Ajuste termostato: refrigerador 4°C, freezer -18°C',
              },
              {
                title: 'Uso Eficiente del Agua Caliente',
                tip: 'Hierva solo el agua necesaria y use hervidor eficiente',
              },
              {
                title: 'Programación Horaria',
                tip: 'Use temporizadores en luces y aparatos que se puedan apagar sin riesgo. Nunca en equipos médicos ni en el refrigerador',
              },
              {
                title: 'Aislamiento Térmico',
                tip: 'Mejore ventanas y puertas para reducir pérdidas, sin tapar celosías, rejillas ni otras entradas de aire',
              }
            ].map((rec, index) => (
              <div key={index} className="card bg-white/3 border-white/5 hover:bg-white/5 transition-colors">
                <div>
                  <h4 className="font-semibold mb-2">{rec.title}</h4>
                  <p className="text-sm text-white/80 mb-3">{rec.tip}</p>
                </div>
              </div>
            ))}
          </div>
          
          <div className="mt-6 p-4 rounded-lg bg-gradient-to-r from-success/10 to-brand/10 border border-success/20">
            <h4 className="font-semibold text-success mb-2">Impacto Ambiental</h4>
            <p className="text-sm text-white/90">
              Cada kWh ahorrado evita aproximadamente <span className="font-medium">{formatNumber(cf, 2)} kg de CO₂</span>, según el promedio de 2024 del Sistema Eléctrico Nacional. 
              Los pequeños cambios contribuyen significativamente a la reducción de emisiones.
            </p>
          </div>
        </section>

        {/* Consejos de Eficiencia Energética */}
        <section className="card">
          <h3 className="text-xl font-semibold mb-4">
            Consejos de Eficiencia Energética
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {ENERGY_SAVING_TIPS.map((section) => (
              <div key={section.category} className="bg-gray-700/50 rounded-lg p-4">
                <h3 className="font-semibold text-white mb-3 flex items-center">
                  <span className="mr-2">
                    {section.category === 'Vivienda' && '🏠'}
                    {section.category === 'Cocina' && '🍳'}
                    {section.category === 'Baño' && '🚿'}
                    {section.category === 'Iluminación' && '💡'}
                    {section.category === 'Electrodomésticos' && '📱'}
                    {section.category === 'Transporte' && '🚗'}
                  </span>
                  {section.category}
                </h3>
                <ul className="space-y-2">
                  {section.tips.map((tip, index) => (
                    <li key={index} className="text-sm text-white/80 leading-snug flex items-start">
                      <span className="mr-2 text-green-400 flex-shrink-0 mt-1">•</span>
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Programas Gubernamentales */}
        <section className="card">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-r from-blue-500 to-green-500 flex items-center justify-center">
              <span className="text-white text-lg">🏛️</span>
            </div>
            <h3 className="text-xl font-semibold">
              Programas de Apoyo del Gobierno
            </h3>
          </div>
          
          <p className="text-sm text-white/70 mb-6">
            Programas que existen o han existido. Esta página no sabe si hoy reciben postulaciones: consulte antes de contar con uno.
          </p>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {GOVERNMENT_PROGRAMS.map((program, index) => {
              const getIconAndColor = (name: string) => {
                if (name.includes('Refriclaje')) return { icon: '❄️', color: 'from-blue-600/20 to-cyan-600/20 border-blue-500/30' }
                if (name.includes('Solar')) return { icon: '☀️', color: 'from-yellow-600/20 to-orange-600/20 border-yellow-500/30' }
                if (name.includes('Térmico') || name.includes('Calefactor')) return { icon: '🏠', color: 'from-red-600/20 to-pink-600/20 border-red-500/30' }
                if (name.includes('Eléctrica')) return { icon: '⚡', color: 'from-green-600/20 to-emerald-600/20 border-green-500/30' }
                return { icon: '🏛️', color: 'from-purple-600/20 to-blue-600/20 border-purple-500/30' }
              }
              
              const { icon, color } = getIconAndColor(program.name)
              
              return (
                <div key={program.name} className={`bg-gradient-to-br ${color} rounded-lg p-5 border hover:scale-105 transition-transform duration-200`}>
                  <div className="flex items-start gap-3 mb-3">
                    <div className="text-2xl">{icon}</div>
                    <div className="flex-1">
                      <h4 className="font-semibold text-white mb-2 text-base leading-tight">
                        {program.name}
                      </h4>
                    </div>
                  </div>
                  
                  <p className="text-sm text-white/80 mb-4 leading-relaxed">
                    {program.description}
                  </p>
                  
                  <div className="space-y-2">
                    <div className="flex items-start gap-2">
                      <span className="text-xs text-white/60 font-medium">Institución:</span>
                    </div>
                    <div className="p-3 bg-white/5 rounded-lg border border-white/10">
                      <span className="text-xs text-blue-300 font-medium">
                        {program.institution}
                      </span>
                    </div>
                    
                  </div>
                </div>
              )
            })}
          </div>
          
          {/* Información adicional sobre cómo acceder */}
          <div className="mt-6 p-4 bg-gradient-to-r from-yellow-600/20 to-orange-600/20 rounded-lg border border-yellow-500/30">
            <div className="flex items-start gap-3">
              <div className="text-2xl">📋</div>
              <div>
                <h4 className="text-sm font-semibold text-white mb-2">¿Cómo Acceder a estos Programas?</h4>
                <div className="text-xs text-white/80 space-y-2">
                  <p>• <strong>Visita ChileAtiende.gob.cl</strong> para información oficial y postulaciones</p>
                  <p>• <strong>Contacta directamente</strong> con las instituciones responsables de cada programa</p>
                  <p>• <strong>Revisa los requisitos</strong> específicos de cada programa antes de postular</p>
                  <p>• <strong>Mantente informado</strong> sobre fechas de apertura y cierre de postulaciones</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="card">
          <h3 className="text-xl font-semibold mb-4">
            Etiquetas de Eficiencia Energética
          </h3>
          <p className="text-sm text-white/80 leading-relaxed">
            Esta aplicación no sabe la clase de eficiencia de los aparatos de la lista. Está en la etiqueta de cada modelo:
            compare ahí los <strong>kWh al mes</strong> entre aparatos del mismo tamaño.
          </p>
        </section>

        {/* Información Específica por Región */}
        {profile && REGIONAL_CONTEXT[profile.region as keyof typeof REGIONAL_CONTEXT] && (
          <section className="card">
            <h2 className="text-xl font-semibold mb-6 text-white flex items-center">
              <svg className="w-6 h-6 mr-2 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              Información para {REGIONS[profile.region as keyof typeof REGIONS].name}
            </h2>
            
            {/* Contexto Regional */}
            <div className="bg-gradient-to-r from-blue-900/20 to-indigo-900/20 rounded-lg p-6 mb-6 border border-blue-500/20">
              <h3 className="text-lg font-semibold text-white mb-4">Contexto Energético Regional</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <h4 className="text-sm font-medium text-blue-300 mb-2">Clima</h4>
                  <p className="text-sm text-white/80 mb-3">
                    {REGIONAL_CONTEXT[profile.region as keyof typeof REGIONAL_CONTEXT].climate}
                  </p>
                  <h4 className="text-sm font-medium text-blue-300 mb-2">Perfil Energético</h4>
                  <p className="text-sm text-white/80">
                    {REGIONAL_CONTEXT[profile.region as keyof typeof REGIONAL_CONTEXT].energyProfile}
                  </p>
                </div>
                <div>
                  <h4 className="text-sm font-medium text-blue-300 mb-2">Desafíos Principales</h4>
                  <ul className="text-sm text-white/80 mb-3">
                    {REGIONAL_CONTEXT[profile.region as keyof typeof REGIONAL_CONTEXT].mainChallenges.map((challenge, index) => (
                      <li key={index} className="flex items-center mb-1">
                        <span className="w-2 h-2 bg-yellow-400 rounded-full mr-2 flex-shrink-0"></span>
                        {challenge}
                      </li>
                    ))}
                  </ul>
                  <h4 className="text-sm font-medium text-blue-300 mb-2">Contexto Económico</h4>
                  <p className="text-sm text-white/80">
                    {REGIONAL_CONTEXT[profile.region as keyof typeof REGIONAL_CONTEXT].economicContext}
                  </p>
                </div>
              </div>
            </div>

            {/* Recomendaciones Estacionales */}
            {SEASONAL_RECOMMENDATIONS[profile.region as keyof typeof SEASONAL_RECOMMENDATIONS] && (
              <div className="bg-gradient-to-r from-green-900/20 to-teal-900/20 rounded-lg p-6 mb-6 border border-green-500/20">
                <h3 className="text-lg font-semibold text-white mb-4">Recomendaciones Estacionales</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div className="bg-orange-900/10 rounded-lg p-4 border border-orange-500/20">
                    <h4 className="text-sm font-medium text-orange-300 mb-3 flex items-center">
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                      </svg>
                      Verano
                    </h4>
                    <ul className="text-sm text-white/80">
                      {SEASONAL_RECOMMENDATIONS[profile.region as keyof typeof SEASONAL_RECOMMENDATIONS].verano.map((rec, index) => (
                        <li key={index} className="flex items-start mb-2">
                          <span className="w-1.5 h-1.5 bg-orange-400 rounded-full mr-2 mt-2 flex-shrink-0"></span>
                          {rec}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="bg-blue-900/10 rounded-lg p-4 border border-blue-500/20">
                    <h4 className="text-sm font-medium text-blue-300 mb-3 flex items-center">
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707" />
                      </svg>
                      Invierno
                    </h4>
                    <ul className="text-sm text-white/80">
                      {SEASONAL_RECOMMENDATIONS[profile.region as keyof typeof SEASONAL_RECOMMENDATIONS].invierno.map((rec, index) => (
                        <li key={index} className="flex items-start mb-2">
                          <span className="w-1.5 h-1.5 bg-blue-400 rounded-full mr-2 mt-2 flex-shrink-0"></span>
                          {rec}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="bg-purple-900/10 rounded-lg p-4 border border-purple-500/20">
                  <h4 className="text-sm font-medium text-purple-300 mb-3">Consejos Específicos para tu Región</h4>
                  <ul className="text-sm text-white/80">
                    {SEASONAL_RECOMMENDATIONS[profile.region as keyof typeof SEASONAL_RECOMMENDATIONS].tips.map((tip, index) => (
                      <li key={index} className="flex items-start mb-2">
                        <span className="w-1.5 h-1.5 bg-purple-400 rounded-full mr-2 mt-2 flex-shrink-0"></span>
                        {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* Programas Específicos por Región */}
            {REGIONAL_PROGRAMS[profile.region as keyof typeof REGIONAL_PROGRAMS] && (
              <div className="bg-gradient-to-r from-purple-900/20 to-pink-900/20 rounded-lg p-6 mb-6 border border-purple-500/20">
                <h3 className="text-lg font-semibold text-white mb-4">Programas por consultar en tu Región</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {REGIONAL_PROGRAMS[profile.region as keyof typeof REGIONAL_PROGRAMS].map((program, index) => (
                    <div key={index} className="bg-white/5 rounded-lg p-4 border border-white/10 hover:bg-white/10 transition-colors">
                      <div className="flex items-start">
                        <svg className="w-5 h-5 text-purple-400 mr-3 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <div>
                          <p className="text-sm text-white/90 font-medium">{program}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 p-4 bg-blue-900/20 rounded-lg border border-blue-500/20">
                  <p className="text-sm text-blue-300">
                    <svg className="w-4 h-4 inline mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    No sabemos si están abiertos: consulta con el Ministerio de Energía o la Agencia de Sostenibilidad Energética.
                  </p>
                </div>
              </div>
            )}

            {/* Patrones de Consumo Regional */}
            {REGIONAL_CONSUMPTION_PATTERNS[profile.region as keyof typeof REGIONAL_CONSUMPTION_PATTERNS] && (
              <div className="bg-gradient-to-r from-teal-900/20 to-cyan-900/20 rounded-lg p-6 border border-teal-500/20">
                <h3 className="text-lg font-semibold text-white mb-4">Patrones de Consumo en tu Región</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="bg-white/5 rounded-lg p-4">
                    <h4 className="text-sm font-medium text-teal-300 mb-2">Temporada Pico</h4>
                    <p className="text-lg font-semibold text-white capitalize">
                      {REGIONAL_CONSUMPTION_PATTERNS[profile.region as keyof typeof REGIONAL_CONSUMPTION_PATTERNS].peakSeason}
                    </p>
                  </div>
                  <div className="bg-white/5 rounded-lg p-4">
                    <h4 className="text-sm font-medium text-teal-300 mb-2">Meses Críticos</h4>
                    <p className="text-sm text-white/80">
                      {REGIONAL_CONSUMPTION_PATTERNS[profile.region as keyof typeof REGIONAL_CONSUMPTION_PATTERNS].challengeMonths.join(', ')}
                    </p>
                  </div>
                  <div className="bg-white/5 rounded-lg p-4">
                    <h4 className="text-sm font-medium text-teal-300 mb-2">Hora Pico</h4>
                    <p className="text-sm text-white/80">
                      {REGIONAL_CONSUMPTION_PATTERNS[profile.region as keyof typeof REGIONAL_CONSUMPTION_PATTERNS].tipicalHour}
                    </p>
                  </div>
                </div>
                <div className="mt-4">
                  <h4 className="text-sm font-medium text-teal-300 mb-3">Principales Usos de Energía</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {REGIONAL_CONSUMPTION_PATTERNS[profile.region as keyof typeof REGIONAL_CONSUMPTION_PATTERNS].mainUses.map((use, index) => (
                      <div key={index} className="flex items-center bg-white/3 rounded-lg p-3">
                        <div className={`w-3 h-3 rounded-full mr-3 ${
                          index === 0 ? 'bg-red-400' : 
                          index === 1 ? 'bg-orange-400' : 
                          index === 2 ? 'bg-yellow-400' : 'bg-green-400'
                        }`}></div>
                        <p className="text-sm text-white/80">{use}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

      </main>
    </div>
  )
} 