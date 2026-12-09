#!/usr/bin/env node
// Validates the release-version resolver and its file rewrite without touching
// the working tree.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyBuildVersion, nextBetaVersion, resolveBuildVersion } from './build-version.mjs'

assert.equal(nextBetaVersion('1.3.0', '1009'), '1.3.1-beta.1009')
assert.equal(nextBetaVersion('1.3.0', 42), '1.3.1-beta.42')
assert.throws(() => nextBetaVersion('1.3.0-beta.1', '1009'), /stable semver/)
assert.throws(() => nextBetaVersion('1.3', '1009'), /stable semver/)
assert.throws(() => nextBetaVersion('1.3.0', 'not-a-number'), /Invalid build number/)

assert.deepEqual(
  resolveBuildVersion({ ref: 'refs/heads/main', refName: 'main', packageVersion: '1.3.0', runNumber: '1009' }),
  { version: '1.3.1-beta.1009', tag: 'v1.3.1-beta.1009', prerelease: true, stable: false },
)
assert.deepEqual(
  resolveBuildVersion({ ref: 'refs/tags/v1.3.0', refName: 'v1.3.0', packageVersion: '1.3.0', runNumber: '1009' }),
  { version: '1.3.0', tag: 'v1.3.0', prerelease: false, stable: true },
)
assert.deepEqual(
  resolveBuildVersion({ ref: 'refs/tags/v1.3.1-beta.1009', refName: 'v1.3.1-beta.1009', packageVersion: '1.3.0', runNumber: '1009' }),
  { version: '1.3.1-beta.1009', tag: 'v1.3.1-beta.1009', prerelease: true, stable: false },
)
assert.throws(
  () => resolveBuildVersion({ ref: 'refs/tags/v1.3.1', refName: 'v1.3.1', packageVersion: '1.3.0', runNumber: '1009' }),
  /must match package version/,
)
assert.throws(
  () => resolveBuildVersion({ ref: 'refs/tags/nightly', refName: 'nightly', packageVersion: '1.3.0', runNumber: '1009' }),
  /not a supported semantic version/,
)

// Exercise the actual rewrite on a throwaway tree.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chays-build-version-'))
try {
  const tauriDir = path.join(root, 'webview/src-tauri')
  fs.mkdirSync(tauriDir, { recursive: true })
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.3.0' }, null, 2))
  fs.writeFileSync(path.join(tauriDir, 'tauri.conf.json'), JSON.stringify({ version: '1.3.0' }, null, 2))
  fs.writeFileSync(path.join(tauriDir, 'Cargo.toml'), '[package]\nname = "fixture"\nversion = "1.3.0"\n')
  fs.writeFileSync(path.join(tauriDir, 'Cargo.lock'), '[[package]]\nname = "chays-photo-studio-webview"\nversion = "1.3.0"\n')

  applyBuildVersion('1.3.1-beta.4242', root)

  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, '1.3.1-beta.4242')
  assert.equal(JSON.parse(fs.readFileSync(path.join(tauriDir, 'tauri.conf.json'), 'utf8')).version, '1.3.1-beta.4242')
  assert.match(fs.readFileSync(path.join(tauriDir, 'Cargo.toml'), 'utf8'), /^version = "1\.3\.1-beta\.4242"$/m)
  assert.throws(() => applyBuildVersion('not-a-version', root), /Refusing to write/)

  // A Windows checkout may materialize CRLF in the Cargo files.
  fs.writeFileSync(path.join(tauriDir, 'Cargo.toml'), '[package]\r\nname = "fixture"\r\nversion = "1.3.1-beta.4242"\r\n')
  fs.writeFileSync(path.join(tauriDir, 'Cargo.lock'), '[[package]]\r\nname = "chays-photo-studio-webview"\r\nversion = "1.3.1-beta.4242"\r\n')
  applyBuildVersion('1.3.1-beta.4243', root)
  assert.ok(fs.readFileSync(path.join(tauriDir, 'Cargo.toml'), 'utf8').includes('version = "1.3.1-beta.4243"\r\n'))
  assert.ok(fs.readFileSync(path.join(tauriDir, 'Cargo.lock'), 'utf8').includes('version = "1.3.1-beta.4243"\r\n'))
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}

console.log('Build-version resolver produces increasing prerelease versions, enforces stable tags, and updates every packaging file')
