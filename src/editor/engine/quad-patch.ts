// Pure bilinear quad-patch interpolation (gradient mesh patch sampler). Blends
// four corner colors at local (u, v) in [0,1]: c00=(0,0), c10=(1,0), c01=(0,1),
// c11=(1,1). Pure math; no canvas.
export interface PatchColor { r: number; g: number; b: number; a: number }

/** Bilinear blend of a quad patch's four corner colors at (u, v). u and v clamp
 *  to [0,1]; each channel (including alpha) is lerped independently. */
export function interpolateQuadPatch(
  c00: PatchColor, c10: PatchColor, c01: PatchColor, c11: PatchColor,
  u: number, v: number,
): PatchColor {
  const su = Math.max(0, Math.min(1, u))
  const sv = Math.max(0, Math.min(1, v))
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const top = {
    r: lerp(c00.r, c10.r, su), g: lerp(c00.g, c10.g, su),
    b: lerp(c00.b, c10.b, su), a: lerp(c00.a, c10.a, su),
  }
  const bottom = {
    r: lerp(c01.r, c11.r, su), g: lerp(c01.g, c11.g, su),
    b: lerp(c01.b, c11.b, su), a: lerp(c01.a, c11.a, su),
  }
  return {
    r: lerp(top.r, bottom.r, sv), g: lerp(top.g, bottom.g, sv),
    b: lerp(top.b, bottom.b, sv), a: lerp(top.a, bottom.a, sv),
  }
}
