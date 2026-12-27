#!/usr/bin/env node
// Fast, dependency-free checks for distribution metadata. Run this in CI before
// starting expensive Electron/Tauri matrices so config mistakes fail early.
import fs from 'node:fs'
import path from 'node:path'
import { embeddedWebviewCsp } from './webview-csp.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const readJson = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
function topLevelSection(text, key) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex(line => line === `${key}:`)
  if (start < 0) return ''
  let end = lines.length
  for (let index = start + 1; index < lines.length; index++) {
    if (/^[A-Za-z][A-Za-z0-9_-]*:\s*(?:#.*)?$/.test(lines[index])) {
      end = index
      break
    }
  }
  return lines.slice(start, end).join('\n')
}
const fail = msg => { console.error(`dist:validate: ERROR — ${msg}`); process.exitCode = 1 }
const ok = msg => console.log(`dist:validate: ${msg}`)

const pkg = readJson('package.json')
const tauri = readJson('webview/src-tauri/tauri.conf.json')
const cargoText = fs.readFileSync(path.join(ROOT, 'webview/src-tauri/Cargo.toml'), 'utf8')
const electronBuilderText = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8')
const cargoPkg = cargoText.match(/\[package\][\s\S]*?\nversion\s*=\s*"([^"]+)"/)
const cargoVersion = cargoPkg?.[1]

if (!cargoVersion) fail('could not read [package] version from webview/src-tauri/Cargo.toml')
if (pkg.version !== tauri.version) fail(`package.json version ${pkg.version} != Tauri version ${tauri.version}`)
if (cargoVersion && pkg.version !== cargoVersion) fail(`package.json version ${pkg.version} != Cargo version ${cargoVersion}`)
if (pkg.version === tauri.version && pkg.version === cargoVersion) ok(`versions agree (${pkg.version})`)

// Tauri v2 BundleType::Category accepted values.
const tauriCategories = new Set([
  'Business','DeveloperTool','Education','Entertainment','Finance','Game','ActionGame',
  'AdventureGame','ArcadeGame','BoardGame','CardGame','CasinoGame','DiceGame',
  'EducationalGame','FamilyGame','KidsGame','MusicGame','PuzzleGame','RacingGame',
  'RolePlayingGame','SimulationGame','SportsGame','StrategyGame','TriviaGame','WordGame',
  'GraphicsAndDesign','HealthcareAndFitness','Lifestyle','Medical','Music','News',
  'Photography','Productivity','Reference','SocialNetworking','Sports','Travel','Utility',
  'Video','Weather'
])
const category = tauri.bundle?.category
if (!tauriCategories.has(category)) {
  fail(`invalid Tauri bundle.category ${JSON.stringify(category)}; use an accepted Tauri category such as "GraphicsAndDesign" or "Photography"`)
} else {
  ok(`Tauri category is valid (${category})`)
}

const allowedTargets = new Set(['app','appimage','deb','dmg','msi','nsis','rpm'])
for (const target of tauri.bundle?.targets ?? []) {
  if (!allowedTargets.has(String(target).toLowerCase())) fail(`unsupported Tauri bundle target: ${target}`)
}
if ((tauri.bundle?.targets ?? []).length) ok(`Tauri targets: ${tauri.bundle.targets.join(', ')}`)

if (!/^[A-Za-z0-9.-]+$/.test(tauri.identifier ?? '') || !(tauri.identifier ?? '').includes('.')) {
  fail(`suspicious Tauri identifier: ${JSON.stringify(tauri.identifier)}`)
} else {
  ok(`Tauri identifier: ${tauri.identifier}`)
}

for (const icon of tauri.bundle?.icon ?? []) {
  const full = path.join(ROOT, 'webview/src-tauri', icon)
  if (!fs.existsSync(full)) fail(`missing Tauri icon: webview/src-tauri/${icon}`)
}
if ((tauri.bundle?.icon ?? []).length) ok(`found ${tauri.bundle.icon.length} Tauri bundle icons`)

const requiredScripts = ['build','app:prepare','app:dist:win','app:dist:win:setup','app:dist:win:portable','ext:build','webview:config','webview:build','webview:apk','dist:validate']
for (const name of requiredScripts) if (!pkg.scripts?.[name]) fail(`missing package script: ${name}`)


// The additional air-gapped Windows variant must bundle the complete
// WebView2 offline installer, while preserving the ordinary small setup.
const offlineTauri = readJson('webview/src-tauri/tauri.conf.offline.json')
const releaseWorkflow = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8')

const androidBundleConfig = tauri.bundle?.android
if (androidBundleConfig?.minSdkVersion !== 24) fail('Tauri Android config must set bundle.android.minSdkVersion to 24')
else ok('Tauri Android config targets Android API 24')
const apkScript = pkg.scripts?.['webview:apk'] ?? ''
const apkConfigRefs = apkScript.split('--config tauri.conf.release.json').length - 1
if (!apkScript.includes('android init') || !apkScript.includes('android build --apk') || !apkScript.includes('--target aarch64')) fail('webview:apk must initialize and build an arm64 APK with Tauri android build --apk')
else if (apkConfigRefs < 2) fail('webview:apk must pass tauri.conf.release.json to both android init and android build')
else ok('webview:apk script uses the Tauri Android arm64 build with the release config overlay')
for (const required of [
  'webview-android:',
  'android build --apk',
  'build/android-apk',
  'webview-android-arm64',
  '*.apk',
]) {
  if (!releaseWorkflow.includes(required)) fail(`release workflow is missing Android APK setting: ${required}`)
}
const distributionDoc = fs.readFileSync(path.join(ROOT, 'DISTRIBUTION.md'), 'utf8')
if (!distributionDoc.includes('Android APK') || !distributionDoc.includes('webview:apk')) fail('DISTRIBUTION.md must document the Android APK channel and webview:apk script')
else ok('Android APK distribution channel is documented separately from the PWA')
if (offlineTauri.bundle?.windows?.webviewInstallMode?.type !== 'offlineInstaller') {
  fail('offline Windows Tauri overlay must set bundle.windows.webviewInstallMode.type to offlineInstaller')
} else {
  ok('offline Windows WebView2 installer overlay is configured')
}
for (const required of [
  'name: windows-offline-x64',
  'offline: true',
  'WEBVIEW_APP_URL= node scripts/webview-config.mjs',
  'build_configs+=(--config tauri.conf.offline.json)',
  'webview-${{ matrix.name }}',
]) {
  if (!releaseWorkflow.includes(required)) fail(`release workflow is missing offline Windows build setting: ${required}`)
}

// Only embedded release builds receive this policy. Never re-enable remote
// scripts or embedded objects without a reviewed compatibility/safety reason.
const approvedPyodide = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/'
const interpreters = fs.readFileSync(path.join(ROOT, 'src/editor/plugins/embedded-interpreters.ts'), 'utf8')
const scriptSources = embeddedWebviewCsp['script-src'].split(/\s+/)
const remoteScripts = scriptSources.filter(s => s.startsWith('https:') || s.startsWith('http:'))
if (embeddedWebviewCsp['default-src'] !== "'self'" ||
    embeddedWebviewCsp['object-src'] !== "'none'" ||
    !embeddedWebviewCsp['worker-src'].includes('blob:') ||
    remoteScripts.length !== 1 || remoteScripts[0] !== approvedPyodide ||
    !interpreters.includes(approvedPyodide)) {
  fail('WebView CSP must allow exactly the pinned opt-in Pyodide runtime and no other remote scripts')
} else {
  ok('embedded WebView CSP allows only local scripts and explicit pinned Pyodide')
}

const webviewConfigScript = fs.readFileSync(path.join(ROOT, 'scripts/webview-config.mjs'), 'utf8')
if (!webviewConfigScript.includes("...(appUrl ? {} : { app: { security: { csp: embeddedWebviewCsp } } })")) {
  fail('embedded release CSP must be applied by webview-config.mjs and exempt remote shells')
}
if (!cargoText.includes('tauri-plugin-window-state = "2"') ||
    !fs.readFileSync(path.join(ROOT, 'webview/src-tauri/src/lib.rs'), 'utf8')
       .includes('tauri_plugin_window_state::Builder::default().build()')) {
  fail('native window-state plugin must be registered in Cargo and Tauri')
}
if (!fs.existsSync(path.join(ROOT, 'scripts/validate-webview-static-offline.mjs'))) {
  fail('offline asset smoke-test script is missing')
}

// Windows releases must offer both a conventional installer and a no-install
// portable executable. Keep this check dependency-free so malformed distro
// metadata fails before the expensive matrix jobs begin.
if (!/target:\s*nsis\b/.test(electronBuilderText)) fail('electron-builder Windows NSIS target is missing')
if (!/target:\s*portable\b/.test(electronBuilderText)) fail('electron-builder Windows portable target is missing')
if (!/^portable:\s*$/m.test(electronBuilderText) || !/ChaysPhotoStudio-Portable-\$\{version\}-\$\{arch\}\.\$\{ext\}/.test(electronBuilderText)) {
  fail('electron-builder portable artifactName is missing or unexpected')
} else {
  ok('Electron Windows setup + portable targets are configured')
}

// Native automatic updates are enabled by default. The installers carry an
// update feed, the release workflow publishes every manifest/signature, and
// the Tauri public key is committed while its private key stays in CI.
for (const dependency of ['electron-updater', '@tauri-apps/plugin-updater', '@tauri-apps/plugin-process']) {
  if (!pkg.dependencies?.[dependency]) fail(`automatic-update dependency is missing: ${dependency}`)
}
if (!/provider:\s*github/.test(electronBuilderText) ||
    !/owner:\s*Chaython/.test(electronBuilderText) ||
    !/repo:\s*ChaysPhotoStudio/.test(electronBuilderText)) {
  fail('electron-builder GitHub update provider is missing')
}
if (!/publish:\s*null/.test(topLevelSection(electronBuilderText, 'portable'))) {
  fail('electron-builder portable target must opt out of the NSIS update manifest')
}
if (!/- target: zip/.test(topLevelSection(electronBuilderText, 'mac'))) {
  fail('electron-builder macOS ZIP target is required by electron-updater')
}
if (tauri.bundle?.createUpdaterArtifacts !== true) {
  fail('Tauri createUpdaterArtifacts must be true')
}
if (!tauri.plugins?.updater?.pubkey || !tauri.plugins?.updater?.endpoints?.length) {
  fail('Tauri updater public key or endpoint is missing')
}
if (!/tauri-plugin-updater\s*=\s*"2"/.test(cargoText) ||
    !/tauri-plugin-process\s*=\s*"2"/.test(cargoText) ||
    !/tauri_plugin_updater::Builder::new\(\)\.build\(\)/.test(fs.readFileSync(path.join(ROOT, 'webview/src-tauri/src/lib.rs'), 'utf8')) ||
    !/tauri_plugin_process::init\(\)/.test(fs.readFileSync(path.join(ROOT, 'webview/src-tauri/src/lib.rs'), 'utf8'))) {
  fail('Tauri updater/process Rust plugins must be declared and registered')
}
const tauriCapabilities = readJson('webview/src-tauri/capabilities/default.json')
if (!tauriCapabilities.permissions?.includes('updater:default') ||
    !tauriCapabilities.permissions?.includes('process:allow-restart')) {
  fail('Tauri updater/process capabilities are missing')
}
for (const required of [
  'TAURI_SIGNING_PRIVATE_KEY',
  'build/electron/dist/latest*.yml',
  'webview/src-tauri/target/release/bundle/**/*.sig',
  'webview/src-tauri/target/release/bundle/**/*.app.tar.gz',
  'generate-tauri-update-manifest.mjs',
  'merge-electron-update-manifests.mjs',
  'tauri-latest.json',
  'scripts/build-version.mjs --apply',
  'Publish rolling beta update manifest',
  'gh release upload beta release/tauri-latest.json --clobber',
]) {
  if (!releaseWorkflow.includes(required)) fail(`release workflow is missing automatic-update setting: ${required}`)
}
if (!fs.existsSync(path.join(ROOT, 'scripts/generate-tauri-update-manifest.mjs'))) {
  fail('Tauri update-manifest generator is missing')
}
if (!fs.existsSync(path.join(ROOT, 'scripts/build-version.mjs'))) {
  fail('continuous beta version resolver is missing')
}
const webviewLib = fs.readFileSync(path.join(ROOT, 'webview/src-tauri/src/lib.rs'), 'utf8')
if (!webviewLib.includes('releases/download/beta/tauri-latest.json') ||
    !webviewLib.includes('check_update_channel')) {
  fail('Tauri beta update endpoint/command is missing')
}

for (const rel of [
  'electron-builder.yml',
  'scripts/build-extension.mjs',
  'scripts/export-webapp.mjs',
  'scripts/webview-config.mjs',
  '.github/workflows/ci.yml',
  '.github/workflows/release.yml',
]) {
  if (!fs.existsSync(path.join(ROOT, rel))) fail(`missing distribution file: ${rel}`)
}

if (!process.exitCode) ok('distribution metadata looks consistent')
