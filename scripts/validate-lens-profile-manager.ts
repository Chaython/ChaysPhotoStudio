// Headless validation of LensProfileManager in
// src/editor/plugins/gimp-lens-correction.ts — lens-profile lookup and the
// custom-profile side of the lens-correction catalog: id/manufacturer/mount
// filters, text search, addCustomProfile (built-in collision throws) and
// removeCustomProfile (built-ins protected), plus EXIF lens matching.
// Pure in-memory Map state over a static database, fully headless.
import assert from 'node:assert/strict'
import { LensProfileManager, LENS_PROFILE_DATABASE, type LensProfile } from '../src/editor/plugins/gimp-lens-correction'

const mgr = new LensProfileManager()

// --- initial state: database loaded ---
assert.ok(mgr.getProfile('canon-ef-24-70mm-f2.8l-ii'), 'built-in profile resolves by id')
assert.strictEqual(mgr.getProfile('nope'), undefined, 'unknown id is undefined')
assert.strictEqual(mgr.getAllProfiles().length, Object.keys(LENS_PROFILE_DATABASE).length, 'all database profiles loaded')

// --- manufacturer filter (case-insensitive) ---
const canon = mgr.getProfilesByManufacturer('canon')
assert.ok(canon.length > 0 && canon.every(p => p.manufacturer.toLowerCase() === 'canon'), 'Canon filter keeps only Canon')
assert.strictEqual(mgr.getProfilesByManufacturer('CANON').length, canon.length, 'manufacturer match is case-insensitive')
assert.strictEqual(mgr.getProfilesByManufacturer('nonexistent').length, 0, 'unknown manufacturer is empty')

// --- mount filter ---
const ef = mgr.getProfilesByMount('Canon EF')
assert.ok(ef.length >= 2 && ef.every(p => p.mount === 'Canon EF'), 'Canon EF mount filter')
assert.strictEqual(mgr.getProfilesByMount('Canon RF').every(p => p.mount === 'Canon RF'), true, 'Canon RF mount filter')

// --- text search (name/manufacturer/model) ---
const zoom = mgr.searchProfiles('24-70')
assert.ok(zoom.length >= 3 && zoom.every(p => /24-70/i.test(p.name)), 'search matches 24-70 zooms by name')
assert.ok(mgr.searchProfiles('nikkor').every(p => p.manufacturer === 'Nikon'), 'search matches Nikon by name')
assert.strictEqual(mgr.searchProfiles('zzz-nothing').length, 0, 'no-match search is empty')

// --- custom profile add/remove ---
const base = LENS_PROFILE_DATABASE['canon-ef-24-70mm-f2.8l-ii']!
const custom: LensProfile = { ...base, id: 'custom-lens', name: 'Custom Lens' }
mgr.addCustomProfile(custom)
assert.strictEqual(mgr.getProfile('custom-lens')?.name, 'Custom Lens', 'custom profile resolves')
assert.strictEqual(mgr.getAllProfiles().length, Object.keys(LENS_PROFILE_DATABASE).length + 1, 'custom profile counted in getAllProfiles')
assert.throws(() => mgr.addCustomProfile({ ...base, id: 'custom-lens' }), /already exists/, 'duplicate custom id throws')
assert.throws(() => mgr.addCustomProfile({ ...base, id: 'canon-ef-24-70mm-f2.8l-ii', name: 'x' }), /already exists/, 'built-in id collision throws')
assert.strictEqual(mgr.removeCustomProfile('canon-ef-24-70mm-f2.8l-ii'), false, 'built-in cannot be removed')
assert.strictEqual(mgr.removeCustomProfile('custom-lens'), true, 'custom profile removed')
assert.strictEqual(mgr.getProfile('custom-lens'), undefined, 'removed custom profile gone')
assert.strictEqual(mgr.removeCustomProfile('nope'), false, 'removing a missing profile is false')

// --- EXIF lens matching ---
const byFocal = mgr.matchLensFromExif({ focalLength: 70 })
assert.strictEqual(byFocal?.id, 'canon-ef-70-200mm-f2.8l-iii', 'focal-length match picks the 70mm profile')
const byMakeModel = mgr.matchLensFromExif({ make: 'Canon', model: 'EF 24-70mm', focalLength: 24 })
assert.strictEqual(byMakeModel?.id, 'canon-ef-24-70mm-f2.8l-ii', 'make+model+focal match picks the EF 24-70')
assert.strictEqual(mgr.matchLensFromExif({ focalLength: 500 }), null, 'no candidate beyond the focal window is null')

console.log('lens profile manager: database lookup, manufacturer/mount filters, text search, custom add/remove with built-in protection and EXIF matching verified.')
