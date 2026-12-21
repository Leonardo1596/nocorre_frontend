"use client"

import * as React from "react"
import * as SliderPrimitive from "@radix-ui/react-slider"

import { cn } from "@/lib/utils"

interface DualThresholdSliderProps {
  min: number
  max: number
  step: number
  values: [number, number]
  onValueChange: (values: [number, number]) => void
  formatValue: (value: number) => string
}

export function DualThresholdSlider({
  min,
  max,
  step,
  values,
  onValueChange,
  formatValue,
}: DualThresholdSliderProps) {
  const redPosition = ((values[0] - min) / (max - min)) * 100
  const greenPosition = ((values[1] - min) / (max - min)) * 100

  return (
    <div className="space-y-2 pt-1">
      <div className="relative h-8 px-2">
        <div className="absolute inset-x-2 top-3 h-2 overflow-hidden rounded-full bg-secondary">
          <div className="absolute inset-y-0 left-0 bg-red-500" style={{ width: `${redPosition}%` }} />
          <div
            className="absolute inset-y-0 bg-amber-400"
            style={{ left: `${redPosition}%`, width: `${greenPosition - redPosition}%` }}
          />
          <div
            className="absolute inset-y-0 right-0 bg-emerald-500"
            style={{ left: `${greenPosition}%` }}
          />
        </div>
        <SliderPrimitive.Root
          min={min}
          max={max}
          step={step}
          minStepsBetweenThumbs={1}
          value={values}
          onValueChange={(next) => onValueChange([next[0], next[1]])}
          className="absolute inset-x-0 top-0 z-10 flex h-8 w-full touch-none select-none items-center"
          aria-label="Limites do semáforo de ganhos"
        >
          <SliderPrimitive.Track className="relative h-8 w-full grow bg-transparent">
            <SliderPrimitive.Range className="absolute h-full bg-transparent" />
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb className={cn("block h-5 w-5 rounded-full border-[3px] border-background bg-red-500 shadow-md ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2")} />
          <SliderPrimitive.Thumb className="block h-5 w-5 rounded-full border-[3px] border-background bg-emerald-500 shadow-md ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2" />
        </SliderPrimitive.Root>
      </div>
      <div className="flex items-center justify-between text-[0.65rem] font-semibold tabular-nums">
        <span className="text-red-400">Vermelho até {formatValue(values[0])}</span>
        <span className="text-emerald-400">Verde a partir de {formatValue(values[1])}</span>
      </div>
    </div>
  )
}
