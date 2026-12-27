// Pure per-channel mask undo ledger (parity line 216 — "Per-channel undo
// fixtures"). Tracks mask pixel-edit undo entries keyed by layer id so each
// channel's mask edits undo independently; unchanged edits reuse the entry
// (no useless records pile up). Pure data; no canvas.
import {
  beginMaskPixelEdit, undoMaskPixelEdit, type MaskPixelUndoEntry,
} from './mask-pixel-undo'

export interface MaskUndoLedger {
  entries: Record<string, MaskPixelUndoEntry>
}

export function createMaskUndoLedger(): MaskUndoLedger {
  return { entries: {} }
}

/** Record the pre-edit snapshot for one channel's mask edit; unchanged
 *  edits reuse the existing entry. */
export function ledgerBeginEdit(
  ledger: MaskUndoLedger, layerId: string, alpha: Uint8ClampedArray,
): MaskPixelUndoEntry {
  const entry = beginMaskPixelEdit(ledger.entries[layerId] ?? null, alpha)
  ledger.entries[layerId] = entry
  return entry
}

/** Restore one channel's snapshot into the live alpha and drop its entry;
 *  null when the channel has no pending edit. */
export function ledgerUndoEdit(
  ledger: MaskUndoLedger, layerId: string, alpha: Uint8ClampedArray,
): number | null {
  const entry = ledger.entries[layerId]
  if (!entry) return null
  const written = undoMaskPixelEdit(entry, alpha)
  delete ledger.entries[layerId]
  return written
}

export function ledgerHasUndo(ledger: MaskUndoLedger, layerId: string): boolean {
  return layerId in ledger.entries
}
