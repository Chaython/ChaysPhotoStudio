import type { ProofSettings, PsDocument } from '../types'
import { createCanvas, ctx2d, getImageData } from '../utils/canvas'

export type Mat3 = [number, number, number, number, number, number, number, number, number]

const SRGB_TO_XYZ: Mat3 = [
  0.4124564, 0.3575761, 0.1804375,
  0.2126729, 0.7151522, 0.0721750,
  0.0193339, 0.1191920, 0.9503041,
]
const P3_TO_XYZ: Mat3 = [
  0.48657095, 0.26566769, 0.19821729,
  0.22897456, 0.69173852, 0.07928691,
  0.00000000, 0.04511338, 1.04394437,
]
const ADOBE_RGB_TO_XYZ: Mat3 = [
  0.5767309, 0.1855540, 0.1881852,
  0.2973769, 0.6273491, 0.0752741,
  0.0270343, 0.0706872, 0.9911085,
]

// Bradford chromatic adaptation between browser RGB D65 and ICC PCS D50.
const D65_TO_D50: Mat3 = [
   1.0478112,  0.0228866, -0.0501270,
   0.0295424,  0.9904844, -0.0170491,
  -0.0092345,  0.0150436,  0.7521316,
]
const D50_TO_D65: Mat3 = [
   0.9555766, -0.0230393,  0.0631636,
  -0.0282895,  1.0099416,  0.0210077,
   0.0122982, -0.0204830,  1.3299098,
]

/** Photoshop-parity default: the gamut warning paints 50% gray unless the
 *  user picks another colour in Proof Setup. */
export const DEFAULT_GAMUT_COLOR: [number, number, number] = [128, 128, 128]

export const DEFAULT_PROOF_SETTINGS: ProofSettings = {
  enabled: false,
  gamutWarning: false,
  profile: 'cmyk-swop',
  intent: 'relative',
  blackPointCompensation: true,
  simulatePaperColor: false,
  gamutColor: DEFAULT_GAMUT_COLOR,
}

/** Gamut-warning fill as 0-1 RGB from the (optional) user colour, clamped to
 *  0-255 integers. Pure — exported for headless validation. */
export function gamutWarningRgb(settings: Pick<ProofSettings, 'gamutColor'>): [number, number, number] {
  const gc = settings.gamutColor ?? DEFAULT_GAMUT_COLOR
  const ch = (v: number) => Math.min(255, Math.max(0, Math.round(Number.isFinite(v) ? v : 128))) / 255
  return [ch(gc[0]), ch(gc[1]), ch(gc[2])]
}

const proofCache = new WeakMap<PsDocument, {
  source: HTMLCanvasElement
  epoch: number
  key: string
  canvas: HTMLCanvasElement
}>()

function mul(m: Mat3, v: [number, number, number]): [number, number, number] {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ]
}

function inv(m: Mat3): Mat3 | null {
  const a=m[0],b=m[1],c=m[2],d=m[3],e=m[4],f=m[5],g=m[6],h=m[7],i=m[8]
  const A=e*i-f*h, B=c*h-b*i, C=b*f-c*e
  const D=f*g-d*i, E=a*i-c*g, F=c*d-a*f
  const G=d*h-e*g, H=b*g-a*h, I=a*e-b*d
  const det=a*A+b*D+c*G
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null
  const k=1/det
  return [A*k,B*k,C*k,D*k,E*k,F*k,G*k,H*k,I*k]
}

function clamp01(v: number): number { return v < 0 ? 0 : v > 1 ? 1 : v }

function srgbDecode(v: number): number {
  v = clamp01(v)
  return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)
}
function srgbEncode(v: number): number {
  v = clamp01(v)
  return v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1/2.4) - .055
}
function adobeDecode(v: number): number { return Math.pow(clamp01(v), 2.19921875) }
function adobeEncode(v: number): number { return Math.pow(clamp01(v), 1/2.19921875) }

/** A transfer curve: encoded (0..1) <-> linear light (0..1). */
export interface Trc {
  /** encoded display value -> linear light */
  decode: (v: number) => number
  /** linear light -> encoded display value */
  encode: (v: number) => number
}

/** sRGB transfer curve (IEC 61966-2-1). */
export const srgbTrc: Trc = { decode: srgbDecode, encode: srgbEncode }

/** Parse an ICC 'curv' (sampled transfer curve) tag into encode/decode functions.
 *  The tag stores linear light (0..65535) at evenly spaced encoded points.
 *  Matrix+TRC only (curv + para parametric curves); no CLUT/LUT support here.
 */
function trcFromCurv(bytes: Uint8Array, off: number, size: number): Trc | null {
  if (size < 12 || sig(bytes, off) !== 'curv') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = view.getUint32(off + 8, false)
  if (!Number.isFinite(count) || count < 2 || off + 12 + count * 2 > bytes.length) return null
  const table = new Float64Array(count)
  for (let i = 0; i < count; i++) table[i] = view.getUint16(off + 12 + i * 2, false) / 65535
  const decode = (v: number): number => {
    v = clamp01(v)
    const x = v * (count - 1)
    const i0 = Math.floor(x)
    if (i0 >= count - 1) return table[count - 1]
    const t = x - i0
    return table[i0] * (1 - t) + table[i0 + 1] * t
  }
  const encode = (v: number): number => {
    v = clamp01(v)
    let lo = 0, hi = 1
    for (let it = 0; it < 48; it++) {
      const mid = (lo + hi) / 2
      if (decode(mid) < v) lo = mid; else hi = mid
    }
    return (lo + hi) / 2
  }
  return { decode, encode }
}

/** Parse an ICC 'para' (parametric curve) TRC tag into encode/decode functions.
 *  The tag payload is a type UInt32 followed by g/a/b/c/d s15Fixed16 params —
 *  no internal signature (unlike 'curv'). Types 0-4 are supported; types 5-7
 *  return null so callers fall back to the analytic curve.
 */
function trcFromPara(bytes: Uint8Array, off: number, size: number): Trc | null {
  if (size < 8) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const type = view.getUint32(off, false)
  const at = (i: number): number => {
    const p = off + 4 + i * 4
    return p + 4 <= bytes.length ? s15Fixed16(view, p) : 0
  }
  const g = at(0), a = at(1), b = at(2), c = at(3), d = at(4)
  let decode: (v: number) => number
  if (type === 0) decode = (v) => clamp01(v)
  else if (type === 1) decode = (v) => Math.pow(clamp01(v), g)
  else if (type === 2 || type === 3) {
    const x0 = a !== 0 ? -b / a : -Infinity
    const floor = type === 2 ? c : 0
    decode = (v) => {
      v = clamp01(v)
      if (v < x0) return floor
      const base = a * v + b
      return (base <= 0 ? 0 : Math.pow(base, g)) + c
    }
  } else if (type === 4) {
    decode = (v) => {
      v = clamp01(v)
      if (v <= d) return 0
      const base = a * v + b
      return (base <= 0 ? 0 : Math.pow(base, g)) + c
    }
  } else return null
  const encode = (v: number): number => {
    v = clamp01(v)
    let lo = 0, hi = 1
    for (let it = 0; it < 48; it++) {
      const mid = (lo + hi) / 2
      if (decode(mid) < v) lo = mid; else hi = mid
    }
    return (lo + hi) / 2
  }
  return { decode, encode }
}

/** Cache of TRC curves keyed by profile matrix JSON, populated by parseMatrixRgbIcc.
 *  ProofSettings (types.ts, owned by the document.ts counterpart) carries
 *  customMatrix but no transfer curve, so a loaded profile's TRC is resolved
 *  here by matrix identity. Two profiles sharing one matrix share one TRC.
 */
const trcByMatrix = new Map<string, { r: Trc; g: Trc; b: Trc }>()

/** Cache of parsed mft2 CLUTs keyed by profile matrix JSON, populated by
 *  parseMatrixRgbIcc alongside the TRC cache. Mirrors trcByMatrix so a loaded
 *  profile's CLUT is resolved by matrix identity without persisting the table. */
const clutByMatrix = new Map<string, IccClut>()

/** Parsed ICC profiles registered by key (the custom-cmyk proof path). Settings
 *  carry only the key, so ProofSettings stays serializable. */
const loadedIcc = new Map<string, NonNullable<ReturnType<typeof parseIccProfileBytes>>>()

/** Parse and register an ICC profile under `key`; false when it is not a
 *  supported profile (bad header/size). Used for CMYK CLUT destinations. */
export function registerIccProfile(bytes: Uint8Array, key: string): boolean {
  const parsed = parseIccProfileBytes(bytes)
  if (!parsed) return false
  loadedIcc.set(key, parsed)
  return true
}

const IDENTITY_MAT3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/** Real matrix+TRC simulation: source working space -> PCS -> destination device.
 *  Matrix+TRC, with an optional mft2 CLUT destination (`dstClut`). `dstTrc` may be null, which falls back to the
 *  sRGB TRC for encoding device values. Returns the simulated display RGB and
 *  whether the source point lies outside the destination gamut (destination
 *  linear device values outside [0,1]).
 */
export function proofRgbIcc(
  rgb: [number, number, number],
  srcMatrix: Mat3,
  dstMatrix: Mat3,
  customPcs: boolean,
  dstTrc: { r: Trc; g: Trc; b: Trc } | null,
  intent: ProofSettings['intent'],
  dstClut: IccClut | null = null,
  dstInvClut: IccClut | null = null,
  dstPcsLab: boolean = false,
): { rgb: [number, number, number]; out: boolean } {
  const inverse = inv(dstMatrix)
  if (!inverse) return { rgb, out: false }
  const src: [number, number, number] = [srgbDecode(rgb[0]), srgbDecode(rgb[1]), srgbDecode(rgb[2])]
  let xyz = mul(srcMatrix, src)
  if (customPcs) xyz = mul(D65_TO_D50, xyz)
  let dev: [number, number, number]
  let out: boolean
  let preview = false
  if (dstInvClut && dstInvClut.outCh >= 3) {
    // CLUT destination with a B2A table: PCS -> device directly (no search);
    // a 4-channel table is CMYK ink and becomes a display preview below.
    // Lab-PCS profiles (header offset 20 = 'Lab ', e.g. GRACoL2006/RSWOP/SWOP)
    // take Lab-normalised input — verified against their B2A tables (Lab white
    // -> no ink, Lab black -> rich/K black); XYZ input would be garbage.
    const pcs = dstPcsLab ? xyzToLabNormalized(xyz) : xyz
    const devOut = clutSample(dstInvClut, pcs)
    preview = dstInvClut.outCh === 4
    dev = preview ? cmykToRgbPreview(devOut) : [devOut[0], devOut[1], devOut[2]] as [number, number, number]
    // Out-of-gamut: the source PCS point must lie inside the A2B table's gamut
    // hull — no ink combination reproduces points outside it. A forward B2A
    // clamps clipping internally, so the hull is the detection mechanism; with
    // no A2B table the warning stays off (documented approximation: the hull of
    // sampled points, convex in (a*, b*) plus an L* range).
    const hull = dstClut ? iccGamutHull(dstClut) : null
    out = hull ? !inGamut(hull, pcs) : false
  } else if (dstClut) {
    // CLUT destination: PCS -> device via inverse sampling; out-of-gamut when
    // the PCS point falls outside the CLUT's per-channel output range.
    dev = clutInverseSample(dstClut, xyz)
    out = xyz.some((v, c) => v < dstClut.bounds[c * 2] - 1e-4 || v > dstClut.bounds[c * 2 + 1] + 1e-4)
  } else {
    dev = mul(inverse, xyz) // destination linear device light
    out = dev.some(v => v < -1e-5 || v > 1.00001)
  }
  const devC = compressToGamut(dev, intent)
  const t = dstTrc ?? { r: srgbTrc, g: srgbTrc, b: srgbTrc }
  return {
    // Preview values (CMYK ink -> display RGB) are already display-referred;
    // device-light values go through the TRC encode.
    rgb: preview ? devC : [t.r.encode(devC[0]), t.g.encode(devC[1]), t.b.encode(devC[2])] as [number, number, number],
    out,
  }
}

function profileMatrix(settings: ProofSettings): { matrix: Mat3; customPcs: boolean; adobeGamma: boolean } | null {
  if (settings.profile === 'srgb') return { matrix: SRGB_TO_XYZ, customPcs: false, adobeGamma: false }
  if (settings.profile === 'display-p3') return { matrix: P3_TO_XYZ, customPcs: false, adobeGamma: false }
  if (settings.profile === 'adobe-rgb') return { matrix: ADOBE_RGB_TO_XYZ, customPcs: false, adobeGamma: true }
  if (settings.profile === 'custom-rgb' && settings.customMatrix?.length === 9) {
    return { matrix: settings.customMatrix, customPcs: true, adobeGamma: false }
  }
  return null
}

function sourceMatrix(doc: PsDocument): Mat3 {
  return doc.workingColorSpace === 'display-p3' ? P3_TO_XYZ : SRGB_TO_XYZ
}

/** Naive CMYK -> display-RGB preview conversion (no GCR/UCR decomposition):
 *  R = (1-C)(1-K), G = (1-M)(1-K), B = (1-Y)(1-K), channels in [0,1].
 *  Photoshop's CMYK proof preview uses profile-aware decomposition; this is the
 *  documented approximation for CLUT-only destinations until a decomposition
 *  model lands. Identity behavior: white ink (0,0,0,0) -> white, full black
 *  (0,0,0,1) -> black, (0,1,1,0) -> red. */
export function cmykToRgbPreview(cmyk: number[]): [number, number, number] {
  const c = clamp01(cmyk[0] ?? 0)
  const m = clamp01(cmyk[1] ?? 0)
  const y = clamp01(cmyk[2] ?? 0)
  const k = clamp01(cmyk[3] ?? 0)
  return [clamp01((1 - c) * (1 - k)), clamp01((1 - m) * (1 - k)), clamp01((1 - y) * (1 - k))]
}

/** D50-adapted XYZ (Y-normalised) -> Lab normalised for ICC CLUT table input:
 *  L* / 100, (a* + 128) / 256, (b* + 128) / 256 — the encoding Lab-PCS tables
 *  use (verified against GRACoL2006/RSWOP/SWOP B2A: white -> (1, 0.5, 0.5),
 *  a*=0/b*=0 -> 0.5, black -> (0, 0.5, 0.5)). */
export function xyzToLabNormalized(xyz: [number, number, number]): [number, number, number] {
  const Xn = 0.9642, Yn = 1.0, Zn = 0.8249 // D50
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 4 / 29)
  const fx = f(xyz[0] / Xn), fy = f(xyz[1] / Yn), fz = f(xyz[2] / Zn)
  const L = 116 * fy - 16
  const a = 500 * (fx - fy)
  const b = 200 * (fy - fz)
  return [clamp01(L / 100), clamp01((a + 128) / 256), clamp01((b + 128) / 256)]
}

function compressToGamut(v: [number, number, number], intent: ProofSettings['intent']): [number, number, number] {
  if (intent === 'relative' || intent === 'absolute') return [clamp01(v[0]), clamp01(v[1]), clamp01(v[2])]
  let lo=Math.min(v[0],v[1],v[2]), hi=Math.max(v[0],v[1],v[2])
  if (lo >= 0 && hi <= 1) return v
  // Perceptual/saturation approximation: preserve hue relationships by fitting
  // the whole triplet into destination range rather than clipping channels.
  const span=Math.max(1e-9,hi-lo)
  let out: [number,number,number]=[(v[0]-lo)/span,(v[1]-lo)/span,(v[2]-lo)/span]
  if (intent === 'perceptual') {
    out=[.04+.92*out[0],.04+.92*out[1],.04+.92*out[2]]
  }
  return out
}

export function proofRgb(
  rgb: [number,number,number],
  srcMatrix: Mat3,
  settings: ProofSettings,
): { rgb: [number,number,number]; out: boolean } {
  // Loaded CMYK (CLUT-only) destination: PCS -> device through the profile's
  // B2A inverse CLUT; 4-channel ink becomes a display preview. Lab PCS
  // (header offset 20) takes Lab-normalised input. Intent selects the matching
  // table variant (B2A1/A2B1 perceptual, B2A2/A2B2 saturation, absolute falls
  // back to the B2A0/A2B0 relative variant); missing variants fall back to the
  // relative table. Falls through to the analytic path when the key is unknown
  // or there is no usable inverse CLUT.
  if (settings.profile === 'custom-cmyk' && settings.customIccKey) {
    const loaded = loadedIcc.get(settings.customIccKey)
    if (loaded) {
      const invClut = (settings.intent === 'perceptual' ? loaded.invClutsByIntent.perceptual
        : settings.intent === 'saturation' ? loaded.invClutsByIntent.saturation
        : null) ?? loaded.invClut
      const dstClut = (settings.intent === 'perceptual' ? loaded.clutsByIntent.perceptual
        : settings.intent === 'saturation' ? loaded.clutsByIntent.saturation
        : null) ?? loaded.clut
      if (invClut && invClut.outCh >= 3) {
        // srcMatrix is the browser-space D65 XYZ matrix; the profile's B2A table
        // is D50, so the D65 -> D50 adaptation must run (customPcs) before the
        // Lab normalisation — without it white/gray proofs come out tinted.
        return proofRgbIcc(rgb, srcMatrix, IDENTITY_MAT3, true, loaded.trc, settings.intent, dstClut, invClut, loaded.pcsIlluminant === 'Lab ')
      }
    }
  }
  const target=profileMatrix(settings)
  if (!target) return { rgb, out:false }
  // Real ICC simulation for a loaded custom matrix RGB profile: source->
  // PCS->destination through the profile's actual matrix/TRC. Built-in RGB
  // proofs (sRGB / P3 / Adobe RGB) and the SWOP/Gray presets keep the analytic
  // approximation below.
  if (settings.profile === 'custom-rgb' && settings.customMatrix?.length === 9) {
    const dstTrc = trcByMatrix.get(JSON.stringify(settings.customMatrix)) ?? null
    const key = JSON.stringify(settings.customMatrix)
    const dstClut = clutByMatrix.get(key) ?? null
    return proofRgbIcc(rgb, srcMatrix, target.matrix, target.customPcs, dstTrc, settings.intent, dstClut)
  }
  let xyz=mul(srcMatrix,[srgbDecode(rgb[0]),srgbDecode(rgb[1]),srgbDecode(rgb[2])])
  if (target.customPcs) xyz=mul(D65_TO_D50,xyz)
  const inverse=inv(target.matrix)
  if (!inverse) return { rgb, out:false }
  let dev=mul(inverse,xyz)
  if (target.adobeGamma) {
    // matrix operates on linear values; gamma is applied only when representing
    // target device values before the round trip.
    dev=[adobeDecode(adobeEncode(dev[0])),adobeDecode(adobeEncode(dev[1])),adobeDecode(adobeEncode(dev[2]))]
  }
  const out=dev.some(v=>v < -1e-5 || v > 1.00001)
  dev=compressToGamut(dev,settings.intent)
  let proofXyz=mul(target.matrix,dev)
  if (target.customPcs) proofXyz=mul(D50_TO_D65,proofXyz)
  const srcInv=inv(srcMatrix) ?? inv(SRGB_TO_XYZ)!
  let back=mul(srcInv,proofXyz)
  if (settings.blackPointCompensation) {
    back=[Math.max(0,back[0]),Math.max(0,back[1]),Math.max(0,back[2])]
  }
  return { rgb:[srgbEncode(back[0]),srgbEncode(back[1]),srgbEncode(back[2])], out }
}

function proofCmyk(rgb: [number,number,number], settings: ProofSettings): { rgb:[number,number,number]; out:boolean } {
  const r=srgbDecode(rgb[0]), g=srgbDecode(rgb[1]), b=srgbDecode(rgb[2])
  let c=1-r, m=1-g, y=1-b
  let k=Math.min(c,m,y)*.88
  c=Math.max(0,c-k); m=Math.max(0,m-k); y=Math.max(0,y-k)
  let total=c+m+y+k
  const out=total > 3.0 || Math.max(c,m,y,k) > 1
  if (total > 3.0) {
    const scale=(3.0-k)/Math.max(1e-9,c+m+y)
    c*=scale; m*=scale; y*=scale
    total=c+m+y+k
  }
  // Approximate coated SWOP ink/paper response and dot gain.
  const dot=(v:number)=>Math.pow(clamp01(v),.88)
  c=dot(c);m=dot(m);y=dot(y);k=dot(k)
  let rr=(1-c)*(1-k), gg=(1-m)*(1-k), bb=(1-y)*(1-k)
  if (settings.blackPointCompensation) {
    rr=.012+.988*rr; gg=.012+.988*gg; bb=.012+.988*bb
  }
  return { rgb:[srgbEncode(rr),srgbEncode(gg),srgbEncode(bb)],out }
}

function proofGray(rgb:[number,number,number]): { rgb:[number,number,number];out:boolean } {
  const r=srgbDecode(rgb[0]),g=srgbDecode(rgb[1]),b=srgbDecode(rgb[2])
  const y=.2126*r+.7152*g+.0722*b
  // Approximate Gray Gamma 2.2 with 20% dot gain.
  const ink=1-y
  const dot=Math.min(1,ink + .2*ink*(1-ink))
  const gray=srgbEncode(1-dot)
  const chroma=Math.max(r,g,b)-Math.min(r,g,b)
  return {rgb:[gray,gray,gray],out:chroma>.08}
}

function applyPaper(rgb:[number,number,number]): [number,number,number] {
  const paper:[number,number,number]=[.965,.952,.91]
  return [
    .035*paper[0]+.965*rgb[0],
    .035*paper[1]+.965*rgb[1],
    .035*paper[2]+.965*rgb[2],
  ]
}

function settingsKey(s: ProofSettings): string {
  return JSON.stringify(s)
}

export function proofDisplayCanvas(doc: PsDocument, source: HTMLCanvasElement): HTMLCanvasElement {
  const settings={...DEFAULT_PROOF_SETTINGS,...doc.proof}
  if (!settings.enabled && !settings.gamutWarning) return source
  const key=settingsKey(settings)
  const cached=proofCache.get(doc)
  if (cached && cached.source===source && cached.epoch===doc._epoch && cached.key===key) return cached.canvas

  const out=createCanvas(source.width,source.height)
  const src=getImageData(source)
  const image=new ImageData(new Uint8ClampedArray(src.data),src.width,src.height)
  const d=image.data
  const srcMatrix=sourceMatrix(doc)
  const warning=gamutWarningRgb(settings)

  for(let i=0;i<d.length;i+=4){
    if(d[i+3]===0) continue
    const input:[number,number,number]=[d[i]/255,d[i+1]/255,d[i+2]/255]
    let result:{rgb:[number,number,number];out:boolean}
    if(settings.profile==='cmyk-swop') result=proofCmyk(input,settings)
    else if(settings.profile==='gray-20') result=proofGray(input)
    else result=proofRgb(input,srcMatrix,settings)

    let rgb=settings.enabled ? result.rgb : input
    if(settings.enabled && settings.simulatePaperColor) rgb=applyPaper(rgb)
    if(settings.gamutWarning && result.out) rgb=warning
    d[i]=Math.round(clamp01(rgb[0])*255)
    d[i+1]=Math.round(clamp01(rgb[1])*255)
    d[i+2]=Math.round(clamp01(rgb[2])*255)
  }
  ctx2d(out).putImageData(image,0,0)
  proofCache.set(doc,{source,epoch:doc._epoch,key,canvas:out})
  return out
}

function sig(bytes:Uint8Array,offset:number):string{
  if(offset<0||offset+4>bytes.length)return ''
  return String.fromCharCode(bytes[offset],bytes[offset+1],bytes[offset+2],bytes[offset+3])
}
function s15Fixed16(view:DataView,offset:number):number{return view.getInt32(offset,false)/65536}

export function parseMatrixRgbIcc(bytes:Uint8Array,fileName='Custom RGB ICC'): {
  name:string
  matrix:[number,number,number,number,number,number,number,number,number]
  trc: { r: Trc; g: Trc; b: Trc } | null
}|null {
  if(bytes.length<132||sig(bytes,36)!=='acsp'||sig(bytes,16)!=='RGB ')return null
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const count=Math.min(2048,view.getUint32(128,false))
  const xyz:Record<string,[number,number,number]>={}
  const trc: Record<string,Trc> = {}
  let profileName=fileName.replace(/\.(icc|icm)$/i,'')||'Custom RGB ICC'
  for(let i=0;i<count;i++){
    const p=132+i*12
    if(p+12>bytes.length)break
    const tag=sig(bytes,p), off=view.getUint32(p+4,false), size=view.getUint32(p+8,false)
    if(off<0||size<0||off+size>bytes.length)continue
    if((tag==='rXYZ'||tag==='gXYZ'||tag==='bXYZ')&&size>=20&&sig(bytes,off)==='XYZ '){
      xyz[tag]=[s15Fixed16(view,off+8),s15Fixed16(view,off+12),s15Fixed16(view,off+16)]
    } else if((tag==='rTRC'||tag==='gTRC'||tag==='bTRC')&&size>=12){
      const parsed=trcFromCurv(bytes,off,size) ?? trcFromPara(bytes,off,size)
      if(parsed) trc[tag]=parsed
    } else if(tag==='desc'&&size>=13&&sig(bytes,off)==='desc'){
      const n=Math.min(view.getUint32(off+8,false),size-12)
      if(n>1){
        let text=''
        for(let q=0;q<n-1&&off+12+q<bytes.length;q++)text+=String.fromCharCode(bytes[off+12+q])
        if(text.trim())profileName=text.trim()
      }
    }
  }
  if(!xyz.rXYZ||!xyz.gXYZ||!xyz.bXYZ)return null
  const profileTrc = trc.rTRC && trc.gTRC && trc.bTRC ? { r: trc.rTRC, g: trc.gTRC, b: trc.bTRC } : null
  const result: { name: string; matrix: Mat3; trc: { r: Trc; g: Trc; b: Trc } | null } = {
    name: profileName,
    matrix: [
      xyz.rXYZ[0], xyz.gXYZ[0], xyz.bXYZ[0],
      xyz.rXYZ[1], xyz.gXYZ[1], xyz.bXYZ[1],
      xyz.rXYZ[2], xyz.gXYZ[2], xyz.bXYZ[2],
    ],
    trc: profileTrc,
  }
  if (profileTrc) trcByMatrix.set(JSON.stringify(result.matrix), profileTrc)
  const clut = iccProfileClutFromBytes(bytes)
  if (clut) clutByMatrix.set(JSON.stringify(result.matrix), clut)
  return result
}

/** Parse any ICC profile — matrix, TRC and CLUT — in one pass. Unlike
 *  parseMatrixRgbIcc, no RGB matrix is required: CLUT-only profiles (e.g. CMYK
 *  print profiles whose A2B0 tag carries an mft2 CLUT) return matrix: null with
 *  the CLUT parsed — the metadata parity gap that blocked CMYK profiles from
 *  being inspected at all. Device class is read from the header (offset 16). */
export function parseIccProfileBytes(bytes: Uint8Array, fileName = 'Custom ICC'): {
  name: string
  deviceClass: string | null
  /** PCS illuminant from header offset 20: 'XYZ ' or 'Lab '. Lab PCS takes
   *  Lab-normalised CLUT input (see xyzToLabNormalized / proofRgbIcc). */
  pcsIlluminant: 'XYZ ' | 'Lab ' | null
  matrix: Mat3 | null
  trc: { r: Trc; g: Trc; b: Trc } | null
  clut: IccClut | null
  /** PCS->device CLUT from the B2A0/B2A1/B2A2 tags (mft1 8-bit or mft2) */
  invClut: IccClut | null
  /** Intent-keyed variants: relative = A2B0/B2A0, perceptual = A2B1/B2A1,
   *  saturation = A2B2/B2A2 (null when the profile lacks the variant). */
  clutsByIntent: { relative: IccClut | null; perceptual: IccClut | null; saturation: IccClut | null }
  invClutsByIntent: { relative: IccClut | null; perceptual: IccClut | null; saturation: IccClut | null }
} | null {
  if (bytes.length < 132 || sig(bytes, 36) !== 'acsp') return null
  const deviceClass = sig(bytes, 16)
  if (deviceClass !== 'RGB ' && deviceClass !== 'CMYK' && deviceClass !== 'GRAY ') return null
  const pcsRaw = sig(bytes, 20)
  const pcsIlluminant = pcsRaw === 'XYZ ' || pcsRaw === 'Lab ' ? pcsRaw : null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = Math.min(2048, view.getUint32(128, false))
  const xyz: Record<string, [number, number, number]> = {}
  const trc: Record<string, Trc> = {}
  let profileName = fileName.replace(/\.(icc|icm)$/i, '') || 'Custom ICC'
  for (let i = 0; i < count; i++) {
    const p = 132 + i * 12
    if (p + 12 > bytes.length) break
    const tag = sig(bytes, p), off = view.getUint32(p + 4, false), size = view.getUint32(p + 8, false)
    if (off < 0 || size < 0 || off + size > bytes.length) continue
    if ((tag === 'rXYZ' || tag === 'gXYZ' || tag === 'bXYZ') && size >= 20 && sig(bytes, off) === 'XYZ ') {
      xyz[tag] = [s15Fixed16(view, off + 8), s15Fixed16(view, off + 12), s15Fixed16(view, off + 16)]
    } else if ((tag === 'rTRC' || tag === 'gTRC' || tag === 'bTRC') && size >= 12) {
      const parsed = trcFromCurv(bytes, off, size) ?? trcFromPara(bytes, off, size)
      if (parsed) trc[tag] = parsed
    } else if (tag === 'desc' && size >= 13 && sig(bytes, off) === 'desc') {
      const n = Math.min(view.getUint32(off + 8, false), size - 12)
      if (n > 1) {
        let text = ''
        for (let q = 0; q < n - 1 && off + 12 + q < bytes.length; q++) text += String.fromCharCode(bytes[off + 12 + q])
        if (text.trim()) profileName = text.trim()
      }
    }
  }
  const matrix = xyz.rXYZ && xyz.gXYZ && xyz.bXYZ
    ? [xyz.rXYZ[0], xyz.gXYZ[0], xyz.bXYZ[0], xyz.rXYZ[1], xyz.gXYZ[1], xyz.bXYZ[1], xyz.rXYZ[2], xyz.gXYZ[2], xyz.bXYZ[2]] as Mat3
    : null
  const trcOut = trc.rTRC && trc.gTRC && trc.bTRC ? { r: trc.rTRC, g: trc.gTRC, b: trc.bTRC } : null
  const clutsByIntent = iccProfileClutsByIntent(bytes)
  const invClutsByIntent = iccProfileClutsByIntent(bytes, 'bToA')
  return { name: profileName, deviceClass, pcsIlluminant, matrix, trc: trcOut,
    clut: clutsByIntent.relative ?? iccProfileClutFromBytes(bytes),
    invClut: invClutsByIntent.relative ?? iccProfileClutFromBytes(bytes, 'bToA'),
    clutsByIntent, invClutsByIntent }
}

/** Read the RGB PCS matrix (rXYZ/gXYZ/bXYZ, row-major) from ICC profile bytes. */
export function iccProfileMatrixFromBytes(bytes: Uint8Array): Mat3 | null {
  const parsed = parseMatrixRgbIcc(bytes)
  return parsed ? parsed.matrix : null
}

/** Read the per-channel TRC (rTRC/gTRC/bTRC) from ICC profile bytes. */
export function iccProfileTrtFromBytes(bytes: Uint8Array): { r: Trc; g: Trc; b: Trc } | null {
  const parsed = parseMatrixRgbIcc(bytes)
  return parsed ? parsed.trc : null
}

/** A parsed ICC 'mft2' CLUT: grid dimensions, channel counts and the raw table.
 *  Foundation for real-ICC proofing. */
export interface IccClut {
  inCh: number
  outCh: number
  /** grid points per input axis (mft2 stores one count shared by all axes) */
  grid: [number, number, number]
  /** embedded 3x3 s15Fixed16 matrix (9 values, row-major); applied at sample
   *  time only when inCh === 3 and it is not the identity (lcms semantics) */
  matrix: number[] | null
  /** outCh values per grid point, row-major over grid[0]xgrid[1]xgrid[2] */
  data: Float64Array
  /** per-input-channel curve samples (normalised [0,1]); applied between the
   *  matrix and the CLUT lookup (lcms pipeline order: matrix -> input tables ->
   *  CLUT -> output tables). null when the tag carries no input curves. */
  inCurves: number[][] | null
  /** per-output-channel curve samples (normalised); applied after the CLUT lookup. */
  outCurves: number[][] | null
  /** per-output-channel [min,max] over the whole table, for gamut testing */
  bounds: [number, number, number, number, number, number]
}

/** Parse one mft1/mft2 CLUT tag body; null when the layout arithmetic does not
 *  close on the declared tag size (truncated/exotic payloads are rejected).
 *  mft2 (16-bit, Little-CMS Type_LUT16_Read): 8-byte base (sig+reserved) +
 *  inCh/outCh/CLUTpoints/pad + 3x3 s15Fixed16 matrix + InputEntries/OutputEntries
 *  u16 + inCh*InputEntries u16 curves + outCh*CLUTpoints^inCh u16 CLUT +
 *  outCh*OutputEntries u16 curves (52-byte header).
 *  mft1 (8-bit, Type_LUT8_Read): same base/channels/matrix, then fixed 256-entry
 *  u8 curves per channel (no entry-count fields) + u8 CLUT samples (48-byte header).
 *  Verified against real profiles: GRACoL2006/RSWOP/SWOP/test1 A2B0 mft2 tags and
 *  SWOP/test1 B2A0 mft1 tags all close exactly on their declared sizes. */
function parseClutTagBody(bytes: Uint8Array, off: number, size: number): IccClut | null {
  const type = sig(bytes, off)
  if (type !== 'mft1' && type !== 'mft2') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const inCh = bytes[off + 8]
  const outCh = bytes[off + 9]
  const pts = bytes[off + 10]
  if (inCh < 1 || inCh > 4 || outCh < 1 || outCh > 4) return null
  if (pts === 0 || pts === 1) return null // 0 = no CLUT; 1 is invalid (spec/lcms)
  const matrix: number[] = []
  for (let m = 0; m < 9; m++) matrix.push(view.getInt32(off + 12 + m * 4, false) / 65536)
  const clutCount = outCh * Math.pow(pts, inCh)
  let header: number
  let inCurves: number
  let outCurves: number
  let sampleBytes: number
  let scale: number
  if (type === 'mft2') {
    const inE = view.getUint16(off + 48, false)
    const outE = view.getUint16(off + 50, false)
    if (inE > 0x7FFF || outE > 0x7FFF) return null
    header = 52
    inCurves = inCh * inE * 2
    outCurves = outCh * outE * 2
    sampleBytes = 2
    scale = 65535
  } else {
    header = 48
    inCurves = inCh * 256
    outCurves = outCh * 256
    sampleBytes = 1
    scale = 255
  }
  if (header + inCurves + clutCount * sampleBytes + outCurves !== size) return null
  const dataStart = off + header + inCurves
  if (dataStart + clutCount * sampleBytes > off + size) return null
  // Curve samples (normalised). lcms reads them as pipeline stages; identity
  // ramps interpolate exactly, so identity-curve fixtures are unaffected.
  const readCurve = (start: number, chCount: number, entries: number): number[][] | null => {
    if (entries <= 0) return null
    const curves: number[][] = []
    for (let ch = 0; ch < chCount; ch++) {
      const arr = new Array(entries)
      for (let j = 0; j < entries; j++) {
        arr[j] = sampleBytes === 2 ? view.getUint16(start + (ch * entries + j) * 2, false) / scale : bytes[start + ch * entries + j] / scale
      }
      curves.push(arr)
    }
    return curves
  }
  const inCurveData = readCurve(off + header, inCh, type === 'mft2' ? view.getUint16(off + 48, false) : 256)
  const outCurveData = readCurve(dataStart + clutCount * sampleBytes, outCh, type === 'mft2' ? view.getUint16(off + 50, false) : 256)
  const data = new Float64Array(clutCount)
  const bounds: [number, number, number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]
  for (let s = 0; s < clutCount; s++) {
    const v = sampleBytes === 2 ? view.getUint16(dataStart + s * 2, false) / scale : bytes[dataStart + s] / scale
    data[s] = v
    const c = s % outCh
    if (v < bounds[c * 2]) bounds[c * 2] = v
    if (v > bounds[c * 2 + 1]) bounds[c * 2 + 1] = v
  }
  return { inCh, outCh, grid: [pts, pts, pts], matrix, data, inCurves: inCurveData, outCurves: outCurveData, bounds }
}

/** Read a CLUT from ICC profile bytes; null when absent/invalid.
 *  direction 'aToB' (default): device->PCS — any tag whose data starts with 'mft2'
 *  qualifies regardless of its tag-table name (real profiles name these tags
 *  A2B0/A2B1/A2B2; the data signature identifies the type).
 *  direction 'bToA': PCS->device — the spec names these tags B2A0/B2A1/B2A2 in the
 *  tag table; both mft1 (8-bit, common for B2A in SWOP-family profiles) and mft2
 *  encodings are accepted. */
export function iccProfileClutFromBytes(bytes: Uint8Array, direction: 'aToB' | 'bToA' = 'aToB'): IccClut | null {
  if (bytes.length < 132) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = Math.min(2048, view.getUint32(128, false))
  for (let i = 0; i < count; i++) {
    const p = 132 + i * 12
    if (p + 12 > bytes.length) break
    const off = view.getUint32(p + 4, false)
    const size = view.getUint32(p + 8, false)
    if (off < 0 || size < 48 || off + size > bytes.length) continue
    if (direction === 'bToA') {
      const tagName = sig(bytes, p)
      if (tagName !== 'B2A0' && tagName !== 'B2A1' && tagName !== 'B2A2') continue
    } else if (sig(bytes, off) !== 'mft2') continue
    const parsed = parseClutTagBody(bytes, off, size)
    if (parsed) return parsed
  }
  return null
}

/** Intent-keyed CLUT variants parsed in one tag-table pass: B2A0/A2B0 ->
 *  relative (absolute colorimetric falls back here; A2B3 is rare),
 *  A2B1/B2A1 -> perceptual, A2B2/B2A2 -> saturation; missing slots stay null.
 *  direction 'aToB' also accepts any unnamed mft2 tag into the relative slot
 *  (the legacy iccProfileClutFromBytes behaviour). First tag per slot wins. */
export function iccProfileClutsByIntent(bytes: Uint8Array, direction: 'aToB' | 'bToA' = 'aToB'): {
  relative: IccClut | null; perceptual: IccClut | null; saturation: IccClut | null
} {
  const out = { relative: null as IccClut | null, perceptual: null as IccClut | null, saturation: null as IccClut | null }
  if (bytes.length < 132) return out
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = Math.min(2048, view.getUint32(128, false))
  for (let i = 0; i < count; i++) {
    const p = 132 + i * 12
    if (p + 12 > bytes.length) break
    const off = view.getUint32(p + 4, false)
    const size = view.getUint32(p + 8, false)
    if (off < 0 || size < 48 || off + size > bytes.length) continue
    const tagName = sig(bytes, p)
    let slot: 'relative' | 'perceptual' | 'saturation' | null = null
    if (direction === 'bToA') {
      if (tagName === 'B2A0') slot = 'relative'
      else if (tagName === 'B2A1') slot = 'perceptual'
      else if (tagName === 'B2A2') slot = 'saturation'
    } else {
      if (sig(bytes, off) !== 'mft2') continue
      if (tagName === 'A2B0') slot = 'relative'
      else if (tagName === 'A2B1') slot = 'perceptual'
      else if (tagName === 'A2B2') slot = 'saturation'
      else if (!out.relative) slot = 'relative'
    }
    if (!slot || out[slot]) continue
    const parsed = parseClutTagBody(bytes, off, size)
    if (parsed) out[slot] = parsed
  }
  return out
}

/** Linear interpolation of normalised curve samples; an identity ramp (j/(n-1))
 *  interpolates exactly, so identity curves are a no-op at every input. */
function curveApply(curve: number[] | undefined, t: number): number {
  if (!curve || curve.length === 0) return t
  if (curve.length === 1) return curve[0]
  const x = clamp01(t) * (curve.length - 1)
  const i0 = Math.min(Math.floor(x), curve.length - 2)
  const f = x - i0
  return curve[i0] * (1 - f) + curve[i0 + 1] * f
}

/** Trilinear forward sample of an mft2 CLUT. `rgb01` is normalised device input
 *  in [0,1]; returns `outCh` interpolated values (for an RGB->PCS CLUT, XYZ).
 *  The embedded 3x3 matrix is applied first when inCh === 3 and it is not the
 *  identity (lcms Type_LUT16 semantics); clamped to [0,1] like the grid lookup. */
export function clutSample(clut: IccClut, rgb01: [number, number, number]): number[] {
  const [g0, g1, g2] = clut.grid
  let ix = clamp01(rgb01[0])
  let iy = clamp01(rgb01[1])
  let iz = clamp01(rgb01[2])
  if (clut.inCh === 3 && clut.matrix) {
    const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = clut.matrix
    const ident = Math.abs(m0 - 1) < 1e-6 && Math.abs(m4 - 1) < 1e-6 && Math.abs(m8 - 1) < 1e-6 &&
      Math.abs(m1) < 1e-6 && Math.abs(m2) < 1e-6 && Math.abs(m3) < 1e-6 && Math.abs(m5) < 1e-6 && Math.abs(m6) < 1e-6 && Math.abs(m7) < 1e-6
    if (!ident) {
      const nx = m0 * ix + m1 * iy + m2 * iz
      const ny = m3 * ix + m4 * iy + m5 * iz
      const nz = m6 * ix + m7 * iy + m8 * iz
      ix = clamp01(nx)
      iy = clamp01(ny)
      iz = clamp01(nz)
    }
  }
  // Input curves (lcms pipeline order: matrix -> input tables -> CLUT -> output tables).
  if (clut.inCurves) {
    ix = curveApply(clut.inCurves[0], ix)
    iy = curveApply(clut.inCurves[1] ?? clut.inCurves[0], iy)
    iz = curveApply(clut.inCurves[2] ?? clut.inCurves[0], iz)
  }
  const fx = ix * (g0 - 1)
  const fy = iy * (g1 - 1)
  const fz = iz * (g2 - 1)
  const x0 = Math.min(Math.floor(fx), g0 - 1)
  const y0 = Math.min(Math.floor(fy), g1 - 1)
  const z0 = Math.min(Math.floor(fz), g2 - 1)
  const x1 = Math.min(x0 + 1, g0 - 1)
  const y1 = Math.min(y0 + 1, g1 - 1)
  const z1 = Math.min(z0 + 1, g2 - 1)
  const tx = fx - x0, ty = fy - y0, tz = fz - z0
  const out = new Array(clut.outCh).fill(0)
  const at = (x: number, y: number, z: number, c: number) => clut.data[(x * g1 * g2 + y * g2 + z) * clut.outCh + c]
  for (let c = 0; c < clut.outCh; c++) {
    const c000 = at(x0, y0, z0, c), c100 = at(x1, y0, z0, c)
    const c010 = at(x0, y1, z0, c), c110 = at(x1, y1, z0, c)
    const c001 = at(x0, y0, z1, c), c101 = at(x1, y0, z1, c)
    const c011 = at(x0, y1, z1, c), c111 = at(x1, y1, z1, c)
    const lx0 = c000 + (c100 - c000) * tx
    const lx1 = c010 + (c110 - c010) * tx
    const lx2 = c001 + (c101 - c001) * tx
    const lx3 = c011 + (c111 - c011) * tx
    const ly0 = lx0 + (lx1 - lx0) * ty
    const ly1 = lx2 + (lx3 - lx2) * ty
    out[c] = ly0 + (ly1 - ly0) * tz
  }
  // Output curves (post-CLUT device response, e.g. dot gain).
  if (clut.outCurves) {
    for (let c = 0; c < clut.outCh; c++) out[c] = curveApply(clut.outCurves[c] ?? clut.outCurves[0], out[c])
  }
  return out
}

/** Inverse forward sample: find the device input (0-1) whose CLUT output is
 *  closest to `out` (PCS values). Coarse grid search then local refinement.
 *  This is the PCS->device direction proofing needs; real-profile validation and
 *  wiring into proofRgbIcc are the documented follow-up. */
export function clutInverseSample(clut: IccClut, out: number[], steps = 16): [number, number, number] {
  const n = Math.max(2, Math.floor(steps))
  const dist = (a: number[]): number => {
    let s = 0
    for (let i = 0; i < clut.outCh && i < out.length; i++) { const d = a[i] - out[i]; s += d * d }
    return s
  }
  let best: [number, number, number] = [0, 0, 0]
  let bestDist = Infinity
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    const cand: [number, number, number] = [i / (n - 1), j / (n - 1), k / (n - 1)]
    const d = dist(clutSample(clut, cand))
    if (d < bestDist) { bestDist = d; best = cand }
  }
  let step = 1 / (n - 1)
  for (let it = 0; it < 32; it++) {
    let improved = false
    const dirs: [number, number, number][] = [[step,0,0],[-step,0,0],[0,step,0],[0,-step,0],[0,0,step],[0,0,-step]]
    for (const [dx, dy, dz] of dirs) {
      const cand: [number, number, number] = [clamp01(best[0]+dx), clamp01(best[1]+dy), clamp01(best[2]+dz)]
      const d = dist(clutSample(clut, cand))
      if (d < bestDist) { bestDist = d; best = cand; improved = true }
    }
    if (!improved) { step *= 0.5; if (step < 1e-4) break }
  }
  return best
}

/** Gamut hull of a device profile: the convex polygon traced by the A2B table's
 *  PCS outputs in the (channel 1, channel 2) plane — (a*, b*) normalised for
 *  Lab-PCS profiles — plus the channel-0 (L*) range seen. A source point
 *  outside the hull cannot be produced by any ink combination, so it is
 *  out-of-gamut. Samples every table point (output curves applied; stride
 *  caps huge tables at ~20k points). The hull of samples is a subset of the
 *  true gamut's convex hull, so convex gamuts never over-warn; concave
 *  boundaries may under-warn slightly — the standard approximation for print
 *  gamut warnings. Cached per CLUT object. */
export interface IccGamutHull {
  /** (channel 1, channel 2) normalised polygon vertices (monotone-chain order). */
  polygon: [number, number][]
  /** channel-0 (L*) range over the samples. */
  lMin: number
  lMax: number
}

const hullCache = new WeakMap<IccClut, IccGamutHull | null>()

export function iccGamutHull(clut: IccClut): IccGamutHull | null {
  if (clut.outCh < 3) return null
  const cached = hullCache.get(clut)
  if (cached !== undefined) return cached
  const total = clut.grid[0] ** clut.inCh
  const stride = total > 20000 ? Math.ceil(total / 20000) : 1
  const abPoints: [number, number][] = []
  let lMin = 2
  let lMax = -1
  for (let idx = 0; idx < total; idx += stride) {
    const base = idx * clut.outCh
    const l = clut.outCurves ? curveApply(clut.outCurves[0], clut.data[base]) : clut.data[base]
    const a = clut.outCurves ? curveApply(clut.outCurves[1] ?? clut.outCurves[0], clut.data[base + 1]) : clut.data[base + 1]
    const b = clut.outCurves ? curveApply(clut.outCurves[2] ?? clut.outCurves[0], clut.data[base + 2]) : clut.data[base + 2]
    abPoints.push([a, b])
    if (l < lMin) lMin = l
    if (l > lMax) lMax = l
  }
  const hull: IccGamutHull = { polygon: convexHull2(abPoints), lMin, lMax }
  hullCache.set(clut, hull)
  return hull
}

/** Monotone-chain convex hull; collinear points are dropped. */
function convexHull2(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1])
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: [number, number][] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: [number, number][] = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return lower.concat(upper)
}

/** Ray-casting point-in-polygon test. */
function pointInPolygon(pt: [number, number], poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** True when a normalised PCS point (L*, a*, b* encoding) lies inside the hull:
 *  channel 0 within [lMin, lMax] plus a small margin, (channel 1, channel 2)
 *  inside the polygon or within edgeMargin of one of its edges. The edge
 *  tolerance absorbs sampling/boundary noise so in-gamut points on the boundary
 *  never trigger a false gamut warning (under-warning near concave boundaries
 *  is the documented direction of this approximation). */
export function inGamut(hull: IccGamutHull, lab: [number, number, number], lMargin = 0.02, edgeMargin = 0.01): boolean {
  if (lab[0] < hull.lMin - lMargin || lab[0] > hull.lMax + lMargin) return false
  const pt: [number, number] = [lab[1], lab[2]]
  if (pointInPolygon(pt, hull.polygon)) return true
  for (let i = 0, j = hull.polygon.length - 1; i < hull.polygon.length; j = i++) {
    if (segDist(pt, hull.polygon[j], hull.polygon[i]) <= edgeMargin) return true
  }
  return false
}

/** Distance from point p to segment a-b. */
function segDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2))
  const qx = a[0] + t * dx - p[0], qy = a[1] + t * dy - p[1]
  return Math.sqrt(qx * qx + qy * qy)
}
