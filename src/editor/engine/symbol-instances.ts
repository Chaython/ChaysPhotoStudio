// Pure symbol instance override model (parity line 204). Masters are shared;
// instances hold only scoped element overrides, so master updates propagate
// without clobbering local edits. Pure data; no canvas.

export interface MasterElement { id: string; x: number; y: number; fill: string }

/** A scoped override for one master element; undefined fields inherit. */
export interface ElementOverride { elementId: string; x?: number; y?: number; fill?: string }

/** Resolve a master element against ordered overrides (later overrides win;
 *  overrides for other elements are skipped). */
export function resolveElement(base: MasterElement, overrides: readonly ElementOverride[]): MasterElement {
  const out: MasterElement = { ...base }
  for (const o of overrides) {
    if (o.elementId !== base.id) continue
    if (o.x !== undefined) out.x = o.x
    if (o.y !== undefined) out.y = o.y
    if (o.fill !== undefined) out.fill = o.fill
  }
  return out
}

/** Reconcile an instance override list against the current master element
 *  ids: overrides for removed elements are dropped, surviving overrides are
 *  kept untouched so master updates never clobber local edits. */
export function reconcileOverrides(
  overrides: readonly ElementOverride[],
  masterElementIds: ReadonlySet<string>,
): ElementOverride[] {
  return overrides.filter(o => masterElementIds.has(o.elementId))
}
