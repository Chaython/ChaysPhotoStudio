'use client'

import { useMemo, useState } from 'react'
import { BookmarkPlus, Copy, Crosshair, Download, Info, Ruler, Save, Trash2 } from 'lucide-react'
import { engine } from '../../engine/engine'
import { useEditorStore } from '../../store'
import { openPrompt } from '../dialogs/prompt-dialog'
import { readColor } from '../../tools/color-readout'
import { refreshMeasurementReadout, saveCurrentMeasurement } from '../../tools/measure'
import {
  allMeasurementScalePresets, deleteMeasurementScalePreset, loadMeasurementScalePresets,
  matchingMeasurementScalePreset, saveMeasurementScalePreset, type MeasurementScalePreset, type MeasurementUnit,
} from '../../tools/measure-scale-presets'
import { formatSamplerCsv } from '../../tools/sampler-report'

function measurementValue(totalPx: number, unit: string, pixelsPerUnit: number) {
  return unit === 'px' ? `${totalPx.toFixed(1)} px` : `${(totalPx / Math.max(.001, pixelsPerUnit)).toFixed(3)} ${unit}`
}

function downloadCsv(name: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function exportMeasurementsCsv() {
  const doc = engine.activeDoc
  const list = doc?.measurements ?? []
  if (!doc || !list.length) return
  const rows = [
    ['Name', 'Segments', 'Length px', 'Unit', 'Pixels per unit', 'Calibrated length', 'Created'],
    ...list.map(m => [
      m.name,
      String(m.segments.length),
      m.totalLengthPx.toFixed(4),
      m.unit,
      m.pixelsPerUnit.toFixed(6),
      (m.unit === 'px' ? m.totalLengthPx : m.totalLengthPx / Math.max(.001, m.pixelsPerUnit)).toFixed(6),
      new Date(m.createdAt).toISOString(),
    ]),
  ]
  const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n')
  downloadCsv(`${doc.name.replace(/\.[^.]+$/, '') || 'measurements'}-measurements.csv`, csv)
}

export function InfoPanel() {
  const tick = useEditorStore(s => s.renderTick)
  const opts = useEditorStore(s => s.toolOptions['color-sampler'] ?? {})
  const measureOpts = useEditorStore(s => s.toolOptions['measure'] ?? {})
  const setOpt = useEditorStore(s => s.setToolOption)
  const setTool = useEditorStore(s => s.setTool)
  const [customScalePresets, setCustomScalePresets] = useState(() => loadMeasurementScalePresets())
  const [selectedScaleId, setSelectedScaleId] = useState<string | null>(null)
  void tick

  const doc = engine.activeDoc
  const samplers = doc?.colorSamplers ?? []
  const measurements = doc?.measurements ?? []
  const scope = opts.sample === 'layer' ? 'layer' : 'composite'
  const sampleSize = Math.max(1, Number(opts.radius) || 1)
  const radius = Math.max(0, Math.floor((sampleSize - 1) / 2))
  const measureUnit = (measureOpts.unit === 'mm' || measureOpts.unit === 'cm' || measureOpts.unit === 'in'
    ? measureOpts.unit : 'px') as MeasurementUnit
  const measureUsesDocResolution = measureOpts.useDocResolution !== false
  const measurePixelsPerUnit = Math.max(.001, Number(measureOpts.pixelsPerUnit) || 1)
  const scalePresets = useMemo(() => allMeasurementScalePresets(customScalePresets), [customScalePresets])
  const scaleValues = { unit: measureUnit, useDocResolution: measureUsesDocResolution, pixelsPerUnit: measurePixelsPerUnit }
  const selectedScale = scalePresets.find(p => p.id === selectedScaleId)
  const matchingScalePreset = selectedScale && matchingMeasurementScalePreset([selectedScale], scaleValues)
    ? selectedScale : matchingMeasurementScalePreset(scalePresets, scaleValues)
  const scaleSummary = measureUnit === 'px'
    ? 'Pixel scale · 1 px = 1 px'
    : measureUsesDocResolution
      ? `Document resolution · ${Math.round((doc?.resolutionPpi ?? 72) * 100) / 100} PPI · ${measureUnit}`
      : `Custom scale · ${measurePixelsPerUnit.toFixed(4)} px / ${measureUnit}`

  const applyScalePreset = (preset: MeasurementScalePreset) => {
    setSelectedScaleId(preset.id)
    setOpt('measure', 'unit', preset.unit)
    setOpt('measure', 'useDocResolution', preset.useDocResolution)
    setOpt('measure', 'pixelsPerUnit', preset.pixelsPerUnit)
    refreshMeasurementReadout()
  }

  const saveScalePreset = async () => {
    const name = (await openPrompt({ title: 'Save Scale Preset', label: 'Measurement scale preset name:', value: `Scale ${customScalePresets.length + 1}` }))?.trim()
    if (!name) return
    const saved = saveMeasurementScalePreset(name, scaleValues)
    setCustomScalePresets(saved)
    const match = saved.find(p => p.name.toLocaleLowerCase() === name.slice(0, 80).toLocaleLowerCase())
    if (match) setSelectedScaleId(match.id)
  }

  const deleteScalePreset = () => {
    if (!matchingScalePreset || matchingScalePreset.builtin) return
    setCustomScalePresets(deleteMeasurementScalePreset(matchingScalePreset.id))
    setSelectedScaleId(null)
  }

  const rows = useMemo(() => samplers.map((p, index) => {
    const hex = engine.sampleColor(p.x, p.y, scope, radius)
    return { p, index, value: hex === null ? null : readColor(hex) }
  }), [tick, scope, radius, samplers.length, doc?.id])

  const exportSamplersCsv = () => {
    const active = engine.activeDoc
    if (!active?.colorSamplers?.length) return
    const csv = formatSamplerCsv(active.colorSamplers.map(p => ({
      x: p.x, y: p.y, hex: engine.sampleColor(p.x, p.y, scope, radius),
    })), scope, sampleSize)
    downloadCsv(`${active.name.replace(/\.[^.]+$/, '') || 'image'}-color-samplers.csv`, csv)
  }

  const copyHex = async (hex: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(hex)
      useEditorStore.getState().pushToast('Sample HEX copied', 'success')
    } catch {
      useEditorStore.getState().pushToast('Cannot copy color: clipboard permission denied or unavailable', 'error')
    }
  }

  return (
    <div className="h-full min-h-0 flex flex-col text-xs" aria-label="Info panel">
      <div className="p-2 border-b border-border flex items-center gap-2">
        <Info size={13} />
        <span className="font-medium">Info / Color Samplers</span>
        <span className="flex-1" />
        <button
          className="h-7 px-2 rounded border border-border hover:bg-accent disabled:opacity-40 flex items-center gap-1"
          disabled={!samplers.length}
          onClick={exportSamplersCsv}
          title="Export sampler coordinates and color readouts to CSV"
        >
          <Download size={12} /> CSV
        </button>
        <button
          className="h-7 px-2 rounded border border-border hover:bg-accent flex items-center gap-1"
          onClick={() => setTool('color-sampler')}
          title="Activate Color Sampler"
        >
          <Crosshair size={12} /> Sample
        </button>
      </div>

      <div className="p-2 border-b border-border grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-muted-foreground">
          Source
          <select
            className="h-7 rounded border border-border bg-background px-1 text-foreground"
            value={scope}
            onChange={e => setOpt('color-sampler', 'sample', e.target.value)}
          >
            <option value="composite">All Layers</option>
            <option value="layer">Current Layer</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-muted-foreground">
          Sample
          <select
            className="h-7 rounded border border-border bg-background px-1 text-foreground"
            value={sampleSize}
            onChange={e => setOpt('color-sampler', 'radius', Number(e.target.value))}
          >
            {[1, 3, 5, 7, 11].map(n => <option key={n} value={n}>{n === 1 ? 'Point' : `${n} × ${n}`}</option>)}
          </select>
        </label>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {rows.map(({ p, index, value }) => {
          const rgb = value?.rgb
          const hsl = value?.hsl
          const lab = value?.lab
          const cmyk = value?.cmyk
          return (
            <div key={p.id} className="p-2 border-b border-border/50">
              <div className="flex items-center gap-2 mb-1.5">
                <div
                  className="w-7 h-7 rounded border border-border shrink-0"
                  style={{
                    backgroundColor: value?.hex ?? 'transparent',
                    backgroundImage: value ? undefined : 'repeating-conic-gradient(#777 0% 25%, #eee 0% 50%)',
                    backgroundSize: value ? undefined : '10px 10px',
                  }}
                  title={value?.hex ?? 'Transparent: no sampled color'}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">#{index + 1} <span className="font-mono">{value?.hex ?? 'Transparent'}</span></div>
                  <div className="text-[10px] text-muted-foreground tabular-nums">
                    X {p.x.toFixed(1)} · Y {p.y.toFixed(1)}
                  </div>
                </div>
                <button
                  className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40"
                  onClick={() => { if (value) void copyHex(value.hex) }}
                  disabled={!value}
                  title={value ? 'Copy HEX color' : 'No color to copy'}
                  aria-label={`Copy sampler ${index + 1} HEX`}
                >
                  <Copy size={12} />
                </button>
                <button
                  className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  onClick={() => engine.removeColorSampler(p.id)}
                  title="Remove sampler"
                >
                  <Trash2 size={12} />
                </button>
              </div>
              <div className="flex items-center gap-2 mt-1.5 mb-2">
                {(['x', 'y'] as const).map(axis => (
                  <label key={axis} className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                    {axis.toUpperCase()}
                    <input
                      key={`${p.id}-${axis}-${p[axis]}`}
                      type="number"
                      min={0}
                      max={axis === 'x' ? Math.max(0, (doc?.width ?? 1) - 1) : Math.max(0, (doc?.height ?? 1) - 1)}
                      step={0.1}
                      defaultValue={p[axis].toFixed(1)}
                      className="h-6 w-[74px] rounded border border-border bg-background px-1 text-foreground tabular-nums"
                      aria-label={`Sampler ${index + 1} ${axis.toUpperCase()} coordinate`}
                      onKeyDown={e => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                        if (e.key === 'Escape') {
                          e.currentTarget.value = p[axis].toFixed(1)
                          e.currentTarget.blur()
                        }
                      }}
                      onBlur={e => {
                        const raw = e.currentTarget.value.trim()
                        const input = Number(raw)
                        if (!raw || !Number.isFinite(input)) {
                          e.currentTarget.value = p[axis].toFixed(1)
                          return
                        }
                        const limit = Math.max(0, ((axis === 'x' ? doc?.width : doc?.height) ?? 1) - 1)
                        const next = Math.max(0, Math.min(limit, Math.round(input * 10) / 10))
                        engine.moveColorSampler(p.id, axis === 'x' ? next : p.x, axis === 'y' ? next : p.y)
                        e.currentTarget.value = next.toFixed(1)
                      }}
                    />
                  </label>
                ))}
              </div>
              {value && rgb && hsl && lab && cmyk ? (
                <div className="grid grid-cols-[38px_1fr] gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums">
                  <span className="text-muted-foreground">RGB</span><span>{rgb.join(', ')}</span>
                  <span className="text-muted-foreground">HSL</span><span>{Math.round(hsl[0])}°, {Math.round(hsl[1])}%, {Math.round(hsl[2])}%</span>
                  <span className="text-muted-foreground">Lab</span><span>{lab.map(n => n.toFixed(1)).join(', ')}</span>
                  <span className="text-muted-foreground">CMYK</span><span>{cmyk.map(n => Math.round(n) + '%').join(', ')}</span>
                  <span className="text-muted-foreground">Ink</span><span>{Math.round(value.totalInk)}%</span>
                </div>
              ) : (
                <p className="text-[10px] text-muted-foreground">No sampled color (transparent or empty layer).</p>
              )}
            </div>
          )
        })}
        {!rows.length && (
          <div className="p-5 text-center text-muted-foreground text-[11px] leading-relaxed">
            Select the Color Sampler tool and click the image to add persistent sample points.
            <br />Alt/Option-click a point to remove it.
          </div>
        )}
      </div>

      {!!rows.length && (
        <div className="p-2 border-t border-border">
          <button
            className="w-full h-7 rounded border border-border hover:bg-destructive/10 hover:text-destructive flex items-center justify-center gap-1"
            onClick={() => engine.clearColorSamplers()}
          >
            <Trash2 size={12} /> Clear all samplers
          </button>
        </div>
      )}

      <div className="border-t border-border">
        <div className="p-2 flex items-center gap-2">
          <Ruler size={13} />
          <span className="font-medium">Measurements</span>
          <span className="flex-1" />
          <button
            className="h-7 px-2 rounded border border-border hover:bg-accent flex items-center gap-1"
            onClick={async () => {
              const name = (await openPrompt({ title: 'Save Measurement', label: 'Measurement name:', value: `Measurement ${measurements.length + 1}` }))?.trim()
              if (name !== undefined) saveCurrentMeasurement(name || undefined)
            }}
            title="Save the current Ruler measurement"
          >
            <Save size={12} /> Save
          </button>
          <button
            className="h-7 px-2 rounded border border-border hover:bg-accent disabled:opacity-40 flex items-center gap-1"
            disabled={!measurements.length}
            onClick={exportMeasurementsCsv}
            title="Export measurement log as CSV"
          >
            <Download size={12} /> CSV
          </button>
        </div>

        <div className="p-2 border-t border-border/60 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <select
              value={matchingScalePreset?.id ?? ''}
              onChange={e => {
                const preset = scalePresets.find(p => p.id === e.target.value)
                if (preset) applyScalePreset(preset)
                else setSelectedScaleId(null)
              }}
              className="min-w-0 flex-1 h-7 rounded border border-border bg-background px-1.5 text-[10px]"
              aria-label="Measurement scale preset"
            >
              <option value="">Current / custom scale</option>
              <optgroup label="Built-in">
                {scalePresets.filter(p => p.builtin).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </optgroup>
              {!!customScalePresets.length && (
                <optgroup label="Saved">
                  {customScalePresets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </optgroup>
              )}
            </select>
            <button
              className="h-7 px-2 rounded border border-border hover:bg-accent flex items-center gap-1 text-[10px]"
              onClick={saveScalePreset}
              title="Save current measurement scale as a named preset"
            >
              <BookmarkPlus size={11} /> Scale
            </button>
            <button
              className="h-7 w-7 rounded border border-border hover:bg-destructive/10 hover:text-destructive grid place-items-center disabled:opacity-35"
              disabled={!matchingScalePreset || !!matchingScalePreset.builtin}
              onClick={deleteScalePreset}
              title="Delete selected custom scale preset"
              aria-label="Delete measurement scale preset"
            >
              <Trash2 size={11} />
            </button>
          </div>
          <div className="text-[9px] text-muted-foreground tabular-nums">
            {scaleSummary}
          </div>
        </div>

        <div className="max-h-48 overflow-auto border-t border-border/60">
          {!measurements.length ? (
            <div className="p-3 text-[10px] leading-relaxed text-muted-foreground">
              Use the Ruler tool, then click Save to keep measurements with the project.
            </div>
          ) : measurements.map((m, index) => (
            <div key={m.id} className="flex items-start gap-2 border-b border-border/50 p-2 last:border-b-0">
              <div className="min-w-0 flex-1">
                <button
                  className="block max-w-full truncate text-left font-medium hover:underline"
                  title="Double-click to rename"
                  onDoubleClick={async () => {
                    const next = (await openPrompt({ title: 'Rename Measurement', label: 'Measurement name:', value: m.name }))?.trim()
                    if (next) engine.renameMeasurement(m.id, next)
                  }}
                >
                  {index + 1}. {m.name}
                </button>
                <div className="text-[10px] text-muted-foreground tabular-nums">
                  {m.segments.length} segment{m.segments.length === 1 ? '' : 's'} · {measurementValue(m.totalLengthPx, m.unit, m.pixelsPerUnit)}
                </div>
                <div className="text-[9px] text-muted-foreground/80 tabular-nums">
                  {m.totalLengthPx.toFixed(1)} px · {m.pixelsPerUnit.toFixed(3)} px/{m.unit}
                </div>
              </div>
              <button
                className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                onClick={() => engine.removeMeasurement(m.id)}
                title="Remove measurement"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>

        {!!measurements.length && (
          <div className="p-2 border-t border-border/60">
            <button
              className="w-full h-7 rounded border border-border hover:bg-destructive/10 hover:text-destructive flex items-center justify-center gap-1"
              onClick={() => engine.clearMeasurements()}
            >
              <Trash2 size={12} /> Clear measurements
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
