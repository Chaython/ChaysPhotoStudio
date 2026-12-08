#!/usr/bin/env node
// Validates the Electron macOS update-manifest merger without packaging.
import assert from 'node:assert/strict'
import { mergeElectronUpdateManifests } from './merge-electron-update-manifests.mjs'

const merged = mergeElectronUpdateManifests([
  {
    version: '1.3.0',
    files: [{ url: 'ChaysPhotoStudio-1.3.0-x64.zip', sha512: 'x64-sha' }],
    path: 'ChaysPhotoStudio-1.3.0-x64.zip',
    sha512: 'x64-sha',
  },
  {
    version: '1.3.0',
    files: [{ url: 'ChaysPhotoStudio-1.3.0-arm64.zip', sha512: 'arm64-sha' }],
    path: 'ChaysPhotoStudio-1.3.0-arm64.zip',
    sha512: 'arm64-sha',
  },
])

assert.equal(merged.version, '1.3.0')
assert.deepEqual(merged.files.map(file => file.url), [
  'ChaysPhotoStudio-1.3.0-x64.zip',
  'ChaysPhotoStudio-1.3.0-arm64.zip',
])
assert.equal(merged.path, 'ChaysPhotoStudio-1.3.0-x64.zip')
assert.throws(() => mergeElectronUpdateManifests([
  { version: '1.3.0', files: [{ url: 'ChaysPhotoStudio-1.3.0-x64.zip', sha512: 'x64-sha' }] },
]), /both x64 and arm64/)
assert.throws(() => mergeElectronUpdateManifests([
  { version: '1.3.0', files: [{ url: 'app-x64.zip', sha512: 'x' }] },
  { version: '1.4.0', files: [{ url: 'app-arm64.zip', sha512: 'y' }] },
]), /different versions/)

console.log('Electron macOS update manifest merger validates both release architectures')
