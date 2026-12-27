// Headless validation of FilterGallery in
// src/editor/plugins/gimp-filter-gallery.ts — the filter browser state:
// built-in registration, search/category/favorites filtering, favorites-first
// alphabetical sort, recent-filter dedup + cap, favorite toggles, preset
// create/list/delete, and the subscribe/notify channel. The constructor builds
// only plain data (Maps/Sets/arrays), so it is fully headless.
import assert from 'node:assert/strict'
import { FilterGallery } from '../src/editor/plugins/gimp-filter-gallery'

const g = new FilterGallery()

// --- initial state ---
const st = g.getState()
assert.ok(st.filters.size > 0, 'built-in filters registered')
assert.ok(st.filters.has('gaussian-blur') && st.filters.has('lens-blur'), 'known built-ins present')
assert.strictEqual(st.selectedCategory, 'all', 'default category is all')
assert.strictEqual(st.searchQuery, '', 'default search empty')
assert.ok(st.categories.some(c => c.id === 'blur'), 'blur category present')
assert.strictEqual(st.previewMode, 'single', 'default preview mode')
assert.strictEqual(st.previewSize, 'medium', 'default preview size')

// --- search filtering (name/description/tags) ---
g.setSearchQuery('bokeh')
const bokeh = g.getFilteredFilters()
assert.ok(bokeh.some(f => f.id === 'lens-blur'), 'search matches lens-blur via its bokeh tag')
assert.ok(bokeh.every(f => /bokeh/i.test(f.name + ' ' + f.description + ' ' + f.tags.join(' '))), 'every search hit contains the query')
g.setSearchQuery('zzzz-no-match')
assert.strictEqual(g.getFilteredFilters().length, 0, 'no-match search is empty')
g.setSearchQuery('')

// --- category filtering ---
g.setSelectedCategory('blur')
const blurOnly = g.getFilteredFilters()
assert.ok(blurOnly.length > 0 && blurOnly.every(f => f.category === 'blur'), 'category filter keeps only blur filters')
g.setSelectedCategory('all')

// --- favorites-first sort ---
g.toggleFavorite('lens-blur')
assert.strictEqual(g.isFavorite('lens-blur'), true, 'toggleFavorite adds')
const sorted = g.getFilteredFilters()
assert.strictEqual(sorted[0]!.id, 'lens-blur', 'the sole favorite sorts first')
assert.ok(sorted.slice(1).every((f, i, a) => i === 0 || a[i - 1]!.name.localeCompare(f.name) <= 0), 'remainder is alphabetical')
g.toggleFavorite('lens-blur')
assert.strictEqual(g.isFavorite('lens-blur'), false, 'toggleFavorite removes')
assert.strictEqual(g.getFavorites().length, 0, 'no favorites after untoggle')

// --- favorites-only + built-in-only toggles ---
g.toggleFavorite('gaussian-blur')
g.toggleShowFavoritesOnly()
const favOnly = g.getFilteredFilters()
assert.ok(favOnly.every(f => f.id === 'gaussian-blur'), 'favorites-only shows just the favorite')
g.toggleShowFavoritesOnly()
g.toggleShowBuiltInOnly()
assert.ok(g.getFilteredFilters().every(f => f.isBuiltIn), 'built-in-only shows built-ins')
g.toggleShowBuiltInOnly()
g.toggleFavorite('gaussian-blur')

// --- recent filters: dedup + most-recent-first + cap 20 ---
g.setSelectedFilter('gaussian-blur')
g.setSelectedFilter('lens-blur')
g.setSelectedFilter('gaussian-blur')
assert.deepStrictEqual(st.recentFilters, ['gaussian-blur', 'lens-blur'], 're-select moves to front, deduped')
const ids = Array.from(st.filters.keys())
for (const id of ids.slice(0, 25)) g.setSelectedFilter(id)
assert.strictEqual(st.recentFilters.length, 20, 'recent list capped at 20')
assert.strictEqual(st.recentFilters[0], ids[24], 'most recent selection is first')
assert.deepStrictEqual(g.getRecentFilters().map(f => f.id), st.recentFilters, 'getRecentFilters maps ids to items')

// --- presets ---
const p = g.createPreset('gaussian-blur', 'Soft blur', { 'std-dev-x': 4 }, 'data:,')
assert.strictEqual(p.filterId, 'gaussian-blur', 'preset records its filter')
assert.strictEqual(p.isBuiltIn, false, 'user presets are not built-in')
assert.deepStrictEqual(g.getPresets('gaussian-blur').map(x => x.id), [p.id], 'getPresets filters by filterId')
assert.strictEqual(g.getPresets().length, 1, 'getPresets without id lists all')
assert.strictEqual(g.deletePreset(p.id), true, 'deletePreset removes')
assert.strictEqual(g.deletePreset('nope'), false, 'deletePreset on missing is false')
assert.strictEqual(g.getPresets().length, 0, 'no presets remain')

// --- subscribe/notify ---
let count = 0
const unsub = g.subscribe(() => { count++ })
g.setSearchQuery('blur')
assert.ok(count > 0, 'setSearchQuery notifies')
const before = count
unsub()
g.setSearchQuery('')
assert.strictEqual(count, before, 'unsubscribed listener is silent')

console.log('filter gallery: built-in registration, search/category/favorites filtering, favorites-first sort, recent dedup+cap, favorite toggles, preset CRUD and notify verified.')
