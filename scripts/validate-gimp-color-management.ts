// Headless validation of assignProfile in
// src/editor/plugins/gimp-color-management.ts: assignment copies the image and
// leaves the source untouched.
import assert from 'node:assert/strict'
import { assignProfile, type ColorManagedImage, type ICCProfile } from '../src/editor/plugins/gimp-color-management'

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

console.log('gimp-color-management: assignProfile copies the image with the new assigned profile and leaves the source untouched.')