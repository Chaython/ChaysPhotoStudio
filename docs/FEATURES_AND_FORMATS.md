# Feature, format and compatibility reference

This guide documents **the current `main` branch**. It distinguishes an import extension being *recognized* from successful decoding, editing with intact structure, and round-trip export. See [README](../README.md), [Tool Parity Audit](../TOOL_PARITY.md), [Cross-app Parity Matrix](COMPETITOR_PARITY.md), [Canva & Creative-Suite Comparison](CREATIVE_SUITE_PARITY.md), [User Guide](USER_GUIDE.md), [Distribution](../DISTRIBUTION.md), [Development & Testing](DEVELOPMENT_AND_TESTING.md), and [Changelog](../CHANGELOG.md).

## Feature availability at a glance

The current tool registry has **76 tools** across Move, Selection, Sampling, Crop/Measurement, Painting, Retouching, Drawing/Type and Navigation (including fifteen GIMP-style tools: Alignment, Rotate, Scale, Shear, Perspective, Unified/Handle/Cage/Warp Transform, Flip, Scissors/Foreground Select, Airbrush, Ink and MyPaint Brush). Several tools share a default shortcut and cycle on repeated presses. You can change shortcuts in **Help → Keyboard Shortcuts**. This number counts tools, not every menu command, layer effect or panel.

| Area | Working functionality | Important limit |
|---|---|---|
| Workspace | Classic/custom and Photoshop-style layouts; eight dock destinations (left/right/top/bottom + four corners), automatic content-fit dock sizing and independent manual overrides, floating panels and searchable All Tools dialog; multiple themes and touch mode | Some complex drag/drop and panel arrangements still need real browser verification |
| Brushes | Brush, Pencil, Mixer, Erasers, History/Art History, procedural/imported brush tips, pen-pressure/tilt mappings, symmetry and dynamics | Some tips and third-party brush engines have limited fidelity |
| Selection | Marquee (including single row/column), Lasso/Polygon/Magnetic, Magic Wand, Quick/Object Selection, Selection Brush, Color Range, Focus Area, Select Subject, Select & Mask | Subject/complex hair segmentation quality varies; optional AI engines are not always local |
| Paths and text | Pen, Freeform Pen, Curvature Pen, Horizontal/Vertical Type Mask, Path/Direct Selection, editable text, shape layers and path-derived shapes | Advanced vertical typography, curve fitting and Photoshop round-trip fidelity remain limited |
| Retouch | Clone/Pattern stamps, Healing/Spot Healing, Patch, Content-Aware Move/Fill, Red Eye, Color Replacement, Blur/Sharpen/Smudge, Dodge/Burn/Sponge | 16/32-bit destructive edits can require guarded paths; unsupported combinations should refuse rather than quantize |
| Compositing | Layers, masks, adjustment layers, clipping, Blend-If/Layer Styles, groups, Smart Objects/Filters, Layer Comps, vector paths | Not every imported PSD/PSB live effect maps exactly onto the editor |
| Layout and transform | Free Transform, Warp/Split Warp, Puppet Warp, crop/perspective crop, Smart Guides, rulers, canvas/layer alignment and distribution | 32-bit geometry and compound layer interactions have conservative safety restrictions |
| Color | Histogram/info readouts, adjustment and channel workflows, proof colors/gamut warnings, supported high-depth/HDR operations, resolution metadata; Color Lookup imports `.cube`, `.3dl` and `.look` tables; HDR Toning and Desaturate adjustment layers | HDR operation support depends on working-pixel representation; ICC/CMYK proofing is approximate |
| File Info | Searchable EXIF/IPTC/XMP/ICC metadata with supported editable descriptive fields, metadata-conscious exports/sidecars | Not all vendor-specific tags are editable or round-tripped |
| CSV-driven designs | File → Bulk Create from CSV maps {{Header}} placeholders in editable text layers to literal CSV cells; supports UTF-8 quoted cells/newlines, previews up to four rows and exports up to 100 designs as PNG/JPEG/WebP. Uses detached rendering, preserving the source document | No CSV-to-image/shape/style bindings or new layered project per row, no Canva publishing; file capped at 1 MiB and 64 columns; browser-download fallback limited to 20 rows |
| Design templates and brand kits | Local File → Design Templates & Brand Kits: editable layered-project template gallery with thumbnail/category/search, duplicate-new-document opening and import/export; saved brand palettes, installed font references and bounded logo assets, with direct application and persistent linked color/font IDs on editable shape/text, Smart Object logo placement and kit-update propagation | IndexedDB storage is per browser/device and may be erased by site-data removal; export JSON for backup. Templates capped at 32 MiB; font names do not install fonts. Linked color/font style IDs are embedded in Studio documents, and saved kit updates propagate to open linked documents. No automatic propagation into closed files, approvals, collaboration, stock marketplace or Canva native project import | 
| Web assets | File → Web Slices & Hotspots offers editable rectangular slices plus rect/circle/polygon hotspots (canvas tools and preview dialog, draggable polygon vertices), native project persistence, cropped PNG/JPEG/WebP assets and a standalone clickable HTML image map with `rect`/`circle`/`poly` areas | No native Fireworks layered PNG, polygon slices, or web page/state prototypes |
| Artboards/pages and basic rollover states | File → Artboards / Pages defines up to 64 named regions with page-specific visible layers and Undo/Redo. The Fireworks-style Pages panel provides a searchable, collapsible tree of Canvas, document artboards and read-only one-based PDF provenance groups over the same global layer stack; it distinguishes shared/direct assignments, artboard inclusions/exclusions, stale assignments and untagged PDF layers. Layer visibility, rename, selection and context menus are available in editable branches, while PDF provenance rows are inert, global reordering and artboard assignment remain in the flat Layers panel. Existing Layer Comps can be captured and assigned to Normal, Hover and Pressed appearances; export writes PNG/JPEG/WebP images plus CSS-only HTML rollover previews. Projects, History snapshots and duplication preserve artboard assignments and layer-level PDF provenance. | Shared master canvas and editable layer stack; the tree is a derived view rather than independent page-local stacks. Outside-canvas pages, Fireworks States/symbols/transition engines and native Illustrator/Fireworks interchange remain unsupported. |

### Layer, selection and adjustment workflow

Use separate layers for painting and imported assets. **Layer → New Adjustment Layer** keeps many tonal/color changes editable. **Layer → Layer Mask** supports Hide/Reveal selection, copy/paste/replace, enabling/disabling and applying raster masks where valid. Use vector masks, clipping masks and path-to-shape conversion for geometric workflows. **Layer → Layer Style** includes editable effect settings and style clipboard commands.

**History:** one-step undo/redo is not a replacement for named snapshots. The **History** panel can save durable snapshots with notes; restore or compare them independently from recent undo. **Layer Comps** store layer-state variants and provide export workflows.

**Selection cleanup:** **Select → Modify** includes Border, Smooth, Expand, Contract and Feather; **Select → Grow (Similar Colors)** expands connected similar-color regions, while **Similar** finds disconnected matching colors. **Select and Mask** allows edge refinement and mask-oriented output. **Edit → Stroke Selection…** adds the selection boundary to a separate layer.

### Color Lookup LUT interchange

**Image → Adjustments → Color Lookup…** (and **Layer → New Adjustment Layer → Color Lookup**) accepts three interchange formats. The reader picks the format from the file extension and falls back to sniffing the content, so a misnamed file still loads:

| Format | Producer | What is read |
|---|---|---|
| `.cube` | Adobe, DaVinci Resolve | `LUT_3D_SIZE` 8–65, `LUT_1D_SIZE` (baked to a diagonal 3D), `TITLE`, `DOMAIN_MIN`/`DOMAIN_MAX`, `#` comments |
| `.3dl` | Autodesk Lustre / Flame | Optional `3DMESH` magic, the `Mesh <inBits> <outBits>` declaration (cube edge `2^inBits + 1`, output code range `2^outBits - 1`), an optional **shaper** input row, and blue-fastest node order. Without a declaration the cube edge is read from the row count and the code range from the largest node value |
| `.look` | SpeedGrade | XML `<size>` and `<data>`: little-endian float32 RGB triplets (four floats per entry — RGBA — are also accepted, the alpha is dropped), red-fastest |

Files written as **UTF-16** with a byte-order mark are decoded correctly; UTF-8 is the default.

The `.3dl` **shaper** row is a 1-D input curve. It is kept exact and applied to each channel ahead of the 3-D lookup rather than baked onto the cube grid — a bake would have to resample the curve onto the cube's node spacing and would bend its breakpoints. A shaper that is a plain even ramp is dropped, because it bends nothing.

Sampling is **tetrahedral** (four corner fetches, six tetrahedra), which is sharper than trilinear on saturated LUTs. Imported tables are held in a session registry rather than in layer parameters, so an adjustment layer's parameters stay JSON-serializable — `{ lutId, strength }` only.

### HDR Toning and Desaturate

**HDR Toning** is available as a destructive adjustment and as an adjustment layer, with two methods:

- **Exposure / Gamma** — an exposure and gamma curve applied in linear light. At neutral settings it changes nothing.
- **Local Adaptation** — the scene's log luminance is split into a blurred **base** layer (the overall shape of the scene) and **detail**. The base is compressed toward its own mean, the detail is boosted, and the scene is re-keyed to the middle grey that its geometric mean luminance defines. Shadow/highlight lift, saturation and vibrance follow.

The operation works on 8-bit sRGB documents and on 32-bit scene-linear Float32 buffers; a scene-linear buffer is read as linear rather than decoded from sRGB, and the result is a display-range image because a tone mapper compresses highlights rather than preserving them.

**Desaturate** is available as a destructive adjustment and as an adjustment layer, with two genuinely different neutral definitions:

- **Luminance** — keeps the pixel's Rec.709 luminance. A saturated green stays bright.
- **Lightness (HSL)** — keeps the HSL lightness `(max + min) / 2`. A saturated green becomes a mid-grey.

### Photoshop Actions (`.atn`) interchange

The **Actions** panel loads and writes Photoshop action files. **Load Photoshop actions (.atn)** reads version 16 (Photoshop 6 and later) and the version 12 (Photoshop 5) legacy dialect; **Save all actions as Photoshop .atn** writes version 16. The reader and writer implement the Action Descriptor binary vocabulary in full — references, descriptors, lists, unit floats, text, enumerations, integers, booleans, classes, aliases, paths, raw data and object arrays — with bounds, item-count and nesting limits, and a file Photoshop wrote round-trips byte for byte.

Thirty-three Photoshop events map onto studio operations: Gaussian, Box, Motion and Radial blur, Add Noise, Unsharp Mask, Median, Dust & Scratches, High Pass, Minimum/Maximum, Offset, Wind, Twirl, Spherize, Wave, Pinch, ZigZag, Crystallize, Mosaic, Emboss, Average, Find Edges, Brightness/Contrast, Hue/Saturation, Posterize, Threshold, Vibrance, Invert, Desaturate, Equalize, Flatten Image and Image Size. Numeric parameters are clamped to the studio's own control ranges, and an event whose settings the studio cannot express exactly — a different blur method, a colour-range Hue/Saturation, a multi-generator Wave — stays a **kept step**: stored verbatim, visible in the panel and skipped on playback, so importing and saving again writes the original bytes back. Studio operations Photoshop has no event for export as visible placeholder steps Photoshop skips rather than being dropped silently.

### Channel editing targets (multi-channel editing)

**Image → Adjustments → Desaturate…** and the Channels panel now support **editing targets**: Shift-click colour rows (R/G/B) to add or remove them from the editing set, or plain-click to view one channel alone. All three selected returns to Composite. When a subset is targeted, raster tools (brush/pencil/erasers/clone/pattern/heal/mixer/history brushes), bucket, gradient and Fill write **only** the targeted colour components — every other component, including layer alpha, is preserved **byte-for-byte** (HDR values, signed zeros and NaN payloads included at 8/16/32-bit). Erasing under a colour target paints the toolbox background colour into the targeted components, preserving transparency.

**Refusals:** Move/transforms, Camera Raw (`camera-raw`), HDR Toning (`hdr-toning`) and new-layer render options are refused transactionally when a colour subset is targeted. RGB only today; CMYK/Lab stay at Composite until a channel model exists for them. With no target (`composite`, the default), behaviour is unchanged and there is no overhead.

**Paint into saved channels:** Saved alpha channels can be targeted as a grayscale editing target from the Channels panel. When a saved channel is the editing target, painting tools (brush/pencil/erasers) and Fill write into that channel's mask instead of layer pixels, with selection constraints and eraser background-colour semantics intact. See [MULTI_CHANNEL_EDITING.md](MULTI_CHANNEL_EDITING.md).

See [MULTI_CHANNEL_EDITING.md](MULTI_CHANNEL_EDITING.md) for the design, commit-site mapping, phased milestones and validator.

### High-bit-depth/HDR behavior

The editor includes 16-bit-float and 32-bit scene-linear infrastructure, guarded native/float pixel read/write paths, HDR-aware compositing and selected high-depth fills/transforms. Do **not** interpret that as universal 16/32-bit fidelity for every filter, tool, codec, plugin or PSD round trip.

- The active document's working depth and the chosen operation govern whether pixels are retained at high precision.
- Imported/converted TIFF and selected HDR sources can contain more than 8-bit samples.
- Some destructive retouch operations are blocked where a preview-only Canvas2D path would lose precision; use non-destructive workflows or an 8-bit duplicate when necessary.
- 32-bit HDR Merge, Flatten and related operations have compatibility guards for unsupported stacks rather than silently flattening to SDR.
- Verify scene-linear values and metadata before delivering scientific or HDR-critical projects.

## Format support

### Open/import: capability classes

| Input | Current behavior | Caveat |
|---|---|---|
| PNG, JPEG, GIF, WebP, AVIF, SVG | Uses the webview/browser decoder where possible | Alpha, animation and specific bit depths are runtime-dependent |
| PSD / PSB | Layered 8-/16-bit RGB import/export and simple 32-bit Float32 RGB round-trips only with preserved Photoshop-origin `hdrt` color-mode metadata; Lr16/Lr32, ZIP prediction, indexed palettes/transparency and PSD/PSB v2 writing | Imported Photoshop text, shapes, adjustments and Smart Objects are not yet reconstructed as their native editable counterparts. Zero-size Photoshop group markers (lsct/lsdk) and recognized zero-channel adjustment records are retained and re-emitted only with unchanged layer order. Original nested Photoshop group ancestry is displayed beneath imported layers in the Layers panel (read-only); Photoshop folder markers containing *only* valid, empty channel compression headers are now treated as non-rendering section dividers instead of being discarded; group ancestry remains read-only and markers with meaningful channel data remain unsupported. real nested grouping cannot yet be edited, and retained adjustment records are Photoshop-only and not represented in Studio's rendering. Imported Photoshop text, placed Smart Object and vector descriptors are retained as opaque records only while the layer's pixels, mask and geometry match the imported source; modified raster previews are exported without stale native descriptors after explicit confirmation. Export warns before rasterizing or omitting these. Browsers without float16 Canvas2D reduce imported 16-bit layers to 8-bit previews and now report that precision loss; new 32-bit HDR documents cannot export as Photoshop files without authentic HDR metadata; complex 32-bit HDR compositing/interchange, modern FX descriptors and full ICC-managed CMYK remain incomplete; inverted CMYK channels and 8/16-bit Lab can now produce approximate RGB previews; neither preserves an editable Lab/CMYK working color mode or implements a complete ICC conversion. Exporting as RGB drops incompatible source CMYK/Lab ICC profiles and indexed-only transparency metadata. Photoshop `lyid` values are preserved when unique and regenerated for duplicated layers, preventing ID collisions on interchange. Layer protections (`lspf` transparency/composite/position bits plus older layer-record transparency lock) are respected; partial Photoshop protection conservatively appears as a full Studio lock, and source flags are kept unless the lock is changed. Original PSD blend keys (including unsupported modes) are preserved on unchanged layers; Exclusion maps correctly instead of silently becoming Difference. Photoshop RGB Blend If split black/white sliders now import into Studio's editable Advanced Blending panel and export back to the matching PSD/PSB range. The original byte ranges for other channels are retained; if several Photoshop channels have active Blend If constraints, Studio previews only one and warns because its native compositor cannot combine them faithfully. Switching the edited channel clears the previously represented channel while preserving unrelated source ranges. Hard Light (`hLit`), Soft Light (`sLit`), and Linear Dodge (`lddg`) now use Adobe's standard PSD/PSB blend keys while still recognizing older Studio-exported aliases. Imported Photoshop raster masks now honor disabled state, relative positioning, and the default color outside their stored rectangle; inverted raster mask samples and outside colors are normalized to Studio alpha for correct preview and export appearance (the original inversion flag itself is not retained); Photoshop combined real user/vector mask channel `-3` is safely skipped instead of being decoded with incorrect dimensions (avoiding import failure), but is not yet rendered, editable, or preserved on export; vector mask and feather/density parity remain outstanding. |
| TIFF / TIF | Dedicated TIFF reader (supported 8/16-bit, selected compression) | Floating TIFF and some uncommon compressions/color models aren't universal |
| BMP, TGA, QOI, PNM/PPM/PGM/PBM/PAM, PFM, Radiance HDR, PCX, ICO/ICNS, DDS/IFF/ANIM | Dedicated/native/fallback codecs according to format | Not all subtypes or compression variants decode; verify output |
| OpenRaster (.ora), XCF, Krita/Sketch/other project containers | Dedicated structured parsers for supported cases; otherwise embedded preview or raster fallback | Original editable effects and vector/text fidelity vary by container |
| PDF, EPS/AI and design/document containers | Selected embedded images, objects/text and preview extraction | Not a full PDF/Illustrator/InDesign rendering or editing engine |
| HEIC/HEIF, JPEG XL, JPEG 2000 | Runtime-native decode where available or suitable fallback/embedded preview | Browser/WebView codec availability varies; recognized extension ≠ decoder |
| Camera RAW (DNG, NEF, CR2, CR3, ARW, RW2, RAF, ORF etc.) | Lazy LibRaw/WASM sensor decode, adjustable development settings, optional original-source RAW Smart Objects (up to 64 MiB), imported Lensfun XML calibration for unambiguous matches; embedded-preview fallback | Six selected camera samples passed sensor-decode checks; untested compression variants, exact color/orientation and RAW round-trip are not guaranteed. Oversized originals cannot be embedded |
| OpenEXR and specialized scientific/medical images | Supported regular scanline/tiled and multipart EXR with NONE/RLE/ZIP/ZIPS compression; FITS; DICOM uncompressed and selected encapsulated RLE/JPEG/JPEG-LS/JPEG 2000 transfer syntaxes; multipage TIFF/DCX | Deep/multiresolution EXR, other compressors, additional DICOM variants, high-depth output and diagnostic accuracy are not guaranteed |
| MP4, WebM, MKV | Local video preview, timestamp selection and approximate FPS-based frame stepping (24/25/30/60), with seek-ready gating and selected-frame import. Real Chromium two-tone WebM regression test added. | Only imports one still frame, not an editable video timeline. Codec support depends on browser/WebView; FPS stepping is an estimated time interval, not guaranteed source-frame indexing. |
| Native `.zproj.json` | Editable project round-trip | Prefer this for work-in-progress; backups depend on the chosen storage location |

**Do not rely on an extension appearing in the Open dialog as a guarantee of compatibility.** Supported file *families* do not imply every color profile, camera, compression mode, page, animation, metadata tag, proprietary layer, or HDR representation is supported.

### Export/save

| Output | Notes |
|---|---|
| `.zproj.json` native project | Recommended for continued editing: layers, supported masks/selection/channel state and editor project data |
| PNG / JPEG / WebP | Quick Export and Export As; JPEG is flattened and has no alpha |
| TIFF | Export As supports configured 8-/16-bit raster paths, lossless compression and selected metadata |
| BMP / TGA / QOI / PPM / ICO | Raster exports with format-specific alpha/palette/size constraints |
| OpenRaster (.ora) | Layer-oriented interchange; effects not represented in ORA may be rasterized |
| Photoshop PSD | Supported layered export; verify complex layer effects/Smart Object compatibility in Photoshop |
| Export Layers to Files | Outputs per-layer rendered files; unsupported or intrinsically pixel-less adjustment layers may be skipped |
| Layer Comps export | Automates exports of selected saved layer-state variants |
| File Info / metadata | Supported XMP/IPTC/EXIF descriptive fields and optional metadata stripping |

When interoperability matters, test with a small representative project, reopen the exported file, and compare layers/effects/precision to the original.

### Incoming format/codec work, not yet on `main`

- [PR #79](https://github.com/Chaython/ChaysPhotoStudio/pull/79) — broader RAW development, OpenEXR/HDR, newer image codecs, FITS/DICOM and multi-page imports.
- [PR #84](https://github.com/Chaython/ChaysPhotoStudio/pull/84) — RAW Smart Object workflow, lens corrections, extended EXR/DICOM decoding.
- Additional cross-camera RAW compatibility and a vetted BPG decoder remain unverified; do not describe them as universally supported.

## Plugins and scripting

**Native scripting and Actions:** editor Actions automate recorded steps; Batch/Image Processor can apply an Action to multiple files and export results. Scripting Console exposes supported API commands, not a universal Photoshop API.

**Photoshop UXP:** optional manifest/JS compatibility bridge supports a subset of commands and `batchPlay` descriptors. Arbitrary UXP plugins, native C/C++ binaries, or Adobe-only APIs may not work.

**GIMP (merged PR #83 and follow-ups):** Studio ships extensive in-browser GIMP compatibility in addition to the optional Electron GIMP 3 bridge. The built-in set includes 71 GEGL operations (blur, enhance, noise, edge detect, morphology, artistic, distort, color effects, transform, composite) with a visual pipeline builder; a Script-Fu TinyScheme interpreter with four built-in scripts and a Scheme console; 24 PDB procedures across context, selection, layer, image, filter, color adjustment and transform categories; GIMP asset importers/exporters (`.gbr`, `.vbr`, `.gih`, `.abr` brushes; `.ggr` gradients; `.gpl`/`.aco`/`.ase`/JSON palettes; `.pat`/`.pat` patterns); an XCF parser (GIMP 2.8–3.0, RGB/grayscale/indexed, 8/16/32-bit, layer hierarchy, masks, guides, parasites); color management across 9 spaces — sRGB, Adobe RGB, ProPhoto RGB, Rec.2020/709, DCI-P3, Gray, CMYK and Lab — with soft proofing and gamut warning; GIMP-style tools (Alignment, Rotate, Scale, Shear, Perspective, Unified/Handle/Cage/Warp Transform, Flip, Scissors/Foreground Select, Airbrush, Ink, MyPaint Brush); text-on-path and text warp; analysis tools (histogram, sample points, colorcube, border average, page curl, threshold, exposure, sharpness); guides/grid with smart snapping; paths/vectors with SVG import/export; filter pipelines, animation with onion skinning, and filter-pipeline/animation/Script-Fu/color-management/metadata/XCF tabs in the Plugin Manager. In **Electron only**, a separately installed **GIMP 3** executable can additionally discover and invoke supported noninteractive PDB procedures and explicitly chosen Python/Script-Fu source in a new GIMP process; GIMP filters run there return a temporary PNG imported as a new layer, **not** high-depth RAW/PSD round-tripping. This executes code under the user's OS permissions: run only trusted scripts. Embedded interpreters provide a limited Scheme subset, or opt-in Pyodide Python WASM loaded **only when used** from a remote CDN; they do not implement GIMP GI/PDB or image editing.

**Trust model:** never import third-party plugins you don't trust. Plugins can request capabilities; compatibility scripts are not a guarantee of complete sandbox isolation. Keep copies of project files before testing experimental plugins.

## Offline use and privacy

| Channel / feature | Offline expectation |
|---|---|
| Browser-hosted live editor | Requires access at initial load; the PWA may use cached shell assets after installation |
| Default Electron build | Locally bundled application and server; doesn't require GitHub Pages |
| Default Tauri build | Static editor assets embedded with release CSP; native window state is restored. The OS WebView runtime must be present/provisioned; the separate Windows offline installer bundles WebView2 provisioning |
| Browser extension | Editor bundled locally; opening a *remote* image URL still requires that image to be reachable and CORS-permitted |
| Painting/layers/local filters/project files | Designed to process locally without uploading source documents |
| Pollinations/custom remote generation and remote image URLs | **Internet required**; content submitted to an external provider can leave the device |
| Local ComfyUI, G'MIC, GEGL or GIMP 3 | GEGL operations run in-browser (70+ ops); G'MIC and a separately installed GIMP 3 executable are Electron-only. Pyodide embedding downloads a runtime on first explicit use |
| External links/updates | Internet required |

On current `main`, recovery snapshots live in IndexedDB. **Recent & Recovery** now supports per-snapshot `.zproj.json` downloads and a user-selected folder backup where supported. This is a **manual** backup and not a scheduled external copy; clearing the profile can still erase unexported snapshots. Merged [PR #86](https://github.com/Chaython/ChaysPhotoStudio/pull/86) also adds embedded-release CSP, native window-state persistence, a user-initiated release check and optional Authenticode support (which needs signing credentials). A separate Windows offline WebView2 NSIS installer has been configured on `main` in [PR #85](https://github.com/Chaython/ChaysPhotoStudio/pull/85) and will appear when a successful release publishes it.

## Known compatibility limits

- **Runtime differences:** WebGL2, WebGPU, Float16 rendering, canvas decoder support and the File System Access API vary by Chromium, Firefox, operating system and embedded WebView.
- **RAW:** LibRaw sensor development and redevelopable Smart Objects are available for supported files, but broad proprietary compression, Lensfun matching, color fidelity and 16/32-bit editing remain unverified. Unsupported sensor files may fall back to embedded JPEG previews.
- **PSD/PSB:** proprietary effects, blend modes, Smart Objects, channels and high-depth combinations can behave differently than in Adobe Photoshop.
  - **Photoshop Smart Object previews:** Imported 8-bit RGB Photoshop Smart Object layers without unsupported combined masks are now represented as Studio Smart Layers, using the original cached raster preview as the non-destructive source. Studio transforms and Smart Filters can edit that preview while leaving the original source pixels intact in native-project saves. If the source/placement/mask remains untouched, PSD/PSB export retains Photoshop's original SoLd/PlLd/SoLE descriptor and global linked-object metadata. After incompatible changes, export warns and rasterizes the preview, removing stale native descriptors. **This is not yet embedded PSD/PSB/AI content editing or reliable relinking:** the original linked document remains opaque metadata and must be edited externally in Photoshop. High-bit-depth or combined-mask Photoshop Smart Objects conservatively remain raster previews to protect fidelity.
  - **Photoshop guides:** Resource 1032 (Grid and Guides) now imports horizontal/vertical rulers into Studio's native movable guides and exports moved/added/deleted guides in PSD and PSB at Adobe's 1/32-pixel precision. Unchanged resources are byte-preserved, including custom grid cycles; edited guides preserve original grid spacing. Invalid or duplicate resource records, negative guide positions, and unrecognized trailing guide metadata cannot be overwritten silently. Unsupported Photoshop grid preferences remain opaque rather than being represented as editable Studio grid settings.
  - **Photoshop saved Bézier paths:** Named 8BIM path resources 2000–2997 with a single ordinary open or closed subpath now import as editable Studio Paths (anchor positions, incoming/outgoing handles and linked/unlinked controls). PSD/PSB export supports changed, new or deleted simple paths, while unchanged resources preserve original bytes. Compound/multiple-subpath records, unknown selectors, work paths, Unicode path naming and clipping-path registration are **not yet editable**; these source resources remain opaque and must not be overwritten by native path edits. Native paths export using Photoshop's signed 8.24 normalized coordinates and printable ASCII names for newly edited records.
  - **PSB untagged global descriptors:** Some path-heavy Photoshop PSBs store a version-16 descriptor as an untagged length-prefixed payload after global layer metadata. Studio now recognizes and preserves the exact payload on PSB exports and in native projects; converting to PSD warns that the PSB-only payload will be omitted. This is opaque passthrough, not editable descriptor support, and does not prove Adobe Photoshop can faithfully interpret changes to the referenced objects.
  - **Real binary interoperability regression corpus:** CI fetches twenty-three fixed PSD/PSB files from the independent [psd-tools test corpus](https://github.com/psd-tools/psd-tools/tree/main/tests/psd_files), with pinned commit, file sizes and verified Git blob hashes. Tests cover 8-bit raster, type previews, layer masks, PSB groups and 16-bit PSB decoding (plus production-Chromium import tests for raster/type PSDs). Studio now tolerates omitted global-mask footers and zero padding before subsequent global tagged blocks while retaining strict malformed-data bounds checks. These tests prove basic import and smoke rendering, **not** full native text, Smart Object, group, effect or color-profile fidelity, nor that Studio-exported files have been opened and checked in Adobe Photoshop itself. Run `bun run psd:real-validate` to reproduce (requires internet access).
  - Export never reuses Photoshop cached-thumbnail resources `1033`/`1036` after the merged pixels may have changed; obsolete previews are omitted while unrelated metadata resources are retained.
  - Adobe's signed PSD/PSB layer count distinguishes merged transparency (negative count) from independent merged alpha/spot channels (positive count). The importer now keeps Photoshop previews opaque for positive-count RGB layers and preserves those spot samples separately; Studio exports its RGBA data with a negative count even when pixels are fully opaque.
  - **Photoshop combined raster/vector mask channels (-3):** Studio now preserves their original binary mask metadata and compressed -3 payload, alongside any original -2 raster user mask, through native project JSON, history and an unchanged PSD/PSB export. Preservation requires the original PSD/PSB container type, channel depth, document/layer geometry and unchanged editable mask. Changing those properties or converting PSD↔PSB requires explicit confirmation before losing the opaque mask data and associated vector-mask metadata. These masks are still not natively editable or fully rendered in Studio.
  - Extra RGB merged spot/alpha channels beyond RGBA are retained as raw channel planes for PSD/PSB conversion, flattened PSD import and native-project saves. They are not shown or edited as channels; dimension/bit-depth or color-mode changes require explicit confirmation before dropping incompatible planes. Extra channel passthrough is not yet implemented for CMYK/Lab documents.
  - Document-level global layer-mask payloads and additional Photoshop layer-info records (including linked-object `lnk2` and patterns) are retained across import, native-project saves, and PSD↔PSB export. Original high-depth layer record blocks are regenerated, not duplicated as opaque globals. Linked Smart Objects are not yet reconstructed as editable native objects.
  - PSD/PSB additional-layer metadata supports standard 32-bit tagged records (including short trailing 12- and 14-byte blocks) and the PSB-specific 64-bit-length keys. Export converts applicable tagged length fields when changing between PSD and PSB without modifying the opaque payload (including linked-object records). Malformed or truncated records are rejected instead of being silently clipped or dropped. Section, layer-record, channel-table, mask, Pascal-name and per-channel bounds are validated before reading, preventing corrupted PSD/PSB files from spilling into adjacent sections. Oversized or inverted layer/mask rectangles are rejected before allocating pixel buffers. Indexed PSDs are required to contain a complete 768-byte Photoshop palette and use 8-bit indices; truncated or invalid palettes now fail instead of displaying incorrect black pixels.
  - Legacy Photoshop `lrFX` style records are preserved byte-for-byte when the imported style is unchanged. Editing an imported style regenerates supported shadow/glow/bevel/overlay fields, so unimplemented Photoshop-specific effect parameters may not survive that edit. Modern `lfx2`/`lmfx` descriptors are still opaque and not natively editable.
- **PDF/design documents:** best-effort parsers do not guarantee exact fonts, vector geometry or multi-page layouts.
- **AI:** local heuristics and optional ComfyUI/remote providers have different accuracy, costs, network requirements and file-transfer implications.
- **HDR:** not all filters preserve scene-linear Float32 values; the editor must refuse unsafe edits rather than silently rasterize high-depth content.
- **GIMP/UXP:** an imported asset or script manifest is not equivalent to a complete host runtime.
- **WebView Windows offline installation:** static packaging checks cannot prove installation on a clean, disconnected VM; this requires separate acceptance testing.

For detailed operation-level caveats, see [TOOL_PARITY.md](../TOOL_PARITY.md); for current bug reports use [GitHub Issues](https://github.com/Chaython/ChaysPhotoStudio/issues).

## Debugging and validation

```bash
bun run tools:validate       # definitions, registry, shortcuts and tool lifecycle
bun run help:generate        # rebuild the generated help markdown after editing topics
bun run help:validate        # in-app Help / markdown synchrony
bun run dist:validate        # distribution metadata, icons and version consistency
bun run autosave:validate    # autosave scheduling
bunx tsc --noEmit            # TypeScript
bun run lint                 # ESLint
```

The `scripts/` directory also contains dedicated HDR, history, fill, selection, worker, preview, layer and transform regression checks. See [CI](../.github/workflows/ci.yml) for the complete verified list.
