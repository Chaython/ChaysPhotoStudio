// Pure Fireworks-style multi-page/state/slice output plan (parity row 107 —
// the "Fireworks multi-page/state/slice output remains" gap). Normalizes
// pages -> states -> slices into a validated output plan: names must be
// non-empty, bounds finite and non-negative, formats/quality within range,
// and cap limits enforced; malformed input is rejected before export. Pure
// data; no canvas.
import type { OptimizeFormat } from '../fireworks-optimize'

export const MAX_FIREWORKS_PAGES = 64
export const MAX_FIREWORKS_STATES = 32
export const MAX_FIREWORKS_SLICES = 64

const FORMATS: readonly OptimizeFormat[] = ['jpeg', 'png', 'gif', 'webp']

export interface FireworksSlice {
  name: string
  x: number; y: number; width: number; height: number
  format: OptimizeFormat
  quality: number
}
export interface FireworksState { name: string; slices: FireworksSlice[] }
export interface FireworksPage { name: string; states: FireworksState[] }
export interface FireworksOutputPlan { pages: FireworksPage[] }

export interface FireworksOutputSummary { pageCount: number; stateCount: number; sliceCount: number }

/** Normalize and validate a Fireworks-style page/state/slice tree; null on
 *  any malformed entry or cap breach. */
export function buildFireworksOutputPlan(pages: unknown): FireworksOutputPlan | null {
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_FIREWORKS_PAGES) return null
  const outPages: FireworksPage[] = []
  for (const rawPage of pages) {
    if (!rawPage || typeof rawPage !== 'object') return null
    const page = rawPage as { name?: unknown; states?: unknown }
    if (typeof page.name !== 'string' || page.name.trim() === '') return null
    if (!Array.isArray(page.states) || page.states.length === 0 || page.states.length > MAX_FIREWORKS_STATES) return null
    const outStates: FireworksState[] = []
    for (const rawState of page.states) {
      if (!rawState || typeof rawState !== 'object') return null
      const state = rawState as { name?: unknown; slices?: unknown }
      if (typeof state.name !== 'string' || state.name.trim() === '') return null
      if (!Array.isArray(state.slices) || state.slices.length === 0 || state.slices.length > MAX_FIREWORKS_SLICES) return null
      const outSlices: FireworksSlice[] = []
      for (const rawSlice of state.slices) {
        if (!rawSlice || typeof rawSlice !== 'object') return null
        const s = rawSlice as { name?: unknown; x?: unknown; y?: unknown; width?: unknown; height?: unknown; format?: unknown; quality?: unknown }
        if (typeof s.name !== 'string' || s.name.trim() === '') return null
        if (typeof s.x !== 'number' || typeof s.y !== 'number' || typeof s.width !== 'number' || typeof s.height !== 'number') return null
        if (!(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.width) && Number.isFinite(s.height) && s.x >= 0 && s.y >= 0 && s.width >= 0 && s.height >= 0)) return null
        if (typeof s.format !== 'string' || !FORMATS.includes(s.format as OptimizeFormat)) return null
        if (typeof s.quality !== 'number' || !Number.isInteger(s.quality) || s.quality < 1 || s.quality > 100) return null
        outSlices.push({ name: s.name.trim(), x: s.x, y: s.y, width: s.width, height: s.height, format: s.format as OptimizeFormat, quality: s.quality })
      }
      outStates.push({ name: state.name.trim(), slices: outSlices })
    }
    outPages.push({ name: page.name.trim(), states: outStates })
  }
  return { pages: outPages }
}

/** Summary counts for panel display. */
export function fireworksOutputSummary(plan: FireworksOutputPlan): FireworksOutputSummary {
  let stateCount = 0, sliceCount = 0
  for (const page of plan.pages) {
    stateCount += page.states.length
    for (const state of page.states) sliceCount += state.slices.length
  }
  return { pageCount: plan.pages.length, stateCount, sliceCount }
}
