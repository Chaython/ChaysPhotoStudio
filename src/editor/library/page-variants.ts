// Pure automatic page-variant generation (parity line 54 — "automatic page
// variants"). Builds one variant document per CSV row: placeholder text is
// substituted per row and each variant gets a stable name (from a name
// column when present, else "Variant N"). Pure data; no canvas.
import { mergeEditableLayers, type MergeTable } from './design-merge'

export interface PageVariant<T extends { kind: string; text?: { content: string } | null; _v: number }> {
  name: string
  layers: T[]
}

/** One variant per CSV row; null for an empty table. `nameColumn` picks the
 *  variant name from that column when the cell is non-empty, else the row
 *  index names it. Source layers are never mutated. */
export function generatePageVariants<T extends { kind: string; text?: { content: string } | null; _v: number }>( 
  template: readonly T[], table: MergeTable, nameColumn?: string,
): PageVariant<T>[] | null {
  if (table.rows.length === 0) return null
  return table.rows.map((row, i) => ({
    name: nameColumn && row[nameColumn] ? row[nameColumn] : `Variant ${i + 1}`,
    layers: mergeEditableLayers(template, row),
  }))
}
