// Phase-2 scaffold: GPU/CDP cross-test for the render corpus (NOT yet wired).
//
// Phase 1 (implemented) compares the pure-Node CPU oracle (cpu-render.mjs)
// against pinned fixture references. Phase 2 will render the SAME fixture doc
// JSONs through the app's real GPU compositor (src/editor/engine/gl/gl-composite.ts)
// inside a browser and cross-check pixels against the CPU results — the local
// equivalent of Photocraft's CPU-vs-GPU compositor cross-test.
//
// How to run phase 2 once wired:
//   1. npm run build            (produces .next/standalone)
//   2. node .next/standalone/server.js   (serves the app on :3000)
//   3. launch a Chromium with --remote-debugging-port=9222 pointing at it
//   4. node --import ./scripts/runner.mjs scripts/render-corpus/gpu-cdp.mjs
//
// The CDP client pattern below follows .palette-shot.mjs (repo root): fetch
// http://127.0.0.1:9222/json/new, open the webSocketDebuggerUrl, and drive
// Runtime.evaluate. The render hook the app must expose (phase-2 work, in src
// — outside this harness's write scope) is sketched at the bottom.

const CDP = process.env.CORPUS_CDP_URL || 'http://127.0.0.1:9222';
const APP_URL = process.env.CORPUS_APP_URL || 'http://127.0.0.1:3000';

console.error('gpu-cdp.mjs: phase-2 GPU/CDP comparison is NOT implemented yet.');
console.error('Phase 1 (CPU oracle) runs via: npm run test:corpus');
console.error('See scripts/render-corpus/README.md § "GPU/CDP phase 2" for the wiring plan.');
process.exit(2);

// ---------------------------------------------------------------------------
// Wiring sketch (do not run as-is; phase 2 fills in the marked steps):
//
// const res = await fetch(CDP + '/json/new?url=about:blank', { method: 'PUT' });
// const target = await res.json();
// const ws = new WebSocket(target.webSocketDebuggerUrl);
// await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j); });
// let id = 0; const pending = new Map();
// ws.addEventListener('message', ev => { const m = JSON.parse(ev.data);
//   if (m.id != null && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id);
//     m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } });
// const send = (method, params = {}) => new Promise((resolve, reject) => {
//   const i = ++id; pending.set(i, { resolve, reject });
//   ws.send(JSON.stringify({ id: i, method, params }));
//   setTimeout(() => { if (pending.delete(i)) reject(new Error('timeout ' + method)); }, 30000); });
// const ev = async (expr) => { const r = await send('Runtime.evaluate',
//   { expression: expr, returnByValue: true, awaitPromise: true });
//   if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 250));
//   return r.result.value; };
//
// await send('Page.enable'); await send('Runtime.enable');
// await send('Page.navigate', { url: APP_URL });
// // wait for the editor store, same probe as .palette-shot.mjs:
// for (let i = 0; i < 60; i++) { if ((await ev('!!window.__zphotoStore')) === true) break;
//   await new Promise(r => setTimeout(r, 400)); }
//
// For each fixture doc JSON (read from fixtures/*.doc.json):
//   const pixels = await ev(`window.__corpusRenderGpu(${JSON.stringify(doc)})`);
//   // pixels: { width, height, rgba: number[] } straight-alpha RGBA, same
//   // layout as cpu-render.mjs renderDoc() output — then compare against the
//   // CPU render (or the manifest rgbaSha256 with a tolerance for GPU fp).
//
// Required app-side hook (src edit — NOT part of this harness's write scope):
// expose window.__corpusRenderGpu(doc) that builds an offscreen GL context,
// runs the gl-composite.ts blend pipeline over the doc's raster layers, and
// reads back straight-alpha RGBA via gl.readPixels. Known phase-2 gotchas:
//   * GPU textures in gl-composite.ts may be premultiplied; the 'linear-dodge'
//     (add, BLEND_ID 8) shader path assumes premultiplied summation, so compare
//     with a small per-channel tolerance (e.g. 2/255), not exact sha256.
//   * The CPU Canvas2D path falls back to 'source-over' for the 8 blend modes
//     without a GCO mapping; the GPU implements true math. Cross-test against
//     cpu-render.mjs (true math), not against Canvas2D, for those modes.
