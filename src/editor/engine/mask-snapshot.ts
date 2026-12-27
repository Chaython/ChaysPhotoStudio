// Pure mask pixel snapshot/restore for undo-safe mask editing. Masks are
// alpha-only byte arrays; snapshot copies them compactly, restore writes them
// back, and an equality check lets unchanged masks skip undo entries. Pure
// data manipulation; no canvas.

/** Copy mask alpha pixels into a compact snapshot (undo-safe). */
export function snapshotMaskPixels(alpha: Uint8ClampedArray): Uint8Array {
  return Uint8Array.from(alpha)
}

/** Write a snapshot back over mask alpha pixels. Throws RangeError when the
 * snapshot and target differ in length; returns the pixel count restored. */
export function restoreMaskPixels(snapshot: Uint8Array, alpha: Uint8ClampedArray): number {
  if (snapshot.length !== alpha.length) {
    throw new RangeError(`mask snapshot length ${snapshot.length} != mask length ${alpha.length}`)
  }
  alpha.set(snapshot)
  return snapshot.length
}

/** True when the mask alpha pixels equal the snapshot (no change → no undo entry). */
export function maskPixelsEqual(alpha: Uint8ClampedArray, snapshot: Uint8Array): boolean {
  if (alpha.length !== snapshot.length) return false
  for (let i = 0; i < alpha.length; i++) if (alpha[i] !== snapshot[i]) return false
  return true
}
