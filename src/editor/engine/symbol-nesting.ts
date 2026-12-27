// Pure nested symbol instance resolution (parity line 204). Resolves an
// instance tree against master element libraries, applying each instance scoped
// overrides. Cycle-safe (a symbolId repeated on the current path resolves as an
// empty subtree) and depth-capped. Pure data; no canvas.
import { resolveElement, type MasterElement, type ElementOverride } from './symbol-instances'

export interface SymbolInstance {
  symbolId: string
  overrides: readonly ElementOverride[]
  children: readonly SymbolInstance[]
}

export interface ResolvedInstance {
  symbolId: string
  elements: MasterElement[]
  children: ResolvedInstance[]
}

/** Resolve an instance tree against master libraries. Each instance overrides
 *  apply to its own symbol elements; children recurse. A symbolId already on
 *  the current path (cycle) or a tree deeper than `maxDepth` resolves as an
 *  empty subtree. */
export function resolveInstanceTree(
  instance: SymbolInstance,
  masters: ReadonlyMap<string, readonly MasterElement[]>,
  maxDepth = 8,
): ResolvedInstance {
  const walk = (inst: SymbolInstance, path: readonly string[], depth: number): ResolvedInstance => {
    const cyclic = path.includes(inst.symbolId)
    const master = cyclic ? [] : (masters.get(inst.symbolId) ?? [])
    const elements = master.map(m => resolveElement(m, inst.overrides))
    const children = cyclic || depth >= maxDepth ? [] : inst.children.map(c => walk(c, [...path, inst.symbolId], depth + 1))
    return { symbolId: inst.symbolId, elements, children }
  }
  return walk(instance, [], 0)
}
