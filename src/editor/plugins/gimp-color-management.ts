'use client'
import type { PsDocument } from '../types'
import { iccProfileMatrixFromBytes, iccProfileTrtFromBytes, type Mat3, type Trc } from '../engine/color-proof'
// GIMP-style Color Management
// ICC profile support, color space conversions, soft proofing

export type ColorSpace = 'sRGB' | 'AdobeRGB' | 'ProPhotoRGB' | 'Rec2020' | 'Rec709' | 'DCI-P3' | 'Gray' | 'CMYK' | 'Lab'

export interface ICCProfile {
  name: string
  data: ArrayBuffer
  colorSpace: ColorSpace
  description: string
  manufacturer: string
  model: string
  copyright: string
}

export interface ColorManagedImage {
  canvas: HTMLCanvasElement
  profile: ICCProfile | null
  assignedProfile: ICCProfile | null // the profile we're treating it as
}

// ============================================================
// ICC profile matrix / TRC accessors (matrix+TRC simulation)
// ============================================================

/** Read the RGB PCS matrix (rXYZ/gXYZ/bXYZ, row-major) from an ICC profile's
 *  embedded bytes. Returns null when the profile carries no usable matrix data.
 *  Matrix+TRC only: no CLUT/LUT. */
export function getProfileMatrix(profile: ICCProfile): Mat3 | null {
  if (!profile || !profile.data || profile.data.byteLength === 0) return null
  return iccProfileMatrixFromBytes(new Uint8Array(profile.data))
}

/** Read the per-channel TRC (rTRC/gTRC/bTRC) from an ICC profile's embedded bytes.
 *  Returns null when no usable transfer curves are present. */
export function getProfileTrt(profile: ICCProfile): { r: Trc; g: Trc; b: Trc } | null {
  if (!profile || !profile.data || profile.data.byteLength === 0) return null
  return iccProfileTrtFromBytes(new Uint8Array(profile.data))
}

export interface SoftProofConfig {
  intent: 'perceptual' | 'relative' | 'saturation' | 'absolute'
  blackPointCompensation: boolean
  simulatePaper: boolean
  simulateInk: boolean
}

// Built-in sRGB profile (simplified)
export const SRGB_PROFILE: ICCProfile = {
  name: 'sRGB IEC61966-2.1',
  data: new ArrayBuffer(0), // Would contain actual ICC profile bytes
  colorSpace: 'sRGB',
  description: 'Standard RGB color space',
  manufacturer: 'IEC',
  model: '61966-2.1',
  copyright: 'Copyright International Electrotechnical Commission',
}

// Built-in profiles
export const BUILT_IN_PROFILES: Record<string, ICCProfile> = {
  sRGB: SRGB_PROFILE,
  AdobeRGB: {
    name: 'Adobe RGB (1998)',
    data: new ArrayBuffer(0),
    colorSpace: 'AdobeRGB',
    description: 'Adobe RGB (1998)',
    manufacturer: 'Adobe',
    model: 'RGB (1998)',
    copyright: 'Copyright Adobe Systems Incorporated',
  },
  ProPhotoRGB: {
    name: 'ProPhoto RGB',
    data: new ArrayBuffer(0),
    colorSpace: 'ProPhotoRGB',
    description: 'ProPhoto RGB (ROMM RGB)',
    manufacturer: 'Kodak',
    model: 'ProPhoto RGB',
    copyright: 'Copyright Eastman Kodak Company',
  },
  Rec2020: {
    name: 'ITU-R BT.2020',
    data: new ArrayBuffer(0),
    colorSpace: 'Rec2020',
    description: 'Ultra HD TV color space',
    manufacturer: 'ITU',
    model: 'BT.2020',
    copyright: 'International Telecommunication Union',
  },
  DCI_P3: {
    name: 'DCI-P3',
    data: new ArrayBuffer(0),
    colorSpace: 'DCI-P3',
    description: 'Digital Cinema P3',
    manufacturer: 'DCI',
    model: 'P3',
    copyright: 'Digital Cinema Initiatives',
  },
  Gray: {
    name: 'Gray Gamma 2.2',
    data: new ArrayBuffer(0),
    colorSpace: 'Gray',
    description: 'Grayscale with gamma 2.2',
    manufacturer: 'GIMP',
    model: 'Gray Gamma 2.2',
    copyright: 'GIMP',
  },
}

// ============================================================
// Color space conversion matrices
// ============================================================

// Bradford adaptation matrix
const BRADFORD = [
  [0.8951, 0.2664, -0.1614],
  [-0.7502, 1.7135, 0.0367],
  [0.0389, -0.0685, 1.0296],
]

// sRGB to XYZ (D65)
const SRGB_TO_XYZ = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.0721750],
  [0.0193339, 0.1191920, 0.9503041],
]

// XYZ to sRGB (D65)
const XYZ_TO_SRGB = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.9692660, 1.8760108, 0.0415560],
  [0.0556434, -0.2040259, 1.0572252],
]

// Adobe RGB to XYZ (D65)
const ADOBERGB_TO_XYZ = [
  [0.5767309, 0.1855540, 0.1881852],
  [0.2973769, 0.6273491, 0.0752741],
  [0.0270343, 0.0706872, 0.9911085],
]

// XYZ to Adobe RGB linear — the verified inverse of ADOBERGB_TO_XYZ (inv*fwd is
// the identity; D65 white maps to [1,1,1]). Used for a true colorimetric
// Adobe RGB destination instead of the sRGB-inverse approximation.
const XYZ_TO_ADOBERGB = [
  [2.0413691, -0.5649466, -0.3446945],
  [-0.9692661, 1.8760109, 0.0415560],
  [0.0134473, -0.1183897, 1.0154096],
]

// ProPhoto RGB to XYZ (D50)
const PROPHOTO_TO_XYZ_D50 = [
  [0.7976749, 0.1351917, 0.0313534],
  [0.2880402, 0.7118741, 0.0000857],
  [0.0000000, 0.0000000, 0.8252100],
]

// XYZ (D50) to ProPhoto RGB linear — the verified inverse of PROPHOTO_TO_XYZ_D50
// (inv*fwd is the identity; D50 white maps to [1,1,1]). The source XYZ stage is
// D65, so the destination Bradford-adapts D65 -> D50 before this inverse.
const XYZ_TO_PROPHOTO = [
  [1.3459434, -0.2556075, -0.0511118],
  [-0.5445988, 1.5081673, 0.0205351],
  [0.0000000, 0.0000000, 1.2118128],
]

// Rec.2020 (BT.2020) to XYZ (D65) — derived from the BT.2020 primaries.
const REC2020_TO_XYZ = [
  [0.6369580, 0.1446169, 0.1688810],
  [0.2627002, 0.6779981, 0.0593017],
  [0.0000000, 0.0280727, 1.0609851],
]

// XYZ (D65) to Rec.2020 linear — the verified inverse of REC2020_TO_XYZ
// (inv*fwd is the identity; D65 white maps to [1,1,1]).
const XYZ_TO_REC2020 = [
  [1.7166512, -0.3556708, -0.2533663],
  [-0.6666844, 1.6164812, 0.0157685],
  [0.0176399, -0.0427706, 0.9421031],
]

// DCI-P3 to XYZ (D65) — derived from the DCI-P3 primaries.
const DCI_P3_TO_XYZ = [
  [0.4865709, 0.2656677, 0.1982173],
  [0.2289746, 0.6917385, 0.0792869],
  [0.0000000, 0.0451134, 1.0439444],
]

// XYZ (D65) to DCI-P3 linear — the verified inverse of DCI_P3_TO_XYZ
// (inv*fwd is the identity; D65 white maps to [1,1,1]).
const XYZ_TO_DCI_P3 = [
  [2.4934969, -0.9313836, -0.4027108],
  [-0.8294890, 1.7626641, 0.0236247],
  [0.0358458, -0.0761724, 0.9568845],
]

// Bradford white-point adaptation, precomposed as direct XYZ->XYZ matrices
// (identical constants to color-proof.ts): D50<->D65.
const BRADFORD_D50_TO_D65 = [
  [0.9555766, -0.0230393, 0.0631636],
  [-0.0282895, 1.0099416, 0.0210077],
  [0.0122982, -0.0204830, 1.3299098],
]
const BRADFORD_D65_TO_D50 = [
  [1.0478112, 0.0228866, -0.0501270],
  [0.0295424, 0.9904844, -0.0170491],
  [-0.0092345, 0.0150436, 0.7521316],
]
function adaptXYZ(xyz: number[], fromD50 = false, toD50 = false): number[] {
  if (fromD50 && !toD50) return multiplyMatrixVector(BRADFORD_D50_TO_D65, xyz)
  if (!fromD50 && toD50) return multiplyMatrixVector(BRADFORD_D65_TO_D50, xyz)
  return xyz
}

function multiplyMatrixVector(m: number[][], v: number[]): number[] {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ]
}

function sRGBToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function linearToSRGB(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
}

function adobeRGBToLinear(c: number): number {
  return Math.pow(c, 2.19921875) // 1/2.2 approx
}

function linearToAdobeRGB(c: number): number {
  // The true colorimetric matrix can yield tiny-negative linear values from
  // float noise; Math.pow(negative, fractional) is NaN, so clamp to black.
  return c <= 0 ? 0 : Math.pow(c, 1 / 2.19921875)
}

function proPhotoToLinear(c: number): number {
  const E = 16 / 512
  return c <= E ? c / 16 : Math.pow(c, 1.8)
}

function linearToProPhoto(c: number): number {
  // Exact inverse of proPhotoToLinear. The decode threshold 16/512 applies to
  // the CODE value, so the linear-domain threshold is (16/512)^1.8 = 1/512;
  // thresholding the linear value at 16/512 was 16x too large and made the
  // curve discontinuous (dark tones in (1/512, 16/512] encoded wrong).
  const E = 1 / 512
  return c <= E ? 16 * c : Math.pow(c, 1 / 1.8)
}

// Gray Gamma 2.2 (BUILT_IN_PROFILES.Gray) is a pure power curve; negatives
// clamp to black instead of producing NaN through Math.pow.
function grayToLinear(c: number): number {
  return c <= 0 ? 0 : Math.pow(c, 2.2)
}
function linearToGray(c: number): number {
  return c <= 0 ? 0 : Math.pow(c, 1 / 2.2)
}

// ============================================================
// Public conversion functions
// ============================================================

export function convertColorSpace(
  r: number, g: number, b: number,
  fromSpace: ColorSpace,
  toSpace: ColorSpace
): [number, number, number] {
  // Normalize to 0-1
  const rgb = [r / 255, g / 255, b / 255]

  // Convert from source to linear RGB
  let linear: number[]
  switch (fromSpace) {
    case 'sRGB':
      linear = rgb.map(sRGBToLinear)
      break
    case 'AdobeRGB':
      linear = rgb.map(adobeRGBToLinear)
      break
    case 'ProPhotoRGB':
      linear = rgb.map(proPhotoToLinear)
      break
    case 'Rec2020':
      linear = rgb.map(c => c <= 0.081242894 ? c / 4.5 : Math.pow((c + 0.0993) / 1.0993, 1 / 0.45))
      break
    case 'DCI-P3':
      linear = rgb.map(c => Math.pow(c, 2.6))
      break
    case 'Gray':
      // Gray Gamma 2.2 decode — stored values are gamma-encoded, not linear.
      linear = [grayToLinear(rgb[0]), grayToLinear(rgb[0]), grayToLinear(rgb[0])]
      break
    default:
      linear = rgb
  }

  // Convert linear to XYZ (assuming D65 for most)
  let xyz: number[]
  switch (fromSpace) {
    case 'sRGB':
      xyz = multiplyMatrixVector(SRGB_TO_XYZ, linear)
      break
    case 'Rec2020':
      // True colorimetric source: BT.2020 primaries, not sRGB.
      xyz = multiplyMatrixVector(REC2020_TO_XYZ, linear)
      break
    case 'DCI-P3':
      // True colorimetric source: DCI-P3 primaries, not sRGB.
      xyz = multiplyMatrixVector(DCI_P3_TO_XYZ, linear)
      break
    case 'AdobeRGB':
      xyz = multiplyMatrixVector(ADOBERGB_TO_XYZ, linear)
      break
    case 'ProPhotoRGB':
      // ProPhoto XYZ is D50-referred; XYZ_TO_SRGB below is D65-referred, so the
      // white point is Bradford-adapted D50 -> D65 (unadapted, neutrals tint).
      xyz = adaptXYZ(multiplyMatrixVector(PROPHOTO_TO_XYZ_D50, linear), true, false)
      break
    default:
      xyz = multiplyMatrixVector(SRGB_TO_XYZ, linear)
  }

  // Convert XYZ to destination linear
  let destLinear: number[]
  switch (toSpace) {
    case 'sRGB':
      destLinear = multiplyMatrixVector(XYZ_TO_SRGB, xyz)
      break
    case 'AdobeRGB':
      // True colorimetric destination: the verified inverse of ADOBERGB_TO_XYZ
      // (D65 throughout, matching the source XYZ stage).
      destLinear = multiplyMatrixVector(XYZ_TO_ADOBERGB, xyz)
      break
    case 'ProPhotoRGB':
      // True colorimetric destination: adapt the D65 source XYZ to D50, then the
      // verified inverse of PROPHOTO_TO_XYZ_D50.
      destLinear = multiplyMatrixVector(XYZ_TO_PROPHOTO, adaptXYZ(xyz, false, true))
      break
    case 'Rec2020':
      // True colorimetric destination: the verified inverse of REC2020_TO_XYZ.
      destLinear = multiplyMatrixVector(XYZ_TO_REC2020, xyz)
      break
    case 'DCI-P3':
      // True colorimetric destination: the verified inverse of DCI_P3_TO_XYZ.
      destLinear = multiplyMatrixVector(XYZ_TO_DCI_P3, xyz)
      break
    default:
      destLinear = multiplyMatrixVector(XYZ_TO_SRGB, xyz)
  }

  // Convert linear to destination encoding
  let result: number[]
  switch (toSpace) {
    case 'sRGB':
      result = destLinear.map(linearToSRGB)
      break
    case 'AdobeRGB':
      result = destLinear.map(linearToAdobeRGB)
      break
    case 'ProPhotoRGB':
      result = destLinear.map(linearToProPhoto)
      break
    case 'Rec2020':
      result = destLinear.map(c => c <= 0.018053968510807 ? 4.5 * c : 1.0993 * Math.pow(c, 0.45) - 0.0993)
      break
    case 'DCI-P3':
      result = destLinear.map(c => Math.pow(c, 1 / 2.6))
      break
    case 'Gray':
      // Gray Gamma 2.2 encode — writing raw linear values left the output
      // ~2.2x too dark (gray 128 came out 55 instead of ~127).
      result = [linearToGray(destLinear[0]), linearToGray(destLinear[0]), linearToGray(destLinear[0])]
      break
    default:
      result = destLinear.map(linearToSRGB)
  }

  // Clamp and return 0-255
  return [
    Math.round(Math.max(0, Math.min(255, result[0] * 255))),
    Math.round(Math.max(0, Math.min(255, result[1] * 255))),
    Math.round(Math.max(0, Math.min(255, result[2] * 255))),
  ]
}

/** Convert entire canvas from one color space to another */
export async function convertCanvasColorSpace(
  canvas: HTMLCanvasElement,
  fromSpace: ColorSpace,
  toSpace: ColorSpace,
  intent: 'perceptual' | 'relative' | 'saturation' | 'absolute' = 'relative'
): Promise<HTMLCanvasElement> {
  if (fromSpace === toSpace) return canvas

  const ctx = canvas.getContext('2d')!
  const { width, height } = canvas
  const img = ctx.getImageData(0, 0, width, height)
  const data = img.data

  // Process in chunks for large images
  const chunkSize = 10000
  for (let i = 0; i < data.length; i += chunkSize * 4) {
    const end = Math.min(i + chunkSize * 4, data.length)
    for (let j = i; j < end; j += 4) {
      const [r, g, b] = convertColorSpace(data[j], data[j + 1], data[j + 2], fromSpace, toSpace)
      data[j] = r
      data[j + 1] = g
      data[j + 2] = b
      // Alpha unchanged
    }
    // Yield to main thread occasionally
    if (i % (chunkSize * 10) === 0) await new Promise(r => setTimeout(r, 0))
  }

  const output = document.createElement('canvas')
  output.width = width
  output.height = height
  const outCtx = output.getContext('2d')!
  outCtx.putImageData(img, 0, 0)
  return output
}

/** Assign a profile (changes interpretation, not pixel values) */
export function assignProfile(image: ColorManagedImage, profile: ICCProfile): ColorManagedImage {
  return { ...image, assignedProfile: profile }
}

/** Convert to profile (changes pixel values to match new profile) */
export async function convertToProfile(image: ColorManagedImage, profile: ICCProfile, intent: SoftProofConfig['intent'] = 'relative'): Promise<ColorManagedImage> {
  if (!image.assignedProfile) {
    // Assume sRGB if unassigned
    image.assignedProfile = SRGB_PROFILE
  }
  const converted = await convertCanvasColorSpace(image.canvas, image.assignedProfile.colorSpace, profile.colorSpace, intent)
  return { canvas: converted, profile, assignedProfile: profile }
}

// ============================================================
// Soft Proofing
// ============================================================

export async function softProof(
  canvas: HTMLCanvasElement,
  displayProfile: ICCProfile,
  proofProfile: ICCProfile,
  config: SoftProofConfig
): Promise<HTMLCanvasElement> {
  // Simplified: convert to proof space, then back to display space
  const inProof = await convertCanvasColorSpace(canvas, displayProfile.colorSpace, proofProfile.colorSpace, config.intent)
  if (config.simulatePaper || config.simulateInk) {
    // Would apply paper/ink simulation here
  }
  return convertCanvasColorSpace(inProof, proofProfile.colorSpace, displayProfile.colorSpace, config.intent)
}

// ============================================================
// Color space info for UI
// ============================================================

export const COLOR_SPACE_INFO: Record<ColorSpace, { name: string; description: string; gamut: string; useCases: string[] }> = {
  sRGB: { name: 'sRGB', description: 'Standard web/desktop color space', gamut: '~35% visible', useCases: ['Web', 'Email', 'Standard monitors'] },
  AdobeRGB: { name: 'Adobe RGB (1998)', description: 'Wider gamut for print', gamut: '~50% visible', useCases: ['Print', 'Photography', 'High-end monitors'] },
  ProPhotoRGB: { name: 'ProPhoto RGB', description: 'Very wide gamut, includes imaginary colors', gamut: '~90% visible', useCases: ['Archival', 'High-end print', 'HDR'] },
  Rec2020: { name: 'Rec.2020 (BT.2020)', description: 'Ultra HD / HDR video', gamut: '~75% visible', useCases: ['4K/8K video', 'HDR content', 'Wide gamut displays'] },
  'DCI-P3': { name: 'DCI-P3', description: 'Digital cinema standard', gamut: '~45% visible', useCases: ['Cinema', 'Apple displays', 'HDR'] },
  Rec709: { name: 'Rec.709 (BT.709)', description: 'HD TV standard (same as sRGB primaries)', gamut: '~35% visible', useCases: ['HD video', 'Broadcast'] },
  Gray: { name: 'Grayscale', description: 'Single channel luminance', gamut: 'N/A', useCases: ['Masks', 'Alpha channels', 'B&W print'] },
  CMYK: { name: 'CMYK', description: 'Print color space (device-dependent)', gamut: 'Varies by press', useCases: ['Commercial print', 'Offset', 'Packaging'] },
  Lab: { name: 'CIE Lab', description: 'Perceptually uniform, device-independent', gamut: 'All visible colors', useCases: ['Color science', 'Profile connection', 'Color editing'] },
}

export function getColorSpaceInfo(space: ColorSpace) {
  return COLOR_SPACE_INFO[space]
}

export function listColorSpaces(): ColorSpace[] {
  return Object.keys(COLOR_SPACE_INFO) as ColorSpace[]
}

// ============================================================
// Document-level profile bridge (Edit > Assign / Convert to Profile)
// NOTE: the Layer / PsDocument model carries no dedicated profile field
// (types.ts is frozen by the concurrent document.ts owner), so the assigned
// profile is persisted in the document's existing ImageMetadata.fields under
// the ICC group. assignProfile / convertCanvasColorSpace stay pure and operate
// on ColorManagedImage; the helpers below are the thin document-model bridge.
// ============================================================

const ICC_META_GROUP = 'ICC'
const ICC_META_TAG_ASSIGNED = 'AssignedProfile'

/** The profile currently assigned to a document, or none. */
export function getAssignedProfile(doc: PsDocument | null): ICCProfile | null {
  if (!doc?.metadata) return null
  const field = doc.metadata.fields.find(f => f.group === ICC_META_GROUP && f.tag === ICC_META_TAG_ASSIGNED)
  if (!field) return null
  return Object.values(BUILT_IN_PROFILES).find(p => p.name === field.value) ?? null
}

/** Assign a profile to a document (interpretation only — pixels untouched). */
export function assignProfileToDocument(doc: PsDocument, profile: ICCProfile): ICCProfile {
  if (!doc.metadata) {
    doc.metadata = {
      fileName: doc.name,
      mimeType: 'image/x-chays-photo-studio',
      fileSize: 0,
      format: 'zproj',
      fields: [],
    }
  }
  const fields = doc.metadata.fields.filter(
    f => !(f.group === ICC_META_GROUP && f.tag === ICC_META_TAG_ASSIGNED),
  )
  fields.push({ group: ICC_META_GROUP, tag: ICC_META_TAG_ASSIGNED, label: 'Assigned Profile', value: profile.name })
  doc.metadata.fields = fields
  return profile
}

export interface HdrCheck { allowed: boolean; reason?: string }

/** 32-bit HDR documents cannot be converted until a scene-linear path exists. */
export function hdrConversionAllowed(workingBitDepth: 8 | 16 | 32): HdrCheck {
  if (workingBitDepth === 32) {
    return { allowed: false, reason: '32-bit HDR documents cannot be converted to another profile — no scene-linear conversion path exists yet.' }
  }
  return { allowed: true }
}

export type EmbeddedProfileAction = 'assign' | 'convert' | 'discard'
export type EmbeddedProfilePreference = 'use-embedded' | 'convert-to-working' | 'discard' | 'ask'

export interface EmbeddedProfileDecision {
  action: EmbeddedProfileAction
  useEmbedded: boolean
}

/** Decide what to do with a file's embedded ICC profile when it is opened, per
 *  the user's color-management preference (GIMP/Photoshop parity). The 'ask'
 *  preference resolves to the conventional default: keep the working space when
 *  the embedded profile matches it, otherwise adopt the embedded profile. */
export function resolveEmbeddedProfilePolicy(opts: {
  hasEmbeddedProfile: boolean
  embeddedMatchesWorking: boolean
  preference: EmbeddedProfilePreference
}): EmbeddedProfileDecision {
  if (!opts.hasEmbeddedProfile) return { action: 'discard', useEmbedded: false }
  switch (opts.preference) {
    case 'use-embedded':
      return { action: 'assign', useEmbedded: true }
    case 'convert-to-working':
      return { action: 'convert', useEmbedded: false }
    case 'discard':
      return { action: 'discard', useEmbedded: false }
    case 'ask':
    default:
      return opts.embeddedMatchesWorking
        ? { action: 'discard', useEmbedded: false }
        : { action: 'assign', useEmbedded: true }
  }
}
