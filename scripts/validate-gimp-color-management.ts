// Headless validation of assignProfile in
// src/editor/plugins/gimp-color-management.ts: assignment copies the image and
// leaves the source untouched.
import assert from 'node:assert/strict'
import { assignProfile, hdrConversionAllowed, getProfileMatrix, getProfileTrt, listColorSpaces, getColorSpaceInfo, resolveEmbeddedProfilePolicy, type ColorManagedImage, type ICCProfile } from '../src/editor/plugins/gimp-color-management'

const image: ColorManagedImage = { canvas: {} as ColorManagedImage['canvas'], profile: null, assignedProfile: null }
const profile: ICCProfile = {
  name: 'p', data: new ArrayBuffer(0), colorSpace: 'sRGB',
  description: '', manufacturer: '', model: '', copyright: '',
}
const assigned = assignProfile(image, profile)
assert.strictEqual(assigned.assignedProfile, profile, 'the assigned profile is set')
assert.strictEqual(assigned.canvas, image.canvas, 'the canvas is carried over')
assert.strictEqual(assigned.profile, null, 'the source profile is carried over')
assert.notStrictEqual(assigned, image, 'assignProfile copies the image')
assert.strictEqual(image.assignedProfile, null, 'the source image is untouched')

// HDR conversion guard: 32-bit documents refuse, 8/16-bit proceed.
assert.strictEqual(hdrConversionAllowed(32).allowed, false, '32-bit HDR refuses conversion')
assert.match(hdrConversionAllowed(32).reason ?? '', /32-bit HDR/, 'the refusal names the bit depth')
assert.strictEqual(hdrConversionAllowed(8).allowed, true, '8-bit documents convert')
assert.strictEqual(hdrConversionAllowed(16).allowed, true, '16-bit documents convert')

// Empty profiles yield no matrix/TRT, and the space registry stays intact.
const emptyProfile = { name: 'empty', description: '', manufacturer: '', model: '', copyright: '', data: new ArrayBuffer(0), colorSpace: 'sRGB' } as ICCProfile
assert.strictEqual(getProfileMatrix(emptyProfile), null, 'an empty profile has no matrix')
assert.strictEqual(getProfileTrt(emptyProfile), null, 'an empty profile has no TRT')
assert.ok(listColorSpaces().includes('sRGB'), 'the registry lists sRGB')
assert.strictEqual(getColorSpaceInfo('sRGB').name, 'sRGB', 'sRGB info keeps its name')

// Embedded-profile policy (parity: embedded-profile handling on open).
{
  const P = resolveEmbeddedProfilePolicy
  assert.deepStrictEqual(P({ hasEmbeddedProfile: false, embeddedMatchesWorking: false, preference: 'ask' }), { action: 'discard', useEmbedded: false }, 'no embedded profile discards')
  assert.deepStrictEqual(P({ hasEmbeddedProfile: true, embeddedMatchesWorking: false, preference: 'use-embedded' }), { action: 'assign', useEmbedded: true }, 'use-embedded assigns')
  assert.deepStrictEqual(P({ hasEmbeddedProfile: true, embeddedMatchesWorking: false, preference: 'convert-to-working' }), { action: 'convert', useEmbedded: false }, 'convert-to-working converts')
  assert.deepStrictEqual(P({ hasEmbeddedProfile: true, embeddedMatchesWorking: false, preference: 'discard' }), { action: 'discard', useEmbedded: false }, 'discard discards')
  assert.deepStrictEqual(P({ hasEmbeddedProfile: true, embeddedMatchesWorking: true, preference: 'ask' }), { action: 'discard', useEmbedded: false }, 'ask + matching keeps working space')
  assert.deepStrictEqual(P({ hasEmbeddedProfile: true, embeddedMatchesWorking: false, preference: 'ask' }), { action: 'assign', useEmbedded: true }, 'ask + differing adopts embedded')
}

console.log('gimp-color-management: assignProfile copy, HDR guard, empty-profile guards, space registry and embedded-profile policy verified.')