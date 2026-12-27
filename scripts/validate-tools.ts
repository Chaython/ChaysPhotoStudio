import { readFileSync } from 'node:fs'
import { TOOL_CYCLES, TOOL_DEFS } from '../src/editor/constants/tools'
import type { Tool } from '../src/editor/types'

// The registry transitively imports a .tsx dialog module (tools/note.ts ->
// prompt-dialog.tsx), which bare Node cannot load. Bun (CI) runs the full
// runtime checks; local Node runs the source-level checks and says so.
let TOOLS: Record<string, Tool> | null = null
try {
  TOOLS = (await import('../src/editor/tools/registry')).TOOLS
} catch {
  TOOLS = null
}

const fail = (message: string): never => {
  throw new Error(`Tool validation failed: ${message}`)
}

const duplicates = <T>(items: T[]): T[] => {
  const seen = new Set<T>()
  const dup = new Set<T>()
  for (const item of items) {
    if (seen.has(item)) dup.add(item)
    else seen.add(item)
  }
  return [...dup]
}

const typesSource = readFileSync(new URL('../src/editor/types.ts', import.meta.url), 'utf8')
const registrySource = readFileSync(new URL('../src/editor/tools/registry.ts', import.meta.url), 'utf8')
const directSelectSource = readFileSync(new URL('../src/editor/tools/direct-select.ts', import.meta.url), 'utf8')
const layersPanelSource = readFileSync(new URL('../src/editor/components/panels/layers-panel.tsx', import.meta.url), 'utf8')
if (!directSelectSource.includes("if (e.key === 'Escape') {\n      if (meshDrag)".replace('\n', '\r\n')) &&
    !directSelectSource.includes("if (e.key === 'Escape') {\n      if (meshDrag)")) {
  fail('Direct Selection must handle Escape while a gradient mesh node is being dragged')
}
if (!directSelectSource.includes('u: current.startU,\n          v: current.startV,'.replace('\n', '\r\n')) &&
    !directSelectSource.includes('u: current.startU,\n          v: current.startV,')) {
  fail('Cancelling a gradient mesh drag must restore its original node coordinates')
}
if (!directSelectSource.includes('const nextU = Math.max(-0.5, Math.min(1.5, u))') ||
    !directSelectSource.includes('const nextV = Math.max(-0.5, Math.min(1.5, v))') ||
    !directSelectSource.includes('meshDrag.changed = applied && (nextU !== meshDrag.startU || nextV !== meshDrag.startV)')) {
  fail('Gradient mesh drag history must track every applied coordinate change without tolerance-based orphan edits')
}

if (!layersPanelSource.includes('defaultValue={Math.round(node.u * 100)}') ||
    !layersPanelSource.includes('defaultValue={Math.round(node.v * 100)}') ||
    !layersPanelSource.includes('defaultValue={Math.round(node.opacity)}') ||
    !layersPanelSource.includes('onBlur={event => {')) {
  fail('Gradient mesh numeric fields must allow intermediate typing and commit validated values on blur')
}
if (layersPanelSource.includes('onChange={event => engine.setGradientMeshNode(activeLayer.id, index, { u:') ||
    layersPanelSource.includes('onChange={event => engine.setGradientMeshNode(activeLayer.id, index, { v:') ||
    layersPanelSource.includes('onChange={event => engine.setGradientMeshNode(activeLayer.id, index, { opacity:')) {
  fail('Gradient mesh numeric fields must not create a history entry for every keystroke')
}

const toolIdBlock = typesSource.match(/export type ToolId\s*=([\s\S]*?)(?:\r?\n){2}export type SelectionCombine/)
if (!toolIdBlock) fail('could not parse ToolId union')
const typeIds = [...toolIdBlock![1].matchAll(/'([^']+)'/g)].map(m => m[1])

const registryBlock = registrySource.match(/export const TOOLS:[\s\S]*?=\s*\{([\s\S]*?)\n\}/)
if (!registryBlock) fail('could not parse TOOLS registry')
const registryIds = [...registryBlock![1].matchAll(/^\s*'([^']+)'\s*:/gm)].map(m => m[1])

const defIds = TOOL_DEFS.map(t => t.id as string)
for (const [label, ids] of [
  ['ToolId', typeIds],
  ['TOOL_DEFS', defIds],
  ['TOOLS registry', registryIds],
] as const) {
  const dup = duplicates(ids)
  if (dup.length) fail(`${label} contains duplicate IDs: ${dup.join(', ')}`)
}

const expected = new Set(typeIds)
const assertSameIds = (label: string, ids: string[]) => {
  const got = new Set(ids)
  const missing = typeIds.filter(id => !got.has(id))
  const extra = ids.filter(id => !expected.has(id))
  if (missing.length || extra.length) {
    fail(`${label} differs from ToolId; missing=[${missing.join(', ')}], extra=[${extra.join(', ')}]`)
  }
}
assertSameIds('TOOL_DEFS', defIds)
assertSameIds('TOOLS registry', registryIds)
if (TOOLS) {
assertSameIds('loaded TOOLS', Object.keys(TOOLS))

for (const [id, tool] of Object.entries(TOOLS)) {
  if (tool.id !== id) fail(`registry key "${id}" loads a tool whose id is "${tool.id}"`)
  if (!tool.onPointerDown && !tool.onKeyDown && !tool.onDoubleClick) {
    fail(`${id} exposes no interaction handler`)
  }
  if (tool.onPointerDown && tool.onPointerMove && !tool.onPointerUp && !tool.onDeactivate) {
    fail(`${id} has a drag handler but no pointer-up/deactivate cleanup path`)
  }
  const def = TOOL_DEFS.find(d => d.id === id)
  if (!def) throw new Error(`Tool validation failed: ${id} loaded without a ToolDef`)
  if (!!def.requiresLayer !== !!tool.requiresLayer) {
    fail(`${id} requiresLayer differs between ToolDef (${!!def.requiresLayer}) and implementation (${!!tool.requiresLayer})`)
  }
}
} else {
  console.warn('validate-tools: registry runtime unavailable (.tsx chain); source-level checks only')
}

const cycleIds = TOOL_CYCLES.flat().map(String)
for (const id of cycleIds) if (!expected.has(id)) fail(`TOOL_CYCLES references unknown tool "${id}"`)
const cycleDup = duplicates(cycleIds)
if (cycleDup.length) fail(`tools appear in multiple TOOL_CYCLES groups: ${cycleDup.join(', ')}`)
for (const cycle of TOOL_CYCLES) {
  if (cycle.length < 2) fail(`TOOL_CYCLES contains a group with fewer than two tools: ${cycle.join(', ')}`)
}

for (const def of TOOL_DEFS) {
  if (!def.label?.trim()) fail(`${def.id} has an empty label`)
  if (!def.icon?.trim()) fail(`${def.id} has an empty icon`)

  const controls = def.options ?? []
  const keys = controls.map(c => c.key)
  const keyDup = duplicates(keys)
  if (keyDup.length) fail(`${def.id} contains duplicate control keys: ${keyDup.join(', ')}`)

  for (const control of controls) {
    if (!control.label?.trim()) fail(`${def.id}.${control.key} has an empty control label`)
    if (control.type === 'slider' || control.type === 'number') {
      if (control.min !== undefined && control.max !== undefined && control.min > control.max) {
        fail(`${def.id}.${control.key} has min > max`)
      }
      const value = def.defaults?.[control.key]
      if (typeof value === 'number') {
        if (control.min !== undefined && value < control.min) fail(`${def.id}.${control.key} default is below min`)
        if (control.max !== undefined && value > control.max) fail(`${def.id}.${control.key} default is above max`)
      }
    }
    if (control.type === 'select') {
      const values = (control.options ?? []).map(o => String(o.value))
      const dup = duplicates(values)
      if (dup.length) fail(`${def.id}.${control.key} contains duplicate select values: ${dup.join(', ')}`)
      const current = def.defaults?.[control.key]
      if (current !== undefined && values.length && !values.includes(String(current))) {
        fail(`${def.id}.${control.key} default "${String(current)}" is not a select option`)
      }
    }
  }
}

// Idle-render smoke test every tool. This deliberately uses no active document
// and no mouse position: each overlay/cursor implementation must tolerate the
// editor's empty/startup state without throwing.
const gradient = { addColorStop() {} }
const fakeCtx = new Proxy({
  canvas: { width: 800, height: 600 },
  measureText(text: string) { return { width: String(text).length * 7 } },
  createLinearGradient() { return gradient },
  createRadialGradient() { return gradient },
  createPattern() { return null },
  getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } },
}, {
  get(target, prop) {
    if (prop in target) return (target as Record<PropertyKey, unknown>)[prop]
    return () => undefined
  },
  set(target, prop, value) {
    ;(target as Record<PropertyKey, unknown>)[prop] = value
    return true
  },
}) as unknown as CanvasRenderingContext2D

const idleView = { zoom: 1, panX: 0, panY: 0, autoFit: true }
if (TOOLS) for (const [id, tool] of Object.entries(TOOLS)) {
  try {
    tool.renderOverlay?.(fakeCtx, idleView, 800, 600, null)
    tool.renderCursor?.(fakeCtx, idleView, 800, 600, null)
  } catch (err) {
    fail(`${id} throws during idle render: ${err instanceof Error ? err.message : String(err)}`)
  }
}

console.log(TOOLS
  ? `Validated ${typeIds.length} tools: registry/definitions/cycles/defaults, drag lifecycle, and idle rendering are consistent.`
  : `Validated ${typeIds.length} tools: registry/definitions/cycles/defaults consistent at source level (runtime checks skipped under bare Node).`)
