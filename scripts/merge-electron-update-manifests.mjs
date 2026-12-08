#!/usr/bin/env node
// Merges electron-builder's per-architecture macOS update manifests.
//
// The release workflow builds Intel and Apple Silicon in separate matrix jobs,
// so each job emits its own latest-mac.yml. GitHub release assets cannot have
// two files with that name, while electron-updater expects one manifest whose
// `files` list contains both architectures. This script creates that canonical
// manifest before release assets are flattened.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'

function findManifestFiles(root) {
  const found = []
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name)
      if (entry.isDirectory()) visit(fullPath)
      else if (entry.isFile() && entry.name === 'latest-mac.yml') found.push(fullPath)
    }
  }
  visit(root)
  return found.sort()
}

export function mergeElectronUpdateManifests(manifests) {
  if (!Array.isArray(manifests) || manifests.length === 0) {
    throw new Error('No Electron macOS update manifests were provided')
  }

  const version = String(manifests[0]?.version || '')
  if (!version) throw new Error('Electron macOS update manifest is missing its version')
  if (manifests.some(manifest => String(manifest?.version || '') !== version)) {
    throw new Error('Electron macOS update manifests contain different versions')
  }

  const files = []
  const seen = new Set()
  for (const manifest of manifests) {
    if (!Array.isArray(manifest?.files) || manifest.files.length === 0) {
      throw new Error('Electron macOS update manifest is missing its files list')
    }
    for (const file of manifest.files) {
      const url = String(file?.url || '')
      if (!url || seen.has(url)) continue
      seen.add(url)
      files.push(file)
    }
  }

  const architectures = new Set()
  for (const file of files) {
    const url = String(file.url || '')
    if (/arm64/i.test(url)) architectures.add('arm64')
    else if (/x64/i.test(url)) architectures.add('x64')
  }
  if (!architectures.has('x64') || !architectures.has('arm64')) {
    throw new Error('Electron macOS update manifest must contain both x64 and arm64 ZIP files')
  }

  const merged = {
    ...manifests[0],
    files,
  }
  // `path` and `sha512` are legacy electron-updater fields. They are not used
  // by current macOS updaters (which select from `files` by architecture), but
  // keep them aligned with the first file for compatibility with older readers.
  merged.path = String(files[0]?.url || merged.path || '')
  merged.sha512 = String(files[0]?.sha512 || merged.sha512 || '')
  return merged
}

function main() {
  const inputIndex = process.argv.indexOf('--input-dir')
  const inputDir = path.resolve(inputIndex >= 0 ? process.argv[inputIndex + 1] : 'dist')
  if (!fs.existsSync(inputDir)) {
    console.error(`merge-electron-update-manifests: input directory not found: ${inputDir}`)
    process.exit(1)
  }

  const files = findManifestFiles(inputDir)
  if (files.length < 2) {
    console.error(`merge-electron-update-manifests: expected macOS manifests from both architecture jobs, found ${files.length}`)
    process.exit(1)
  }

  const manifests = files.map(file => yaml.load(fs.readFileSync(file, 'utf8')))
  const merged = mergeElectronUpdateManifests(manifests)
  const output = files[0]
  fs.writeFileSync(output, yaml.dump(merged, { lineWidth: 120, noRefs: true }))
  for (const duplicate of files.slice(1)) fs.rmSync(duplicate, { force: true })
  console.log(`merge-electron-update-manifests: merged ${files.length} manifests into ${path.relative(process.cwd(), output)}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main()
}
