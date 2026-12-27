// Pure cross-document symbol registry (parity line 204). Registers symbol
// libraries per document and builds cross-document instance references.
// Immutable registrations; pure data; no canvas.
import type { MasterElement, ElementOverride } from './symbol-instances'
import type { SymbolInstance } from './symbol-nesting'

export interface SymbolLibrary { documentId: string; symbols: ReadonlyMap<string, readonly MasterElement[]> }

/** Register (or replace) a library; returns a new registry. */
export function registerLibrary(
  registry: ReadonlyMap<string, SymbolLibrary>, lib: SymbolLibrary,
): Map<string, SymbolLibrary> {
  const next = new Map(registry)
  next.set(lib.documentId, lib)
  return next
}

/** Look up a symbol elements in a document library; null when missing. */
export function lookupSymbol(
  registry: ReadonlyMap<string, SymbolLibrary>, documentId: string, symbolId: string,
): readonly MasterElement[] | null {
  return registry.get(documentId)?.symbols.get(symbolId) ?? null
}

/** Build a cross-document instance reference (empty children; the given
 *  overrides apply at resolution time). */
export function buildCrossDocInstance(
  ref: { documentId: string; symbolId: string },
  overrides: readonly ElementOverride[] = [],
): SymbolInstance {
  return { symbolId: ref.symbolId, overrides, children: [] }
}
