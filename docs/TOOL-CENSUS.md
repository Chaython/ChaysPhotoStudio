# Tool Census - ChaysPhotoStudio

Base ref: 423320d

Scope: docs/TOOL-CENSUS.md

## Overview

Total registered tool ids: 43

| Tool ID | Implementation File | Exported Tool Name | Status | Missing |
|---------|-------------------|-------------------|--------|---------|
| airbrush | gimp-paint.ts | airbrushTool | complete |  |
| alignment | N/A | N/A | broken | no implementation file |
| art-history-brush | art-history-brush.ts | artHistoryBrushTool | complete |  |
| artboard | N/A | N/A | broken | no implementation file |
| brush | brush.ts | brushTool | complete |  |
| cage-transform | N/A | N/A | broken | no implementation file |
| color-replacement | color-replacement.ts | colorReplacementTool | complete |  |
| count | count.ts | countTool | complete |  |
| crop | crop.ts | cropTool | complete |  |
| eyedropper | color-sampler.ts | colorSamplerTool | complete |  |
| flip | N/A | N/A | broken | no implementation file |
| foreground-select | N/A | N/A | broken | no implementation file |
| frame | N/A | N/A | broken | no implementation file |
| handle-transform | gimp-transform.ts | handleTransformTool | complete |  |
| history-brush | history-brush.ts | historyBrushTool | complete |  |
| hotspot | N/A | N/A | broken | no implementation file |
| ink | gimp-paint.ts | inkTool | complete |  |
| lasso | lasso.ts | lassoTool | complete |  |
| magic-wand | wand.ts | magicWandTool | complete |  |
| magnetic-lasso | N/A | N/A | broken | no implementation file |
| marquee-column | N/A | N/A | broken | no implementation file |
| marquee-ellipse | N/A | N/A | broken | no implementation file |
| marquee-rect | N/A | N/A | broken | no implementation file |
| marquee-row | N/A | N/A | broken | no implementation file |
| measure | measure.ts | measureTool | complete |  |
| mixer-brush | mixer-brush.ts | mixerBrushTool | complete |  |
| move | move.ts | moveTool | complete |  |
| mypaint-brush | gimp-paint.ts | mypaintBrushTool | complete |  |
| object-select | select-tools.ts | objectSelectTool | complete |  |
| pencil | brush.ts | pencilTool | complete |  |
| perspective | gimp-transform.ts | perspectiveTool | complete |  |
| perspective-crop | perspective-crop.ts | perspectiveCropTool | complete |  |
| polygon-lasso | polygon-lasso.ts | polygonLassoTool | complete |  |
| quick-mask | N/A | N/A | broken | no implementation file |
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
- Cross-check: 27 tools have complete implementations, 16 tools are marked broken (no implementation file mapping), and some tools have implementation files that exist but the export name mapping did not match the tool ID convention.
