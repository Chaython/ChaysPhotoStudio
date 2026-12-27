// Pure live symbol document wiring (parity line 204 — the "live document
// wiring remains" gap, acceptance: master update preserves local
// overrides). Ties symbol instances to a live document: master updates
// re-resolve instances through resolveElement while local overrides survive
// (reconcileOverrides drops overrides for removed elements). Every mutator
// returns a new document; the source is never mutated. Pure data; no canvas.
import {
  resolveElement, reconcileOverrides,
  type MasterElement, type ElementOverride,
} from './symbol-instances'

export interface LiveSymbolInstance { symbolId: string; overrides: ElementOverride[] }

export interface LiveSymbolDoc {
  masters: Record<string, MasterElement[]>
  instances: Record<string, LiveSymbolInstance>
}

/** Replace a symbol's master elements and reconcile every instance of that
 *  symbol: overrides for removed elements drop, survivors are kept untouched
 *  so master updates never clobber local edits. Returns a new doc. */
export function updateMaster(doc: LiveSymbolDoc, symbolId: string, elements: readonly MasterElement[]): LiveSymbolDoc {
  const masters = { ...doc.masters, [symbolId]: elements.map(e => ({ ...e })) }
  const ids = new Set(elements.map(e => e.id))
  const instances: Record<string, LiveSymbolInstance> = {}
  for (const [id, inst] of Object.entries(doc.instances)) {
    instances[id] = inst.symbolId === symbolId
      ? { ...inst, overrides: reconcileOverrides(inst.overrides, ids) }
      : { ...inst, overrides: [...inst.overrides] }
  }
  return { masters, instances }
}

/** Resolve one instance's master elements through its overrides; null when
 *  the instance or its symbol is unknown. */
export function resolveLiveInstance(doc: LiveSymbolDoc, instanceId: string): MasterElement[] | null {
  const inst = doc.instances[instanceId]
  if (!inst) return null
  const master = doc.masters[inst.symbolId]
  if (!master) return null
  return master.map(el => resolveElement(el, inst.overrides))
}

/** Set a scoped override on an instance; replaces any existing override for
 *  the same element. Null when the instance is unknown or the element is not
 *  in the instance's master (overrides are element-scoped). */
export function setInstanceOverride(doc: LiveSymbolDoc, instanceId: string, override: ElementOverride): LiveSymbolDoc | null {
  const inst = doc.instances[instanceId]
  if (!inst) return null
  const master = doc.masters[inst.symbolId]
  if (!master || !master.some(e => e.id === override.elementId)) return null
  const overrides = inst.overrides.filter(o => o.elementId !== override.elementId)
  overrides.push({ ...override })
  return { masters: { ...doc.masters }, instances: { ...doc.instances, [instanceId]: { ...inst, overrides } } }
}

/** Add an instance referencing a symbol; null when the symbol is unknown or
 *  the instance id already exists. */
export function addInstance(doc: LiveSymbolDoc, instanceId: string, symbolId: string): LiveSymbolDoc | null {
  if (!doc.masters[symbolId]) return null
  if (doc.instances[instanceId]) return null
  return { masters: { ...doc.masters }, instances: { ...doc.instances, [instanceId]: { symbolId, overrides: [] } } }
}
