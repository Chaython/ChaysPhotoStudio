'use client'
// Compact HSV color picker for the toolbar fill/stroke swatches: SV square,
// hue slider, H/S/V numeric readouts and a hex field. Mirrors the Color panel's
// picker (utils/canvas rgbToHsv/hsvToRgb) so the fill/stroke popovers gain the
// same HSV color space the Color panel already offers.
import { useEffect, useRef, useState } from 'react'
import { rgbToHex, hexToRgb, rgbToHsv, hsvToRgb } from '../../utils/canvas'
import { Input } from '@/components/ui/input'

const HEX_RE = /^#[0-9a-fA-F]{6}$/

export function HsvColorPicker({ value, onChange, label }: { value: string; onChange: (hex: string) => void; label: string }) {
  const [hex, setHex] = useState(value)
  // keep the hex field in sync with external color changes (eyedropper, menus…)
  useEffect(() => { if (value.toLowerCase() !== hex.toLowerCase()) setHex(value) }, [value]) // eslint-disable-line react-hooks/set-state-in-effect
  const [r, g, b] = hexToRgb(hex)
  const [h, s, v] = rgbToHsv(r, g, b)
  const apply = (hx: string) => { setHex(hx); if (HEX_RE.test(hx)) onChange(hx) }
  const commit = (hh: number, ss: number, vv: number) => {
    const [nr, ng, nb] = hsvToRgb(hh, ss, vv)
    apply(rgbToHex(nr, ng, nb))
  }
  const svRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const pickSv = (e: { clientX: number; clientY: number }) => {
    const el = svRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const sx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    const sy = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height))
    commit(h, sx * 100, (1 - sy) * 100)
  }
  const [pr, pg, pb] = hsvToRgb(h, 100, 100)
  const pureHue = rgbToHex(pr, pg, pb)
  return (
    <div className="flex w-44 flex-col gap-2" aria-label={label}>
      <div
        ref={svRef}
        className="relative h-28 rounded cursor-crosshair border overflow-hidden touch-none"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${pureHue})` }}
        onPointerDown={e => { dragging.current = true; pickSv(e) }}
        onPointerMove={e => { if (dragging.current) pickSv(e) }}
        onPointerUp={() => { dragging.current = false }}
        onPointerCancel={() => { dragging.current = false }}
      >
        <div className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full border-2 border-white shadow pointer-events-none" style={{ left: `${s}%`, top: `${100 - v}%` }} />
      </div>
      <input
        type="range" min={0} max={360} value={h}
        onChange={e => commit(Number(e.target.value), s, v)}
        className="w-full h-3 rounded appearance-none cursor-pointer"
        style={{ background: 'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)' }}
        aria-label="Hue"
      />
      <div className="grid grid-cols-3 gap-1">
        {([['H', Math.round(h), 360], ['S', Math.round(s), 100], ['V', Math.round(v), 100]] as const).map(([lab, val, max]) => (
          <div key={lab} className="flex items-center gap-1">
            <span className="text-[10px] text-muted-foreground">{lab}</span>
            <Input
              type="number" min={0} max={max} value={val}
              onChange={e => {
                const n = Number(e.target.value)
                if (Number.isNaN(n)) return
                commit(lab === 'H' ? n : h, lab === 'S' ? n : s, lab === 'V' ? n : v)
              }}
              className="h-5 text-[10px] font-mono px-1" aria-label={lab}
            />
          </div>
        ))}
      </div>
      <Input value={hex} onChange={e => apply(e.target.value)} className="h-6 text-[11px] font-mono" aria-label="Hex color" />
    </div>
  )
}
