// Pure template gallery filtering (parity line 43 — "local gallery, thumbnails,
// categories"). Filters and sorts template entries by category and a
// name/category keyword query, newest-first by default. Pure data; no
// IndexedDB, no canvas.

import type { TemplateEntry } from './design-library'

export interface TemplateFilter {
  /** Keep only this category; 'all' or omitted keeps every category. */
  category?: string
  /** Case-insensitive substring matched against name and category. */
  query?: string
  /** Sort order; default 'updated' (newest first). */
  sort?: 'updated' | 'created' | 'name'
}

/** Filter and sort `templates`; returns a new array, never mutating input. */
export function filterTemplates(templates: readonly TemplateEntry[], filter: TemplateFilter = {}): TemplateEntry[] {
  const q = (filter.query ?? '').trim().toLowerCase()
  const kept = templates.filter(t => {
    if (filter.category && filter.category !== 'all' && t.category !== filter.category) return false
    if (q && !t.name.toLowerCase().includes(q) && !t.category.toLowerCase().includes(q)) return false
    return true
  })
  const sort = filter.sort ?? 'updated'
  return [...kept].sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name)
    if (sort === 'created') return b.createdAt - a.createdAt
    return b.updatedAt - a.updatedAt
  })
}
