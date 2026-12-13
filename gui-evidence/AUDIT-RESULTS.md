# Real-GUI vision audit results — 2026-12-12

Method: 19/19 harness assertions passed (`node scripts/gui-verify.mjs`, headless Edge 159 via CDP,
1600x1000). Three NIM Super VL (nemotron-3.5-super-vl-120b-a12b) vision subagents then audited
all 16 screenshots against VISION_CHECKLIST.md, reporting only what is visible.

## Verdict: PASS — no defects; all blank-space/marker findings are documented intentional designs.

## Confirmed on the real GUI (per screenshot)

- **Tool anchoring, all six workspaces**: classic left rail (48px), photoshop/illustrator dense
  skin rails (43px), GIMP toolbox grid (90px) + tool-options column (300px column), Fireworks
  sectioned rail (84px), Paint top ribbon. No preset shows clipped or unreachable tools.
  (Rail widths re-measured in the DOM after the audit: 48/43/43/90-in-300/84/none — matching
  the intended per-preset skins; the auditors" ~44-vs-~28 width claim was a misread.)
- **Pinning**: floating window shows the pin button; pinned state shows the primary-colored
  ring + filled pin + no resize handles; a real CDP pointer drag left the window at (500,220);
  unpinning restored dragging (moved to 620,270).
- **Locking**: floatPanel rejected while locked; lock badge visible beside the workspace
  selector in the menu bar.
- **Context menus**: canvas right-click with the BRUSH tool opens the layer menu (25 visible
  items) — the all-tool menu works; native menus are suppressed editor-wide.
- **Markers**: no heavy persistent chrome anywhere. Transform handles (~8px), tool icons,
  cluster captions, pin/lock badges are all appropriately subtle. Native-module grips were
  reduced (24px -> 16px) and are hidden by design in the four inspector presets.
- **Blank space**: no unjustified waste. All empty regions are intentional: canvas pasteboard,
  GIMP tool-options column (documented: keeps the toolbox from floating in empty space),
  empty-state panel surfaces without a document, per-preset panel rosters (documented in Help
  -> Workspace and panels).

## Auditor recommendations (all assessed, none require code changes)

1. Normalize classic rail width — REJECTED: 48px vs 43px is the documented "flat, dense
   application chrome" Photoshop skin (globals.css), applied only to inspector presets.
2. Collapse the empty right panel without a document — REJECTED: intentional empty-state UI
   ("Open an image or create a document to start editing"), consistent with the reference apps.
3. Confirm left-edge icons are not clipped — CONFIRMED by the auditors: fully visible in all
   presets.

## Evidence

- 16 PNG screenshots + report.json (19/19 assertions) in this folder, committed at fa80f6f.
- Harness: scripts/gui-verify.mjs; one-command runner: npm run gui:verify.