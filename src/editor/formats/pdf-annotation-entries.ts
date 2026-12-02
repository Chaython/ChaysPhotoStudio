/**
 * The details of an annotation that the export keeps from the source.
 *
 * The editor models the mark of an annotation, not every entry of it. The
 * entries below carry the details a reader shows in its comment panel: the
 * subject, the state of a markup, the reply information and the rich content.
 * They are copied into the export, so an imported comment keeps its details.
 *
 * The entries the export writes itself are not in the list: the rectangle, the
 * appearance, the color, the flags and the text of the annotation come from
 * the editor.
 */
export const PDF_ANNOTATION_SOURCE_ENTRIES = new Set([
  'Subj',     // subject of the comment
  'NM',       // unique name of the annotation
  'State',    // state of a markup, for example Accepted or Rejected
  'StateModel',
  'RD',       // date of the reply
  'RT',       // kind of the reply
  'RC',       // rich content of the comment
  'LE',       // line ending styles
  'PL',       // line ending paths
  'BE',       // border effect
])

/**
 * The entries that describe the border of an annotation.
 *
 * A reader draws the border of an annotation around its appearance, so it
 * belongs to the mark and not to the comment. The border is copied while the
 * mark of the source is unchanged; a mark the user changed is drawn by the
 * export, and the border of the source would not fit it anymore.
 */
export const PDF_ANNOTATION_SOURCE_BORDER_ENTRIES = new Set([
  'BS',       // style of the border: width, style and dash array
  'Border',   // radius and width of the border
])

/** The annotation is printed. */
const PDF_ANNOTATION_PRINT = 4
/** The annotation cannot be zoomed. */
const PDF_ANNOTATION_NO_ZOOM = 8
/** The annotation does not rotate with the page. */
const PDF_ANNOTATION_NO_ROTATE = 16
/** The annotation cannot be changed. */
const PDF_ANNOTATION_READ_ONLY = 64
/** The annotation cannot be moved or deleted. */
const PDF_ANNOTATION_LOCKED = 128
/** The contents of the annotation cannot be changed. */
const PDF_ANNOTATION_LOCKED_CONTENTS = 512

/**
 * The flags of an annotation that change how it behaves, not how it looks.
 *
 * The flags that decide whether an annotation is shown are left out, so an
 * annotation the editor shows is shown in the export as well.
 */
const PDF_ANNOTATION_BEHAVIOUR_FLAGS =
  PDF_ANNOTATION_NO_ZOOM | PDF_ANNOTATION_NO_ROTATE | PDF_ANNOTATION_READ_ONLY |
  PDF_ANNOTATION_LOCKED | PDF_ANNOTATION_LOCKED_CONTENTS

/**
 * The flags of an annotation of the export.
 *
 * The flags of the source are kept when they change how the annotation
 * behaves, for example when it is locked or read only. The print flag is
 * always set, so an annotation stays on the paper.
 */
export function pdfAnnotationFlags(source: number | undefined): number {
  const flags = Number.isFinite(source) ? Math.trunc(source as number) : 0
  return PDF_ANNOTATION_PRINT | (flags & PDF_ANNOTATION_BEHAVIOUR_FLAGS)
}
