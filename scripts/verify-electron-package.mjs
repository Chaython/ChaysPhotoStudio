#!/usr/bin/env node
// Verify electron-builder preserved the Next standalone payload inside the
// unpacked application. This specifically catches green installer builds that
// accidentally omit hidden .next assets and would open on an endless loader.
import fs from 'node:fs'
import path from 'node:path'
import asar from '@electron/asar'
import yaml from 'js-yaml'
import { inspectElectronStaticAssets } from './electron-asset-layout.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const DIST = path.join(ROOT, 'build/electron/dist')

function fail(msg) {
  console.error(`verify-electron-package: ERROR — ${msg}`)
  process.exit(1)
}

function walk(dir, visit) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      visit(p, entry)
      walk(p, visit)
    }
  }
}

if (!fs.existsSync(DIST)) fail('build/electron/dist does not exist')

const appDirs = []
walk(DIST, (p, entry) => {
  if (entry.name !== 'app') return
  if (fs.existsSync(path.join(p, 'server.js'))) appDirs.push(p)
})

if (!appDirs.length) fail('no unpacked resources/app/server.js payload found after electron-builder')

for (const appDir of appDirs) {
  const required = [
    'server.js',
    path.join('.next', 'server'),
    path.join('.next', 'static'),
    'public',
    path.join('server_modules', 'next', 'package.json'),
  ]
  for (const rel of required) {
    if (!fs.existsSync(path.join(appDir, rel))) fail(`missing ${path.relative(ROOT, path.join(appDir, rel))}`)
  }

  const resourcesDir = path.dirname(appDir)
  const appUpdatePath = path.join(resourcesDir, 'app-update.yml')
  if (!fs.existsSync(appUpdatePath)) {
    fail(`missing automatic-update configuration: ${path.relative(ROOT, appUpdatePath)}`)
  }
  const appUpdate = yaml.load(fs.readFileSync(appUpdatePath, 'utf8'))
  if (appUpdate?.provider !== 'github' ||
      appUpdate?.owner !== 'Chaython' ||
      appUpdate?.repo !== 'ChaysPhotoStudio') {
    fail(`invalid automatic-update configuration in ${path.relative(ROOT, appUpdatePath)}`)
  }

  const asarPath = path.join(resourcesDir, 'app.asar')
  if (!fs.existsSync(asarPath)) {
    fail(`missing Electron application archive: ${path.relative(ROOT, asarPath)}`)
  }
  const asarEntries = asar.listPackage(asarPath)
  if (!asarEntries.some(entry => entry.replace(/\\/g, '/').includes('node_modules/electron-updater/'))) {
    fail('electron-updater is missing from the packaged Electron application archive')
  }

  const staticDir = path.join(appDir, '.next', 'static')
  const chunks = path.join(staticDir, 'chunks')
  const assets = inspectElectronStaticAssets(staticDir)
  if (!assets.chunkDirectory) fail(`missing static chunk directory in ${path.relative(ROOT, appDir)}`)
  if (!assets.javascript) fail(`no JavaScript chunks in ${path.relative(ROOT, chunks)}`)
  if (!assets.css) fail(`no CSS assets in ${path.relative(ROOT, staticDir)} (checked both chunks and css)`)
  if (fs.existsSync(path.join(appDir, 'node_modules'))) {
    fail(`unexpected prunable node_modules remained in ${path.relative(ROOT, appDir)}`)
  }
  console.log(`verify-electron-package: OK — ${path.relative(ROOT, appDir)} (${assets.javascript} JS chunks, ${assets.css} CSS assets; traced runtime preserved)`)
}
