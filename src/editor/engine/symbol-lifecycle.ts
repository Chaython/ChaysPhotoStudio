// Pure symbol lifecycle mutations (parity line 118 — "linked symbols").
// Completes the live-symbol document with removal and rename: dropping an
// instance, deleting a symbol together with every instance that references
// it, and renaming a symbol while repointing all its instances. Every
// mutator returns a new document; the source is never mutated. Pure data;
// no canvas.
import type { LiveSymbolDoc } from './live-symbols'

/** Remove one instance; null when the instance id is unknown. */
export function removeInstance(doc: LiveSymbolDoc, instanceId: string): LiveSymbolDoc | null {
  if (!doc.instances[instanceId]) return null
  const instances = { ...doc.instances }
  delete instances[instanceId]
  return { masters: { ...doc.masters }, instances }
}

/** Delete a symbol and every instance referencing it; null when the symbol
 *  is unknown. Instances of other symbols are untouched. */
export function removeSymbol(doc: LiveSymbolDoc, symbolId: string): LiveSymbolDoc | null {
  if (!doc.masters[symbolId]) return null
  const masters = { ...doc.masters }
  delete masters[symbolId]
  const instances: LiveSymbolDoc['instances'] = {}
  for (const [id, inst] of Object.entries(doc.instances)) {
    if (inst.symbolId !== symbolId) instances[id] = { ...inst, overrides: [...inst.overrides] }
  }
  return { masters, instances }
}

/** Rename a symbol, repointing every instance that references it; null when
 *  the symbol is unknown or `newId` collides with a different existing
 *  master. A rename to the same id is a no-op copy. */
export function renameSymbol(
  doc: LiveSymbolDoc, symbolId: string, newId: string,
): LiveSymbolDoc | null {
  if (!doc.masters[symbolId]) return null
  if (newId !== symbolId && doc.masters[newId]) return null
  const masters: LiveSymbolDoc['masters'] = {}
  for (const [id, els] of Object.entries(doc.masters)) {
    if (id === symbolId) continue
    masters[id] = els.map(e => ({ ...e }))
  }
  masters[newId] = doc.masters[symbolId].map(e => ({ ...e }))
  const instances: LiveSymbolDoc['instances'] = {}
  for (const [id, inst] of Object.entries(doc.instances)) {
    instances[id] = {
      symbolId: inst.symbolId === symbolId ? newId : inst.symbolId,
      overrides: [...inst.overrides],
    }
  }
  return { masters, instances }
}
