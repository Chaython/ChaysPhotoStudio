# Vision-model audit checklist (real GUI)

Feed each `home-*.png` / `doc-*.png` from `node scripts/gui-verify.mjs` to the
vision model (NIM Super VL) with this checklist. Report per-preset findings and
cross-workspace inconsistencies.

## Per workspace (classic, photoshop, illustrator, gimp, fireworks, paint)

1. **Tool anchoring** — where is the toolbox anchored (left rail / 300px GIMP
   column / 84px Fireworks rail / Paint ribbon)? Is it fully visible, unclipped,
   and reachable (no tools cut off)? Compare against the workspace preset docs
   (Help → Workspace and panels).
2. **Blank space** — list every visibly empty region (rail gutters, dead strips,
   oversized minimums, unused dock space) with an approximate pixel size and a
   one-line cause. Distinguish intentional pasteboard/panel surface from waste.
3. **Markers** — grip strips, pin buttons, cluster captions, resize handles:
   flag anything that reads as visually heavy (>~20px persistent chrome or high-
   contrast blocks) versus appropriately subtle.
4. **Consistency** — same control (toolbox, groups menu, document tabs) must look
   and sit identically across presets except for the documented per-preset
   differences (GIMP grid, Fireworks palette, Paint ribbon).

## State screenshots

- `floated-layers.png` — floating window with title-bar pin button visible.
- `pinned-layers.png` — pinned state: primary-colored border ring, filled pin icon,
  no resize handles; window must NOT have moved after the scripted drag.
- `locked-workspace.png` — both locks on; no floating windows may have been added.
- `canvas-context-menu-brush-tool.png` — layer menu open while the Brush tool is
  active (proves the all-tool context menu).

## Pass criteria

- report.json: all assertions PASS (workspace applied, doc open, pin drag blocked,
  unpin restores, lock rejects floatPanel, menu opens with >3 items).
- No preset shows clipped/unreachable tools.
- Blank-space findings either fixed or explicitly justified as intentional.