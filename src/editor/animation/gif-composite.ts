// Pure GIF frame compositing (parity line 210 — "codecs"). Renders a decoded
// GIF container into per-frame RGBA buffers: each frame's palette indices map
// to RGB, the transparent index leaves the accumulated canvas unchanged, and
// an optional disposal method clears or restores between frames. Pure data;
// no canvas, no DOM.

import type { GifContainer } from './gif-container'

export type GifDisposal = 'none' | 'background' | 'previous'

export interface GifCompositeOptions {
  /** RGBA the canvas starts with and 'background' disposal restores. */
  background?: [number, number, number, number]
  /** Disposal applied AFTER each frame; default 'none' (leave in place). */
  disposal?: GifDisposal
}

/** Composite each frame of `container` into a full RGBA buffer
 *  (width*height*4 each); null for an empty frame list, a palette that is
 *  not RGB triples, a frame whose index count mismatches the canvas, or an
 *  out-of-range palette index. */
export function compositeGifFrames(container: GifContainer, opts: GifCompositeOptions = {}): Uint8ClampedArray[] | null {
  const { width: w, height: h } = container
  if (!(w > 0 && h > 0) || container.frames.length === 0) return null
  if (container.palette.length % 3 !== 0) return null
  const bg = opts.background ?? [0, 0, 0, 0]
  const disposal = opts.disposal ?? 'none'
  const canvas = new Uint8ClampedArray(w * h * 4)
  const fillBg = () => { for (let i = 0; i < canvas.length; i += 4) { canvas[i] = bg[0]; canvas[i + 1] = bg[1]; canvas[i + 2] = bg[2]; canvas[i + 3] = bg[3] } }
  fillBg()
  const out: Uint8ClampedArray[] = []
  for (const frame of container.frames) {
    if (frame.indices.length !== w * h) return null
    const prev = disposal === 'previous' ? canvas.slice() : null
    for (let i = 0; i < frame.indices.length; i++) {
      const pi = frame.indices[i]
      if (pi * 3 + 2 >= container.palette.length) return null
      if (frame.transparentIndex != null && pi === frame.transparentIndex) continue
      const o = i * 4
      canvas[o] = container.palette[pi * 3]
      canvas[o + 1] = container.palette[pi * 3 + 1]
      canvas[o + 2] = container.palette[pi * 3 + 2]
      canvas[o + 3] = 255
    }
    out.push(canvas.slice())
    if (disposal === 'background') fillBg()
    else if (disposal === 'previous' && prev) canvas.set(prev)
  }
  return out
}
