// Pure tileable texture sampling (layer-effect texture). Samples a texture
// tile of tileW x tileH texels at (x, y) with a scale factor; coordinates
// wrap modulo the tile so the texture repeats seamlessly. Pure math; no canvas.
export interface Texel { r: number; g: number; b: number; a: number }

/** Sample the tileable texture tile at (x, y) scaled by `scale`. Coordinates
 *  wrap (tile) modulo the tile size, so the texture repeats seamlessly.
 *  Empty/invalid tiles yield a transparent texel. */
export function sampleTextureTile(
  tile: readonly Texel[], tileW: number, tileH: number,
  x: number, y: number, scale = 1,
): Texel {
  const none: Texel = { r: 0, g: 0, b: 0, a: 0 }
  if (tile.length === 0 || tileW <= 0 || tileH <= 0) return none
  const s = scale > 0 ? scale : 1
  const tx = Math.floor((((x / s) % tileW) + tileW) % tileW)
  const ty = Math.floor((((y / s) % tileH) + tileH) % tileH)
  const idx = ty * tileW + tx
  return tile[idx] ?? none
}
