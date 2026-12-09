#!/usr/bin/env node
// Builds the signed static Tauri update manifest from release artifacts.
//
// Tauri consumes a single JSON document whose platform keys map to an update
// bundle URL and the contents of its .sig file. The manifest is uploaded as
// tauri-latest.json; stable installations fetch it through GitHub's
// /releases/latest/download endpoint, so continuous prereleases are never
// offered accidentally.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const TARGETS = [
  { key: 'windows-x86_64', prefix: 'webview-windows-offline-x64--', suffix: '.exe', label: 'Windows x64 NSIS' },
  { key: 'linux-x86_64', prefix: 'webview-linux-x64--', suffix: '.AppImage', label: 'Linux x64 AppImage' },
  { key: 'darwin-x86_64', prefix: 'webview-macos-x64--', suffix: '.app.tar.gz', label: 'macOS Intel app bundle' },
  { key: 'darwin-aarch64', prefix: 'webview-macos-arm64--', suffix: '.app.tar.gz', label: 'macOS Apple Silicon app bundle' },
]

function argument(name, fallback = '') {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback
}

// GitHub stores an uploaded asset's display label verbatim but normalizes the
// asset name used in download URLs by replacing spaces with periods. Tauri
// fetches the URL from this manifest, so it must target that normalized name.
function encodeAssetName(name) {
  return name.split('/').map(segment => encodeURIComponent(segment.replace(/ /g, '.'))).join('/')
}

export function buildTauriUpdateManifest({ files, version, tag, repository, pubDate, notes, baseDir = '.' }) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Invalid release version: ${version}`)
  }
  if (!/^v?\S+$/.test(tag)) throw new Error(`Invalid release tag: ${tag}`)
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error(`Invalid GitHub repository: ${repository}`)

  const platforms = {}
  const missing = []
  for (const target of TARGETS) {
    const candidates = files
      .filter(file => file.startsWith(target.prefix) && file.endsWith(target.suffix) && !file.endsWith('.sig'))
      .sort()
    if (candidates.length === 0) {
      missing.push(`${target.label} (${target.prefix}*${target.suffix})`)
      continue
    }
    if (candidates.length > 1) {
      throw new Error(`Multiple ${target.label} update artifacts found: ${candidates.join(', ')}`)
    }

    const artifact = candidates[0]
    const signatureFile = `${artifact}.sig`
    if (!files.includes(signatureFile)) {
      missing.push(`${target.label} signature (${signatureFile})`)
      continue
    }
    const signature = fs.readFileSync(path.join(baseDir, signatureFile), 'utf8').trim()
    if (!signature) {
      missing.push(`${target.label} signature is empty (${signatureFile})`)
      continue
    }

    platforms[target.key] = {
      signature,
      url: `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/${encodeAssetName(artifact)}`,
    }
  }

  if (missing.length) {
    throw new Error(`Missing Tauri update artifacts:\n  - ${missing.join('\n  - ')}`)
  }

  return {
    version,
    notes: notes || `Chay's Photo Studio ${version}`,
    pub_date: pubDate || new Date().toISOString(),
    platforms,
  }
}

function main() {
  const releaseDir = path.resolve(argument('--release-dir', 'release'))
  const version = argument('--version')
  const tag = argument('--tag')
  const repository = argument('--repository', process.env.GITHUB_REPOSITORY || 'Chaython/ChaysPhotoStudio')
  const output = path.resolve(argument('--output', path.join(releaseDir, 'tauri-latest.json')))
  if (!version || !tag) {
    console.error('generate-tauri-update-manifest: --version and --tag are required')
    process.exit(1)
  }
  if (!fs.existsSync(releaseDir)) {
    console.error(`generate-tauri-update-manifest: release directory not found: ${releaseDir}`)
    process.exit(1)
  }

  const files = fs.readdirSync(releaseDir, { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
  const manifest = buildTauriUpdateManifest({
    files,
    version,
    tag,
    repository,
    pubDate: argument('--pub-date'),
    notes: argument('--notes'),
    baseDir: releaseDir,
  })
  fs.writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`generate-tauri-update-manifest: wrote ${path.relative(process.cwd(), output)} for ${Object.keys(manifest.platforms).length} platforms`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main()
}
