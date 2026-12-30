'use client'

import { useEffect, useState } from 'react'
import { readNumber } from '@/lib/energy'

interface NumberFieldProps {
  value: number
  min: number
  max: number
  label: string
  className?: string
  onChange: (value: number) => void
}

/** Deja escribir libremente («0,5» pasa por «0») y avisa solo cuando el número sirve. */
export default function NumberField({ value, min, max, label, className = 'input', onChange }: NumberFieldProps) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    setText((current) => (readNumber(current, min, max) === value ? current : String(value)))
  }, [value, min, max])
  return (
    <input
      className={className}
      inputMode="decimal"
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const read = readNumber(e.target.value, min, max)
        if (read !== null) onChange(read)
      }}
      onBlur={() => setText(String(value))}
    />
  )
}
