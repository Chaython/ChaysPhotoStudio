// Aggregate validator runner (PLAN P3): runs every scripts/validate-*.{ts,mjs} in a
// parallel pool and exits non-zero on any failure. Works under node (the .ts files
// go through the ts loader; .mjs run directly) and bun (everything direct); the
// opt-in external-corpus validator is skipped because it needs user RAW files.
const { spawn } = require('child_process')
const fs = require('fs')

const isBun = /bun/i.test(process.execPath)
const files = fs.readdirSync('scripts')
  .filter(f => f.startsWith('validate-') && (f.endsWith('.ts') || f.endsWith('.mjs')))
  .sort()
// camera-raw-corpus is opt-in (needs user RAW files); sw-precache needs a
// build-dir argument and webview-static-offline needs the built frontend, both of
// which CI supplies in post-build steps rather than this pre-build aggregate.
const SKIP = new Set(['validate-camera-raw-corpus.ts', 'validate-sw-precache.mjs', 'validate-webview-static-offline.mjs'])
const queue = files.filter(f => !SKIP.has(f))
const WORKERS = Math.min(8, queue.length)
const failures = []
let done = 0

const run = (f) => new Promise((resolve) => {
  const isTs = f.endsWith('.ts')
  // bun runs everything directly; node runs .mjs directly and .ts via the loader.
  const cmdArgs = (isBun || !isTs) ? ['scripts/' + f]
    : ['--import', './scripts/runner.mjs', '--experimental-strip-types', 'scripts/' + f]
  const child = spawn(process.execPath, cmdArgs, { stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', d => { out += d })
  child.stderr.on('data', d => { err += d })
  child.on('close', (code) => {
    done++
    if (code !== 0) failures.push({ f, code, tail: (err || out).slice(-1200) })
    resolve()
  })
})

const worker = async () => { while (queue.length) { const f = queue.shift(); await run(f) } }
Promise.all(Array.from({ length: WORKERS }, worker)).then(() => {
  console.log(`test:all: ${done} validators, ${failures.length} failure(s)`)
  for (const x of failures) console.log(`FAIL ${x.f} exit=${x.code}\n${x.tail}\n---`)
  process.exitCode = failures.length ? 1 : 0
})
