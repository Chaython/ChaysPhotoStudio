# Foreground Select real-image benchmark

This benchmark evaluates the seed-constrained graph-cut implementation against hand-authored or dataset-provided alpha mattes. It deliberately does not download, vendor, or redistribute any photo dataset.

## Dataset layout

Pass a directory containing one subdirectory per image. Each sample directory contains:

| File | Meaning |
|---|---|
| `image.png` | Original RGB/RGBA photo |
| `alpha.png` | Ground-truth grayscale alpha matte (white = foreground, black = background) |
| `foreground.png` | User-like foreground scribble mask (white = seed, black = unmarked) |
| `background.png` | User-like background scribble mask |
| `region.png` | Optional grayscale lasso/allowed-region mask; omitted means the full image |

All files in a sample must have identical dimensions. Use PNG to avoid lossy corruption of masks. Both seed masks must contain at least one white pixel. Scribbles should be sparse and should not simply copy the ground-truth alpha boundary; otherwise the benchmark leaks the answer into the solver.

## Run

```sh
bun run foreground-benchmark -- ./path/to/foreground-corpus
```

The script prints per-image and mean metrics:

- **SAD per pixel** and **MSE** compare soft alpha values against the reference matte.
- **Gradient error** compares horizontal and vertical alpha transitions, emphasizing edge quality.
- **IoU**, **precision**, and **recall** use a 50% alpha threshold to measure binary subject extraction.
- **Elapsed time** reports the solver time for each image.

This is a measurement harness, not a claim of real-photo quality. Results are only meaningful when the corpus contains varied subjects, backgrounds, hair/fur, motion blur, translucent materials, and realistic user scribble placement. Keep dataset licensing and attribution with the dataset owner; do not commit images unless their licence explicitly permits redistribution.
