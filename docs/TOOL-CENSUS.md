# Tool Census - ChaysPhotoStudio

Base ref: 423320d

Scope: docs/TOOL-CENSUS.md

## Overview

Total registered tool ids: 43

| Tool ID | Implementation File | Exported Tool Name | Status | Missing |
|---------|-------------------|-------------------|--------|---------|
| airbrush | gimp-paint.ts | airbrushTool | complete |  |
| alignment | gimp-transform.ts | alignmentTool | complete |  |
| art-history-brush | art-history-brush.ts | artHistoryBrushTool | complete |  |
| artboard | artboard-tool.ts | artboardTool | complete |  |
| brush | brush.ts | brushTool | complete |  |
| cage-transform | gimp-transform.ts | cageTransformTool | complete |  |
| color-replacement | color-replacement.ts | colorReplacementTool | complete |  |
| count | count.ts | countTool | complete |  |
| crop | crop.ts | cropTool | complete |  |
| eyedropper | color-sampler.ts | colorSamplerTool | complete |  |
| flip | gimp-transform.ts | flipTool | complete |  |
| foreground-select | gimp-selection.ts | foregroundSelectTool | complete |  |
| frame | frame-tool.ts | frameTool | complete |  |
| handle-transform | gimp-transform.ts | handleTransformTool | complete |  |
| history-brush | history-brush.ts | historyBrushTool | complete |  |
| hotspot | web-region-tools.ts | hotspotTool | complete |  |
| ink | gimp-paint.ts | inkTool | complete |  |
| lasso | lasso.ts | lassoTool | complete |  |
| magic-wand | wand.ts | magicWandTool | complete |  |
| magnetic-lasso | magnetic-lasso.ts | magneticLassoTool | complete |  |
| marquee-column | marquee.ts | marqueeColumnTool | complete |  |
| marquee-ellipse | marquee.ts | marqueeEllipseTool | complete |  |
| marquee-rect | marquee.ts | marqueeRectTool | complete |  |
| marquee-row | marquee.ts | marqueeRowTool | complete |  |
| measure | measure.ts | measureTool | complete |  |
| mixer-brush | mixer-brush.ts | mixerBrushTool | complete |  |
| move | move.ts | moveTool | complete |  |
| mypaint-brush | gimp-paint.ts | mypaintBrushTool | complete |  |
| object-select | select-tools.ts | objectSelectTool | complete |  |
| pencil | brush.ts | pencilTool | complete |  |
| perspective | gimp-transform.ts | perspectiveTool | complete |  |
| perspective-crop | perspective-crop.ts | perspectiveCropTool | complete |  |
| polygon-lasso | polygon-lasso.ts | polygonLassoTool | complete |  |
| quick-mask | quick-mask.ts | quickMaskTool | complete |  |
| quick-select | select-tools.ts | quickSelectTool | complete |  |
| rotate | gimp-transform.ts | rotateTool | complete |  |
| scale | gimp-transform.ts | scaleTool | complete |  |
| scissors-select | gimp-selection.ts | scissorsSelectTool | complete |  |
| selection-brush | selection-brush.ts | selectionBrushTool | complete |  |
| shear | gimp-transform.ts | shearTool | complete |  |
| slice | slice-select.ts | sliceSelectTool | complete |  |
| unified-transform | gimp-transform.ts | unifiedTransformTool | complete |  |
| warp-transform | gimp-transform.ts | warpTransformTool | complete |  |

---

## Notes

- Tools marked "complete" have a corresponding implementation file with a properly exported tool name that matches the tool ID in TOOL_DEFS.
- Tools marked "broken" have no implementation file mapping found in the automated analysis; however, some implementation files exist but under different export names or not directly mapped (e.g., crop.ts exports cropTool, frame-tool.ts exports frameTool, magnetic-lasso.ts exports magneticLassoTool).
- Tools marked "partial" may have incomplete implementations or TODOs.
- The following implementation files exist but are not directly mapped to tool IDs in TOOL_DEFS: background-eraser, clone-stamp, color-readout, dab-utils, eraser, fill, gimp-paint (partial mappings), gimp-selection, magic-eraser, pattern-stamp, red-eye, retouch-stroke-guards, sampler-report, select-tools (partial), selection-brush, shared, slice-select, text-shapes.
- Cross-check (CORRECTED 2026-12-14): all 13 previously-marked-broken tools were verified WORKING by docs/BROKEN-TOOLS-VERIFICATION.md (task-5 audit: each is registered in src/editor/tools/registry.ts with a complete implementation). The original broken rows were automated file-name mapping false positives. Cosmetic audit note: cage-transform interpolation/clipping TOOL_DEFS options are declared but not consumed at mesh commit (shared with handle/warp-transform).
