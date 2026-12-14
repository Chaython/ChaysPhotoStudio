'use client'
import * as React from 'react'
import { useEffect, useRef, useState } from 'react'
import { traceShapePath } from '../../engine/shape-path'
import { ctx2d } from '../../utils/canvas'
import type { ShapeSpec } from '../../types'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

/** One entry in a shape gallery: a label plus the ShapeSpec the renderer draws. */
export interface ShapeItem {
  id: string
  label: string
  shape: ShapeSpec['shape']
  sides?: number
  starInset?: number
  radius?: number
}

export interface ShapePickerProps {
  /** One entry per shape to show in the gallery. */
  items: ShapeItem[]
  /** Currently selected shape id. */
  value: string
  /** Called with the id of the picked shape. */
  onChange: (value: string) => void
  /** Fill colour used for filled shape previews. Defaults to the tool's default fill. */
  fill?: string
  /** Stroke colour used for line / curve previews. Defaults to the fill colour. */
  stroke?: string | null
  /** Preview canvas size in px. */
  size?: number
  /** Accessible label for the trigger button. */
  title?: string
}

const DEFAULT_SIZE = 34

function shapePreviewSpec(item: ShapeItem, size: number, fill: string, stroke: string | null): ShapeSpec {
  const isLine = item.shape === 'line' || item.shape === 'curve'
  return {
    x: 0,
    y: 0,
    w: size,
    h: size,
    radius: item.radius ?? 0,
    fill: isLine ? null : fill,
    stroke: isLine ? (stroke ?? fill) : null,
    strokeWidth: 3,
    sides: item.sides ?? 5,
    starInset: item.starInset ?? 45,
    ...item, // id/label ride along; shape/sides/starInset/radius win over the defaults above
  } as ShapeSpec
}

/** Renders a shape preview with the exact same geometry the renderer uses (traceShapePath). */
function ShapePreview({ item, fill, stroke, size }: { item: ShapeItem; fill: string; stroke: string | null; size: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = ctx2d(canvas)
    ctx.clearRect(0, 0, size, size)
    const spec = shapePreviewSpec(item, size, fill, stroke)
    ctx.save()
    traceShapePath(ctx, spec)
    if (spec.fill) { ctx.fillStyle = spec.fill; ctx.fill() }
    if (spec.stroke) { ctx.strokeStyle = spec.stroke; ctx.lineWidth = 3; ctx.stroke() }
    ctx.restore()
  }, [item, fill, stroke, size])
  return <canvas ref={canvasRef} width={size} height={size} style={{ width: size, height: size }} aria-hidden="true" />
}

/** Visual shape picker: a grid of canvas previews, one per shape, in a popover. */
export function ShapePicker({
  items,
  value,
  onChange,
  fill = '#e8a33d',
  stroke = null,
  size = DEFAULT_SIZE,
  title,
}: ShapePickerProps) {
  const [open, setOpen] = useState(false)
  const current = items.find(i => i.id === value) ?? items[0]

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 shrink-0 h-7 rounded border border-border px-1.5 text-left hover:bg-accent"
          aria-label={title ? title + ': ' + (current?.label ?? '') : 'Shape: ' + (current?.label ?? '')}
          title={current ? current.label + ' shape' : ''}
        >
          <ShapePreview item={current} fill={fill} stroke={stroke} size={20} />
          <span className="text-[10px] font-medium truncate w-24" title={current?.label ?? ''}>
            {current?.label}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" className="p-1">
        <div className="grid grid-cols-6 gap-1">
          {items.map(item => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={value === item.id}
              onClick={() => {
                onChange(item.id)
                setOpen(false)
              }}
              className={cn(
                'flex flex-col items-center gap-1 rounded border border-transparent px-1 py-1.5 text-[10px] hover:bg-accent',
                value === item.id && 'border-primary bg-primary/50'
              )}
            >
              <ShapePreview item={item} fill={fill} stroke={stroke} size={size} />
              <span className="truncate w-full" title={item.label}>{item.label}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
