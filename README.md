# Chay's Photo Studio

A source-available, browser-first photo editor with layered editing, Photoshop-inspired workflows, a WebGL2-accelerated compositor, and desktop/browser distributions. It aims for useful **Photoshop / GIMP / Photopea workflow compatibility**, not full feature-for-feature or plugin-binary equivalence.

[**Open the live editor**](https://chaython.github.io/ChaysPhotoStudio/) · [**Download builds**](https://github.com/Chaython/ChaysPhotoStudio/releases) · [**User guide**](docs/USER_GUIDE.md) · [**Feature & format reference**](docs/FEATURES_AND_FORMATS.md) · [**Tool parity audit**](TOOL_PARITY.md) · [**Cross-app parity chart**](docs/COMPETITOR_PARITY.md) · [**Report an issue**](https://github.com/Chaython/ChaysPhotoStudio/issues)

![Chay's Photo Studio icon](public/icon.svg)

## Start editing

1. Open the live editor or install a release from GitHub. Use **File → New**, **Open…**, **New from Clipboard**, or drag a supported image into the editor.
2. Select a tool in the left toolbar. Modify size, shape, sampling, selection mode and other settings in **Tool Options**. Right-click a tool group or use **Edit → Customize Toolbar…** to organize tools.
3. Keep edits reversible with layers, masks, adjustment layers, Smart Objects / Smart Filters, named Paths, History snapshots and Layer Comps.
4. **File → Save Project** stores an editable `.zproj.json`. **Export As…** produces shareable raster or supported layered files. Use **File → Recent & Recovery…** after an interruption; current desktop/browser builds also let you download portable backups of recovery snapshots.

**Privacy & connectivity:** Most editing and local file processing run on your device; your images are not uploaded merely by opening them. **AI image generation and explicitly selected remote providers are network services** and may transmit prompts or image content. Optional local ComfyUI and desktop filter programs are separate installations. See [offline limitations](docs/FEATURES_AND_FORMATS.md#offline-use-and-privacy).

## Editor capabilities

| Area | Available in the current `main` branch |
|---|---|
| **76 registered tools** | Move/transform, rectangular/elliptical/single-row/single-column marquee; Lasso/Polygonal/Magnetic; Object/Quick/Brush selection; Magic Wand; crop/perspective crop; painting, erasers, healing, retouching, Pen/Path tools, editable Type/Shapes, Hand/Zoom — plus fifteen GIMP-style tools (Alignment, Rotate, Scale, Shear, Perspective, Unified/Handle/Cage/Warp Transform, Flip, Scissors/Foreground Select, Airbrush, Ink and MyPaint Brush) reachable from the same toolbar and All Tools dialog |
| **Selections** | New/Add/Subtract/Intersect, Color Range, Select Subject, Focus Area, Grow/Similar, Select & Mask edge refinement, channels and luminosity selections, feather/smooth/contract/expand |
| **Layers & masks** | Raster, native text/shape, adjustments, Smart Objects with Smart Filters, alpha/vector masks, clipping, blending, Layer Styles, alignment, layer duplication into another document, Layer Comps |
| **History & automation** | Undo/redo, durable snapshots and snapshot notes, Actions recording/playback with Photoshop `.atn` import/export, Batch / Image Processor, scripting console and portable recovery snapshot exports |
| **CSV Bulk Create** | File → Bulk Create from CSV: merge {{Column}} placeholders in editable text layers with up to 100 CSV rows, preview input, select output format and export independent PNG/JPEG/WebP designs without modifying source layers. Local only; no image placeholders or advanced automatic layouts. |
| **Offline design templates and brand kits** | File → Design Templates & Brand Kits: save current layered project as a categorized, previewable editable template; open new document from template; local IndexedDB library, portable template/brand-kit JSON import/export. Apply saved hex swatches and font families to editable shapes/text; place imported logos as Smart Objects. Linked color/font token references on editable layers propagate updates from saved kits into open documents, with Undo/Redo, project persistence and offline last-value fallback. No stock library, shared cloud tokens, publishing or template marketplace. |
| **Web assets (Fireworks-inspired)** | File → Web Slices & Hotspots: draw/edit rectangular slices and rect/circle/polygon hotspots in a preview or with the canvas Slice/Hotspot tools, preserve regions in native project saves, and export cropped images plus an HTML image map with `rect`/`circle`/`poly` areas. Native Fireworks project and page/state parity are not provided. |
| **Artboards / Pages tree** | File → Artboards / Pages: named artboards, grid layouts, individual layer selection, Undo/Redo and PNG/JPEG/WebP export. The Fireworks-style Pages panel derives Canvas, artboard, excluded/stale-assignment and read-only PDF provenance views from one authoritative layer stack; shared and directly assigned layers remain editable in place. Optional Normal/Hover/Pressed Layer Comp snapshots export images and a CSS-only rollover HTML preview. Project saves retain metadata. There are no independent page-local stacks or native Fireworks states. |
| **Retouching** | Healing and Spot Healing, Patch, Content-Aware Move/Fill, Clone/Pattern Stamps and source transforms, Mixer/History Brushes, Dodge/Burn/Sponge, Blur/Sharpen/Smudge, red-eye correction |
| **Transforms** | Free Transform, editable Transform/Split Warp, Puppet Warp, crop/perspective crop, smart guides and distance labels; Liquify |
| **Color** | RGB/HSL/Lab and related adjustments, curves, gradient controls, HDR-aware operations where supported, proof-color preview and gamut warnings, PPI/rulers/guides/grid; Color Lookup imports `.cube`, `.3dl` and `.look` LUTs; HDR Toning and Desaturate adjustment layers |
| **File information** | EXIF, XMP/IPTC, camera and GPS metadata inspection; editable File Info and metadata-aware export/sidecar workflows where supported |
| **Interface** | Classic/custom plus Photoshop-, Illustrator-, GIMP- and Fireworks-style workspaces, themes including OLED black and a Fireworks Expanded Mode-inspired light chrome, floating panels, eight desktop dock locations (left, right, top, bottom and four corners), touch-first mode, keyboard shortcut customization, lazy-loaded panels and dialogs |

The table is a **capability summary**, not a claim that every combination of file format, effect, layer type, bit depth, or Photoshop feature is supported. Review [the tool audit](TOOL_PARITY.md) and [known limits](docs/FEATURES_AND_FORMATS.md#known-compatibility-limits) before using unfamiliar formats on important files.

### Workspaces, tools and shortcuts

Choose **Classic / custom**, **Photoshop-style**, **Illustrator-style**, **GIMP-style** or **Fireworks-style** from the Workspace selector. Each application-inspired template rearranges the same registered tools into familiar flyout groupings and stacks the panel inspector the way the original app does — the Fireworks template reproduces Expanded Mode with a two-column Select/Bitmap/Vector/Web/Colors/View toolbox, a standard command toolbar, the Original/Preview/2-Up/4-Up view bar, Optimize/History/Align above Pages/States/Layers, and a Properties strip with contextual tool options below the canvas — while every tool and panel stays reachable in all templates. Color themes (Dark, Light, OLED black, Photoshop-inspired and Fireworks Expanded) are independent from workspace layout; the Fireworks workspace applies its light-gray theme automatically and restores your previous theme when you switch away. On desktop, panels may be docked **left/right/top/bottom and in all four corners**, or floated. Dock dimensions adapt to the active content (Open Files is a compact strip); resizing by dragging preserves a manual size and double-clicking the divider restores automatic fitting. Open **Window → All Tools / Tool Search** to filter and launch tools by name, category or shortcut. These improvements were merged in [PR #81](https://github.com/Chaython/ChaysPhotoStudio/pull/81).

Open **Help → Keyboard Shortcuts** (or **Edit → Keyboard Shortcuts…**) to inspect/change bindings. Several Photoshop-style tools share a letter and **cycle** on repeated presses; they do not all have distinct default keys. The Pen group now includes **Standard Pen**, **Freeform Pen** and **Curvature Pen** (P); the Type group includes **Horizontal/Vertical Type Mask** selection tools (T). These are in `main` after [PR #82](https://github.com/Chaython/ChaysPhotoStudio/pull/82).

### File support in brief

**Open/import:** native PNG/JPEG/WebP/GIF/AVIF/SVG where the webview decodes them; custom PSD/PSB, TIFF, TGA, BMP, QOI, PNM/PFM, Radiance HDR, ICO/ICNS, PCX and other supported formats; some structured third-party project containers via dedicated parsers or raster preview extraction. Camera RAW, HEIC/HEIF, JXL, JPEG 2000 and exotic/partial document formats are **decoder- and platform-dependent**. The LibRaw WASM path attempts true sensor decoding, with an embedded-preview fallback when decoding fails. RAW imports can preserve original bytes (up to 64 MiB) as redevelopable Smart Objects; development settings and optional imported Lensfun corrections can be reapplied. This is not universal camera or high-bit-depth compatibility.

**Video frames:** open MP4/WebM/MKV to preview, scrub, enter an exact timestamp or step approximately by 1/24, 1/25, 1/30 or 1/60 seconds before **Import frame**; this does *not* create a video-editing timeline. **Export:** PNG, JPEG, WebP, TIFF (including supported 16-bit options), BMP, TGA, QOI, PPM, ICO, OpenRaster and PSD, plus native editable `.zproj.json`. PSD and PSB layered export support 8/16-bit RGB documents and simple scene-linear 32-bit RGB round-trips **only when Photoshop-origin `hdrt` color-mode metadata is available**. New HDR documents without that metadata must use the native project format until a verified Photoshop HDR metadata writer exists. Photoshop-native adjustment layers, text, shapes and Smart Objects are not yet fully interoperable. Original Photoshop folder delimiters and supported zero-channel adjustment records are retained for re-export when the imported layer order is unchanged. Imported Photoshop text/Smart Object/vector descriptors remain opaque, but the exporter now fingerprints their raster pixels, mask, and geometry: unchanged source descriptors can be retained; edited raster previews trigger explicit confirmation and are exported without stale native descriptors. The Layers panel now shows original nested Photoshop folder paths as read-only context; Studio cannot yet edit nested groups or render the retained Photoshop-only adjustments; their appearance in Photoshop may differ from the Studio preview. Export warns before omitting/rasterizing incompatible editable layers, and refuses complex HDR layer stacks instead of silently downconverting. ZIP-with-prediction import and Lr16/Lr32 high-depth layer blocks are supported. Photoshop indexed palettes/transparency and legacy ResolutionInfo are supported; Photoshop 8/16-bit Lab and CMYK are converted to approximate RGB previews; these conversions are not ICC-managed and are not exported back as native Lab/CMYK. RGB exports discard incompatible CMYK/Lab ICC profiles and indexed transparency resources; unknown Photoshop blend mode keys are preserved for unchanged layers even when Studio cannot preview them faithfully. Export also regenerates duplicate Photoshop layer IDs (`lyid`) to avoid ID collisions after duplicating imported layers. Extra merged RGB spot/alpha channels can survive compatible PSD/PSB and native-project round-trips, but are not directly editable; changing the document dimensions or bit depth warns before dropping them. Layer protection (`lspf` plus legacy transparency-protection flags) is imported; unchanged partial locks retain their Photoshop settings, while Studio's single lock toggle maps changes to locked/unlocked states. Validate PSD/PSB fixtures with `bun run psd:validate`.
**PDF / PDF-compatible Illustrator:** PDF.js now renders actual page contents offline, including text and vectors, into **editable raster page layers**. Multi-page imports offer first-page, a specific page, or all pages (up to 32, within a memory budget). PDF fonts, editable paths, and PDF-native text are **not** preserved as editable objects; EPS still uses its existing embedded-preview/partial parser fallback. Encrypted/corrupt PDFs produce errors rather than blank placeholder documents.


See [Feature & Format Reference](docs/FEATURES_AND_FORMATS.md) and [real-camera RAW tests](docs/RAW_CODEC_CORPUS.md) for support details. Six selected cameras passed LibRaw sensor-decoding checks; untested compression variants, precision, color matching and RAW round-trip fidelity are not guaranteed.

**Browser regression coverage:** CI exercises the exported editor in headless Chromium, including eight dock positions, saved/manual/automatic sizing, panel context menus, workspace switches, PNG import, layer Undo/Redo, GIMP script lazy-loading and explicit Scheme worker cleanup, real PSD imports and mobile startup. See [development/testing](docs/DEVELOPMENT_AND_TESTING.md#automated-chromium-interaction-tests). Native Electron/GIMP and multi-camera RAW integration are separately validated where possible.

## Plugins, AI and filters

- **Native Chay plugins:** manifest/script extensions with a permission model and worker-based execution. Only install extensions you trust.
- **Photoshop UXP compatibility:** practical selected manifest, `batchPlay` and command APIs; not a complete UXP runtime and not binary Photoshop `.8bf` support.
- **GIMP compatibility:** `.gbr` brush/`.ggr` gradient assets, filter discovery and script analysis. Electron can invoke **GIMP 3 PDB procedures** and supported Python/Script-Fu source **on demand** through a separate installed GIMP, alongside optional G'MIC/GEGL programs. The embedded Scheme subset or opt-in Pyodide runtime runs only when selected; neither emulates the full GIMP API.
- **AI helpers:** local selection/subject, masks, cleanup and image analysis; optional ComfyUI workflows if independently configured; remote Pollinations/custom image generation requires internet and may transmit prompts or image data.

Expanded GIMP compatibility was merged in [PR #83](https://github.com/Chaython/ChaysPhotoStudio/pull/83). Native GIMP commands are **Electron-only** and require a trusted installed GIMP 3; the Pyodide interpreter is downloaded only when explicitly requested and therefore needs internet on first use. See the [user guide](docs/USER_GUIDE.md#plugins-automation-and-optional-ai) for common workflows.

## Install, build and run

The editor is distributed via web/PWA, Electron desktop (including Windows portable), Tauri WebView, and Chrome/Firefox browser plugin. Embedded WebView releases apply a CSP; native window position/size can persist, and desktop builds check for updates automatically. **About → Automatic updates** also lets testers opt into the **beta channel** for every continuous `main` build. [**Distribution and releases**](DISTRIBUTION.md) lists package formats, GitHub Actions and signing behavior.

| Distribution | Local editor assets | Important distinction |
|---|---|---|
| **Web / PWA** | PWA caches the shell after installation | First load needs a hosted page; cached content and browser storage can be cleared |
| **Electron** | Bundled Next.js standalone server and Chromium | Runs a local server internally; does not require an external hosted editor |
| **Tauri WebView** | Default releases embed the static frontend | Uses OS WebView2/WKWebView/WebKitGTK; a separate Windows offline-runtime installer is built; signed automatic updates follow stable by default, beta on opt-in |
| **Browser plugin** | Bundled static app in extension | Right-click images for import, subject to remote image access/CORS |

The **additional Windows WebView2 offline installer** is now configured in `main` ([PR #85](https://github.com/Chaython/ChaysPhotoStudio/pull/85)); its release filename starts `webview-windows-offline-x64--` once the release job successfully publishes it. Embedded-release CSP, native window persistence, portable recovery exports and a manual update checker are now in `main` after merged [PR #86](https://github.com/Chaython/ChaysPhotoStudio/pull/86). Authenticode signing is optional and requires publisher-provided secrets.

### Local development

Requires Node.js 20+ or a compatible recent Bun runtime; native desktop packages also require their platform toolchains.

```bash
bun install
cp .env.example .env     # adjust SQLite / Prisma environment if needed
bun run db:push
bun run dev              # http://localhost:3000
```

Run targeted checks before a PR:

```bash
bun run tools:validate
bun run page-tree:validate
bun run artboard-layer-assignment:validate
bun run help:validate
bun run dist:validate
bun run autosave:validate
bunx tsc --noEmit
bun run lint
```

Build/packaging entry points:

```bash
bun run build            # Next.js standalone web bundle
bun run app:dist         # Electron installer for host OS
bun run app:dist:win     # Windows Electron setup + portable
bun run webview:build    # Tauri static editor (requires Rust / OS SDK)
bun run ext:build        # Chrome and Firefox extension bundles
bun run dist:all         # Shared icons, web build, Electron & extensions (not Tauri)
```

**CI:** `.github/workflows/ci.yml` runs validations and build smoke tests; `.github/workflows/release.yml` produces per-platform artifacts, GitHub Pages and GitHub Releases with SHA-256 checksums. `bun run dist:all` is *not* a substitute for native cross-platform release jobs.

## Repository and documentation

| Path | Responsibility |
|---|---|
| `src/editor/` | Editor state, tools, layers, image processing, formats, plugins, workspace and Help content |
| `src/editor/help/topics.ts` | **Canonical in-app Help content**, generating `docs/USER_GUIDE.md` |
| `src/editor/constants/tools.ts` + `src/editor/tools/registry.ts` | Tool definitions, options, key groups and implementations |
| `src/editor/formats/` | File import/export handlers, structured document codecs and metadata |
| `electron/` · `webview/` · `extension/` | Platform-specific shells and installers |
| `scripts/` · `.github/workflows/` | Build, distribution, regression tests and CI |
| [**User Guide**](docs/USER_GUIDE.md) | Tutorials and troubleshooting, mirrored in the app |
| [**Feature & Format Reference**](docs/FEATURES_AND_FORMATS.md) | Formats, bit depth, runtime limitations and feature overview |
| [**Tool Parity Audit**](TOOL_PARITY.md) | Photoshop-style tool audit and remaining tool work |
| [**Cross-app Parity Matrix**](docs/COMPETITOR_PARITY.md) | Photoshop, GIMP, Fireworks CS6, Illustrator and PhotoCraft; status, priorities and fidelity limits |
| [**Attributions**](docs/ATTRIBUTIONS.md) | Inspiration credits, provenance notes and where this project deliberately differs from the projects it draws ideas from |
| [**Canva and Creative-Suite Comparison**](docs/CREATIVE_SUITE_PARITY.md) | Canva, Adobe Express, Figma, Affinity, Photopea, Pixlr, Krita, Inkscape and Clip Studio; missing and partial features |
| [**Distribution Guide**](DISTRIBUTION.md) | Native builds, release artifacts, optional configuration and packaging |
| [**Development & Testing**](docs/DEVELOPMENT_AND_TESTING.md) | Source-of-truth files, validation scripts, CI and release smoke tests |
| [**Changelog**](CHANGELOG.md) | Historical changes; upcoming PRs are not treated as released |

**Documentation maintenance:** Edit `src/editor/help/topics.ts` rather than directly changing the generated User Guide; run `bun run help:generate` and `bun run help:validate`. Feature claims should reflect merged code or be explicitly labeled pending.

## Licensing

Free for personal and educational use under a **non-commercial, source-available license**; commercial use requires licensing, and redistribution/modifications have additional restrictions. This is **not an OSI-approved open-source license**. See [LICENSE](LICENSE) for the authoritative terms. Commercial contact: **chaython@live.ca** · [Support development](https://github.com/sponsors/Chaython). The project is not affiliated with Adobe, GIMP or Photopea.

Work in this repository is original. Other open-source projects — PhotoCraft in particular — are credited as **inspiration**, never as a source of code; see [Attributions](docs/ATTRIBUTIONS.md).

<!-- chaython-funding:start -->
## Support development

Support this project through [GitHub Sponsors](https://github.com/sponsors/Chaython), [Patreon](https://patreon.com/Chaython), [Buy Me a Coffee](https://buymeacoffee.com/chaython), or [PayPal](https://paypal.me/ChaythonM).

Crypto donations:

- **Ethereum (ETH):** `0x201B6E0B0282BBAE1592C24f9CbD39009A70F7d7`
- **Bitcoin (BTC):** `32o7JmXgFcs4R1SbcLLVKQCRw9KHkhneJi`
- **Solana (SOL):** `BDicyUL9zizDeYBLw8oBwotv6jtHotLLQD7Bcqg2atLk`
- **USDC (Base network):** `0xBeD35dcAd9F1A32459B3C0DF004371EBE939E760`

**Send USDC only on Base.**
<!-- chaython-funding:end -->
