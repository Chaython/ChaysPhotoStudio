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
| `gpu-cdp.mjs` | Phase-2 GPU/CDP cross-test runner: renders every fixture through the production WebGL2 compositor via `window.__corpusRenderGpu` (`src/editor/engine/gl/corpus-hook.ts`) and compares against the CPU oracle with a per-channel tolerance. |
| `../../scripts/run-render-corpus.mjs` | Runner (`npm run test:corpus`): renders every fixture doc, compares against pins, prints per-fixture PASS/FAIL + pixel-diff stats, exits non-zero on mismatch. |

## Commands

```sh
npm run test:corpus        # run the corpus (node --import ./scripts/runner.mjs scripts/run-render-corpus.mjs)
npm run test:corpus:gpu    # GPU-vs-CPU cross-test (needs the app served + Chrome on CDP :9222; see below)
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
- `blend-if-this-gray`, `blend-if-this-channel-r`, `blend-if-under-gray`,
  `blend-if-under-channel-g`, `blend-if-multilayer-under` — Blend-If This-layer
  vs Underlying x gray vs per-channel on 8-bit, plus an under-layer path
  through a visible base + clipped child stack (`drawWithBlendIf` in
  `document.ts`).

## Semantics notes (phase-1 oracle)

- Straight-alpha 0–255 RGBA buffers throughout; W3C straight-alpha compositing
  `co = aS*aB*B + aS*(1-aB)*Cs + aB*(1-aS)*Cb`, `aO = aS + aB*(1-aS)` —
  exactly the GPU `BLEND_FS` main path (same 1e-6 division guards).
- The Canvas2D CPU path (`BLEND_GCO` in document.ts) falls back to
  `'source-over'` for the 8 modes without a GCO mapping (linear-burn,
  lighter-color, vivid-light, linear-light, pin-light, hard-mix, subtract,
  divide). The oracle implements their true W3C math — matching the GPU —
  which is the intended Photoshop semantics.
- Adjustment layers are out of phase-1 scope (no fixtures use them); blend-if
  is covered by five pinned fixtures (`blend-if-this-gray`, `blend-if-this-channel-r`,
  `blend-if-under-gray`, `blend-if-under-channel-g`, `blend-if-multilayer-under`)
  exercising This-layer vs Underlying x gray vs per-channel on 8-bit plus an
  under-layer path through a visible base + clipped child stack. The oracle's
  blend-if application mirrors `drawWithBlendIf` in document.ts.
- The runner pins `rgbaSha256` (raw RGBA) for exact comparison and also
  verifies the reference PNG file hash for corpus integrity.

## GPU/CDP phase 2 (GPU-vs-CPU cross-test)

`gpu-cdp.mjs` renders the same `fixtures/*.doc.json` through the app's real
GPU compositor and cross-checks against the CPU oracle (same fixtures, same
straight-alpha RGBA layout).

1. Serve the app: `npm run dev` (or `npm run build` → `node .next/standalone/server.js`).
2. Launch Chrome/Chromium with `--remote-debugging-port=9222`.
   For headless/software GL include
   `--use-angle=swiftshader --enable-unsafe-swiftshader`; the harness sets
   `localStorage['zphoto-gpu'] = '1'` and reloads because the app auto-disables
   GPU compositing on software rasterizers.
3. `npm run test:corpus:gpu` (defaults: app `http://127.0.0.1:3000`, CDP
   `http://127.0.0.1:9222`; override with `CORPUS_APP_URL` / `CORPUS_CDP_URL`).
   Also supports `--filter <substring>` and `--tolerance <0-255>` (default 2).

The app-side hook (`src/editor/engine/gl/corpus-hook.ts`, exposed by
`editor-app.tsx`) converts fixture draw ops into layer canvases using the
CPU oracle's hard-edged rasterizer (so source pixels match bit-for-bit and the
test isolates compositor math), runs `glCompositeDocument` offscreen, and
returns `{ width, height, rgba: number[] }` from the readback.

Comparison is per-channel pixel delta, not exact sha256: GPU float/half-float
math and Canvas2D premultiplication round-trips differ from the CPU oracle by
up to a couple of LSBs (default tolerance 2). `linear-dodge` is expected to
match exactly because the oracle mirrors Canvas2D GCO `lighter` (premultiplied
add), which is the GPU shader's BLEND_ID 8 special path. `hard-mix` is a
discontinuous step, so its threshold can resolve to opposite ends of 0/255 when
half-float intermediates land on the other side of 0.5; the runner accepts only
full-swing 0↔255 flips for that fixture, bounded to 0.5% of channels.

The first phase-2 runs caught two real defects that phase 1 could not see:
the CPU oracle ignored source pixel alpha in `blendInto` (transparent draw-op
regions were painted as opaque black, and the pinned references encoded that),
and the GPU shader's Color/Luminosity branches were wrong (Color duplicated
Hue; Luminosity fell through to the backdrop). Both are fixed and the
references regenerated.

## Regenerating fixtures

Only when compositing semantics intentionally change:
`node scripts/render-corpus/gen-refs.mjs`, then review the diff under
`fixtures/` (doc JSON + PNG + manifest hashes) before committing.
