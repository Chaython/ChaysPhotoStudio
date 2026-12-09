#!/usr/bin/env node
// Validates the Tauri static update-manifest generator with a synthetic
// release layout. No network or native Rust toolchain is required.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildTauriUpdateManifest } from './generate-tauri-update-manifest.mjs'

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'chays-tauri-update-'))
try {
  // Release artifacts keep the product name's spaces; GitHub rewrites those
  // spaces to periods in the asset name used by download URLs.
  const assets = [
    'webview-windows-offline-x64--Chays Photo Studio_1.3.0_x64-setup.exe',
    'webview-linux-x64--Chays Photo Studio_1.3.0_amd64.AppImage',
    'webview-macos-x64--Chays Photo Studio_1.3.0_x64.app.tar.gz',
    'webview-macos-arm64--Chays Photo Studio_1.3.0_aarch64.app.tar.gz',
  ]
  for (const asset of assets) fs.writeFileSync(path.join(temp, asset), 'artifact')
  for (const asset of assets) fs.writeFileSync(path.join(temp, `${asset}.sig`), `signature-for-${asset}\n`)

  const manifest = buildTauriUpdateManifest({
    files: [...assets, ...assets.map(asset => `${asset}.sig`)],
    version: '1.3.0',
    tag: 'v1.3.0',
    repository: 'Chaython/ChaysPhotoStudio',
    pubDate: '2026-01-01T00:00:00.000Z',
    notes: 'Test release',
    baseDir: temp,
  })
  assert.equal(manifest.version, '1.3.0')
  assert.deepEqual(Object.keys(manifest.platforms).sort(), [
    'darwin-aarch64', 'darwin-x86_64', 'linux-x86_64', 'windows-x86_64',
  ])
  assert.equal(
    manifest.platforms['windows-x86_64'].url,
    'https://github.com/Chaython/ChaysPhotoStudio/releases/download/v1.3.0/webview-windows-offline-x64--Chays.Photo.Studio_1.3.0_x64-setup.exe',
  )
  assert.ok(
    Object.values(manifest.platforms).every(platform => !platform.url.includes('%20')),
    'update URLs must use GitHub asset names without percent-encoded spaces',
  )
  assert.equal(manifest.platforms['linux-x86_64'].signature, `signature-for-${assets[1]}`)
  const betaManifest = buildTauriUpdateManifest({
    files: [...assets, ...assets.map(asset => `${asset}.sig`)],
    version: '1.3.1-beta.1009',
    tag: 'v1.3.1-beta.1009',
    repository: 'Chaython/ChaysPhotoStudio',
    pubDate: '2026-01-01T00:00:00.000Z',
    baseDir: temp,
  })
  assert.equal(betaManifest.version, '1.3.1-beta.1009')
  assert.match(betaManifest.platforms['windows-x86_64'].url, /\/download\/v1\.3\.1-beta\.1009\//)
  assert.throws(() => buildTauriUpdateManifest({
    files: [assets[0]],
    version: '1.3.0',
    tag: 'v1.3.0',
    repository: 'Chaython/ChaysPhotoStudio',
    baseDir: temp,
  }), /Missing Tauri update artifacts/)
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}

console.log('Tauri update manifest generator validates all native platform targets')
