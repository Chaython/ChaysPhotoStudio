// Pure CSV image/style slot mappings (parity line 54 — "image/style
// mappings"). Resolves which CSV column feeds which design slot (image or
// style), validating the mapping against the table's columns and producing
// per-row resolved values. Pure data; no canvas.
import type { MergeRow, MergeTable } from './design-merge'

export type MergeSlotKind = 'image' | 'style'

export interface MergeSlotMapping {
  /** Design slot name (e.g. "hero-image", "brand-font"). */
  slot: string
  /** CSV column that feeds the slot. */
  column: string
  kind: MergeSlotKind
}

export interface ResolvedSlot {
  slot: string
  kind: MergeSlotKind
  value: string
}

/** Resolve slot mappings against `table`: one resolved array per row in
 *  mapping order. Null when the table has no rows, a mapping references an
 *  unknown column, or a slot name is duplicated. */
export function resolveSlotMappings(
  table: MergeTable, mappings: readonly MergeSlotMapping[],
): ResolvedSlot[][] | null {
  if (table.rows.length === 0) return null
  const seen = new Set<string>()
  for (const m of mappings) {
    if (seen.has(m.slot)) return null
    seen.add(m.slot)
    if (!table.columns.includes(m.column)) return null
  }
  return table.rows.map(row => mappings.map(m => ({
    slot: m.slot, kind: m.kind, value: row[m.column] ?? '',
  })))
}
