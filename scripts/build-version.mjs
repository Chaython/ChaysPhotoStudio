#!/usr/bin/env node
// Resolves the version for one release-workflow run.
//
// Stable tag pushes keep the committed package version and are published as
// stable releases. Every other run (a push to main, workflow_dispatch, or a
// prerelease tag re-run) gets a unique semver prerelease that is greater than
// the current stable version:
//
//   1.3.0  ->  1.3.1-beta.<GitHub run number>
//
// The next patch is deliberate: 1.3.0-beta.N sorts BELOW the stable 1.3.0, so
// an installation that opted into the beta channel would never accept it.
//
// Usage:
//   node scripts/build-version.mjs --apply --github-output
//   node scripts/build-version.mjs                 # print only
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const STABLE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/
const TAGGED_VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/**
 * @param {string} base stable x.y.z committed in package.json
 * @param {string | number} runNumber monotonically increasing CI run id
 */
export function nextBetaVersion(base, runNumber) {
  const match = STABLE_VERSION.exec(base)
  if (!match) throw new Error(`Base version must be stable semver x.y.z, got: ${base}`)
  const run = Number(String(runNumber).replace(/[^0-9]/g, ''))
  if (!Number.isSafeInteger(run) || run <= 0) throw new Error(`Invalid build number: ${runNumber}`)
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}-beta.${run}`
}

/**
 * @param {{ ref: string, refName: string, packageVersion: string, runNumber?: string | number, fallbackRun?: number }} input
 */
export function resolveBuildVersion({ ref, refName, packageVersion, runNumber, fallbackRun }) {
  const isTag = ref.startsWith('refs/tags/')
  if (!isTag) {
    const version = nextBetaVersion(packageVersion, runNumber || fallbackRun || Math.floor(Date.now() / 1000))
    return { version, tag: `v${version}`, prerelease: true, stable: false }
  }

  const tag = refName.replace(/^v/, '')
  const match = TAGGED_VERSION.exec(tag)
  if (!match) throw new Error(`Release tag is not a supported semantic version: ${refName}`)
  const prerelease = match[4] != null

  if (prerelease) {
    return { version: tag, tag: refName, prerelease: true, stable: false }
  }
  if (tag !== packageVersion) {
    throw new Error(`Stable tag ${refName} must match package version v${packageVersion}`)
  }
  return { version: tag, tag: refName, prerelease: false, stable: true }
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

/**
 * Write the resolved version into every file that participates in packaging
 * or reports the app version at runtime.
 * @param {string} version
 * @param {string} root
 */
export function applyBuildVersion(version, root = ROOT) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Refusing to write invalid semver version: ${version}`)
  }

  const packageFile = path.join(root, 'package.json')
  const pkg = readJson(packageFile)
  pkg.version = version
  writeJson(packageFile, pkg)

  const tauriConf = path.join(root, 'webview/src-tauri/tauri.conf.json')
  if (fs.existsSync(tauriConf)) {
    const config = readJson(tauriConf)
    config.version = version
    writeJson(tauriConf, config)
  }

  const cargoToml = path.join(root, 'webview/src-tauri/Cargo.toml')
  if (fs.existsSync(cargoToml)) {
    const text = fs.readFileSync(cargoToml, 'utf8')
    const updated = text.replace(
      /(\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m,
      `$1${version}$2`,
    )
    if (updated === text) throw new Error('Could not update the Tauri Cargo.toml version')
    fs.writeFileSync(cargoToml, updated)
  }

  const cargoLock = path.join(root, 'webview/src-tauri/Cargo.lock')
  if (fs.existsSync(cargoLock)) {
    const text = fs.readFileSync(cargoLock, 'utf8')
    // Git checkouts on Windows may use CRLF, so never require a bare `\n`.
    const updated = text.replace(
      /(\[\[package\]\]\r?\nname = "chays-photo-studio-webview"\r?\nversion = ")[^"]+(")/,
      `$1${version}$2`,
    )
    if (updated === text) throw new Error('Could not update the Tauri Cargo.lock version')
    fs.writeFileSync(cargoLock, updated)
  }

  return version
}

function argument(name, fallback = '') {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback
}

function writeGithubOutput(result) {
  const file = process.env.GITHUB_OUTPUT
  if (!file) return
  fs.appendFileSync(file, [
    `version=${result.version}`,
    `tag=${result.tag}`,
    `prerelease=${result.prerelease}`,
    `stable=${result.stable}`,
    '',
  ].join('\n'))
}

function main() {
  const packageVersion = argument('--package-version') || readJson(path.join(ROOT, 'package.json')).version
  const result = resolveBuildVersion({
    ref: process.env.GITHUB_REF || '',
    refName: process.env.GITHUB_REF_NAME || '',
    packageVersion,
    runNumber: process.env.GITHUB_RUN_NUMBER,
    fallbackRun: Math.floor(Date.now() / 1000),
  })
  if (process.argv.includes('--apply')) applyBuildVersion(result.version, ROOT)
  writeGithubOutput(result)
  console.log(JSON.stringify(result))
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main()
}
