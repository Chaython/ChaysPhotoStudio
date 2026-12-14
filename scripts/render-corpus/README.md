# Render corpus — pinned fixture harness + CPU compositor oracle (P3-9)

Local equivalent of the Photocraft inspiration item: a sha256-pinned fixture
corpus of generated test documents, cross-tested against a reference compositor
(see docs/PHOTOCRAFT-INSPIRATION.md, P3 item 9).

## Layout

| File | Role |
| --- | --- |
| `cpu-render.mjs` | Phase-1 pure-Node CPU oracle compositor (no Canvas2D/WebGL). Semantic reference: `renderLayerRange()` in `src/editor/engine/document.ts`; blend math mirrors the GPU shader in `src/editor/engine/gl/gl-composite.ts` (`BLEND_FS` / `BLEND_ID`). |
| `gen-refs.mjs` | Generates the fixture set: doc JSONs + expected-output PNGs + `manifest.json` (sha256 pins). Deterministic — re-running must reproduce byte-identical references. |
| `fixtures/` | Generated corpus: `*.doc.json`, `*.ref.png`, `manifest.json`. Budget: < 5 MB total reference bytes (enforced by gen-refs). |
| `gpu-cdp.mjs` | Phase-2 scaffold for the GPU/CDP cross-test (not yet wired; exits with instructions). |
| `../../scripts/run-render-corpus.mjs` | Runner (`npm run test:corpus`): renders every fixture doc, compares against pins, prints per-fixture PASS/FAIL + pixel-diff stats, exits non-zero on mismatch. |

## Commands

```sh
npm run test:corpus        # run the corpus (node --import ./scripts/runner.mjs scripts/run-render-corpus.mjs)
node scripts/render-corpus/gen-refs.mjs   # regenerate fixtures + pins (intentional changes only)
node scripts/run-render-corpus.mjs --filter blend-multiply   # run a subset
node scripts/run-render-corpus.mjs --tolerance 2 --dump /tmp/corpus-out   # lenient compare + dump actual renders
node scripts/render-corpus/cpu-render.mjs --in scripts/render-corpus/fixtures/shapes.doc.json --out /tmp/shapes.png
```

## Corpus contents

- `solid-fill`, `gradient-ramp` — base layer types (solid, 3-stop diagonal gradient).
- `shapes` — overlapping rects/circles (alpha stacking).
- `blend-<mode>` × 25 — one fixture per blend mode from `BLEND_MODES`
  (`src/editor/constants/tools.ts`), identical to the GPU `BLEND_ID` table in
  `gl-composite.ts`: normal, multiply, screen, overlay, darken, lighten,
  color-dodge, color-burn, linear-dodge, hard-light, soft-light, difference,
  exclusion, hue, saturation, color, luminosity, linear-burn, lighter-color,
  linear-light, pin-light, hard-mix, subtract, divide, vivid-light.
- `blend-opacity-half` — blend mode × partial opacity.
- `mask-circle` — layer mask (destination-in alpha gating).
- `clipped-stack` — clipping layer (child clipped to base alpha, then blended).
- `opacity-half` — plain 50% opacity layer.
- `stacked` — multi-layer combination (multiply + masked screen + faint opacity).
- `hidden-base-skips-stack` — invisible base must skip its clipped children
  (`renderLayerRange` advances `i = j`).

## Semantics notes (phase-1 oracle)

- Straight-alpha 0–255 RGBA buffers throughout; W3C straight-alpha compositing
  `co = aS*aB*B + aS*(1-aB)*Cs + aB*(1-aS)*Cb`, `aO = aS + aB*(1-aS)` —
  exactly the GPU `BLEND_FS` main path (same 1e-6 division guards).
- The Canvas2D CPU path (`BLEND_GCO` in document.ts) falls back to
  `'source-over'` for the 8 modes without a GCO mapping (linear-burn,
  lighter-color, vivid-light, linear-light, pin-light, hard-mix, subtract,
  divide). The oracle implements their true W3C math — matching the GPU —
  which is the intended Photoshop semantics.
- Adjustment layers and blend-if are out of phase-1 scope (no fixtures use
  them); the oracle skips them like the sampling path in document.ts.
- The runner pins `rgbaSha256` (raw RGBA) for exact comparison and also
  verifies the reference PNG file hash for corpus integrity.

## GPU/CDP phase 2 (how to add the GPU comparison)

Goal: render the same `fixtures/*.doc.json` through the app's real GPU
compositor and cross-check against the CPU oracle (Photocraft's CPU-vs-GPU
cross-test). Steps:

1. `npm run build` → `.next/standalone`; serve with `node .next/standalone/server.js`.
2. Launch Chromium with `--remote-debugging-port=9222`.
3. Drive CDP from Node (pattern in `.palette-shot.mjs`, repo root; scaffold in
   `gpu-cdp.mjs`): `fetch(CDP + '/json/new?url=about:blank', { method: 'PUT' })`,
   open `webSocketDebuggerUrl`, `Runtime.evaluate` with `returnByValue`.
4. App-side hook needed (a `src` edit — outside this harness's write scope):
   `window.__corpusRenderGpu(doc)` that runs the `gl-composite.ts` pipeline
   over the doc's raster layers offscreen and returns straight-alpha RGBA via
   `gl.readPixels`.
5. Compare with a small per-channel tolerance (not exact sha256): GPU float
   math and possible premultiplied textures differ from the CPU oracle by ≤1–2 LSB.
   Known asymmetries to tolerate: the GPU `'linear-dodge'` (add, BLEND_ID 8)
   special path assumes premultiplied summation; the Canvas2D path degrades the
   8 GCO-less modes to source-over (cross-test those against this oracle only).

## Regenerating fixtures

Only when compositing semantics intentionally change:
`node scripts/render-corpus/gen-refs.mjs`, then review the diff under
`fixtures/` (doc JSON + PNG + manifest hashes) before committing.
