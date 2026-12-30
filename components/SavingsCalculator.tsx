'use client'

import { useState } from 'react'
import { formatCurrencyCLP, formatNumber } from '@/lib/format'

interface SavingsCalculatorProps {
  currentMonthlyKwh: number
  costPerKwh: number
}

export default function SavingsCalculator({ currentMonthlyKwh, costPerKwh }: SavingsCalculatorProps) {
  const [savingsPercentage, setSavingsPercentage] = useState(20)
  
  const potentialSavings = {
    kwh: currentMonthlyKwh * (savingsPercentage / 100),
    monthly: (currentMonthlyKwh * (savingsPercentage / 100)) * costPerKwh,
    annual: (currentMonthlyKwh * (savingsPercentage / 100)) * costPerKwh * 12,
  }
  
  return (
    <div className="card">
      <h3 className="text-lg font-semibold mb-4">Calculadora de Ahorro Potencial</h3>
      
      <div className="space-y-6">
        <div>
          <label className="block text-sm font-medium text-white/90 mb-3">
            Porcentaje de ahorro objetivo: <span className="text-brand">{savingsPercentage}%</span>
          </label>
          <input
            type="range"
            min="5"
            max="50"
            step="5"
            value={savingsPercentage}
            onChange={(e) => setSavingsPercentage(Number(e.target.value))}
            className="w-full h-2 bg-white/20 rounded-lg appearance-none cursor-pointer slider"
            style={{
              background: `linear-gradient(to right, #0ea5e9 0%, #0ea5e9 ${savingsPercentage * 2}%, rgba(255,255,255,0.2) ${savingsPercentage * 2}%, rgba(255,255,255,0.2) 100%)`
            }}
          />
          <div className="flex justify-between text-xs text-white/60 mt-2">
            <span>5%</span>
            <span>25%</span>
            <span>50%</span>
          </div>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-3 bg-white/5 rounded-lg">
            <div className="text-xs text-white/70 mb-1">Ahorro mensual</div>
            <div className="text-xl font-bold text-success">
              {formatCurrencyCLP(potentialSavings.monthly)}
            </div>
            <div className="text-xs text-white/60">
              {formatNumber(potentialSavings.kwh)} kWh
            </div>
          </div>
          
          <div className="p-3 bg-white/5 rounded-lg">
            <div className="text-xs text-white/70 mb-1">Ahorro anual</div>
            <div className="text-xl font-bold text-success">
              {formatCurrencyCLP(potentialSavings.annual)}
            </div>
            <div className="text-xs text-white/60">
              {formatNumber(potentialSavings.kwh * 12)} kWh
            </div>
          </div>
          
          <div className="p-3 bg-white/5 rounded-lg">
            <div className="text-xs text-white/70 mb-1">En 5 años</div>
            <div className="text-xl font-bold text-success">
              {formatCurrencyCLP(potentialSavings.annual * 5)}
            </div>
            <div className="text-xs text-white/60">
              Ahorro acumulado
            </div>
          </div>
        </div>
        
        <p className="text-xs text-white/70">
          Es lo que ahorraría si llega a ese porcentaje. No dice cuánto baja con cada medida: eso depende de sus aparatos y de cuánto los usa.
        </p>
      </div>
    </div>
  )
}
