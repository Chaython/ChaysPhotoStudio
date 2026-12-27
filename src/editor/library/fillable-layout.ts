// Pure dynamic fillable layouts (parity line 43 — "dynamic fillable
// layouts"). A layout is a set of named fillable regions; filling resolves
// each region's value from a data record, applying per-region fallbacks and
// reporting regions left unfilled. Pure data; no canvas.

export type FillableRegionKind = 'text' | 'image' | 'style'

export interface FillableRegion {
  name: string
  kind: FillableRegionKind
  /** Value used when the data record lacks the region; absent = report missing. */
  fallback?: string
}

export interface FillableLayout { regions: FillableRegion[] }

export interface FilledLayout {
  values: Record<string, string>
  missing: string[]
}

/** Fill `layout` from `data`: each region takes its data value (non-empty),
 *  else its fallback, else is reported missing. Regions with duplicate
 *  names are rejected (null). */
export function fillLayout(layout: FillableLayout, data: Record<string, string | undefined>): FilledLayout | null {
  const seen = new Set<string>()
  for (const r of layout.regions) {
    if (seen.has(r.name)) return null
    seen.add(r.name)
  }
  const values: Record<string, string> = {}
  const missing: string[] = []
  for (const r of layout.regions) {
    const v = data[r.name]
    if (v !== undefined && v !== '') values[r.name] = v
    else if (r.fallback !== undefined) values[r.name] = r.fallback
    else missing.push(r.name)
  }
  return { values, missing }
}
