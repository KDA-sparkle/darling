/**
 * Reconstructs reading order from OCR word boxes for a multi-column quest grid.
 *
 * Discord's Quest Home lays cards out in a grid. OCR reads left-to-right across
 * the whole page, so the cards on one visual row get interleaved on each output
 * line. We fix this by detecting columns from a reliable anchor — the word
 * "Promotion" (FR) / "Sponsored"/"Promotion" (EN), which appears once per card at
 * its left edge — then emitting each column top-to-bottom. Within a column the
 * cards are stacked vertically and read in the correct order.
 *
 * Pure and deterministic so it can be unit-tested without an OCR engine.
 */

export interface OcrWord {
  text: string
  x0: number
  x1: number
  y0: number
  y1: number
}

const ANCHOR = /^(promotion|sponsored|promu)$/i

export function reconstructColumns(words: OcrWord[]): string {
  const clean = words.filter((w) => w.text.trim().length > 0)
  if (clean.length === 0) return ''

  // Column left edges from anchor words, clustered so near-duplicates merge.
  const anchorX = clean
    .filter((w) => ANCHOR.test(w.text.trim()))
    .map((w) => w.x0)
    .sort((a, b) => a - b)

  const pageWidth = Math.max(...clean.map((w) => w.x1))
  const minGap = Math.max(80, pageWidth * 0.08)
  const colLefts: number[] = []
  for (const x of anchorX) {
    const last = colLefts[colLefts.length - 1]
    if (last === undefined || x - last > minGap) colLefts.push(x)
  }

  // No anchor found (e.g. a single card screenshot): treat as one column.
  if (colLefts.length <= 1) return emitColumn(clean)

  // Column ranges: [left-margin, midpoint to next column).
  const ranges = colLefts.map((left, i): [number, number] => [
    left - minGap / 2,
    i < colLefts.length - 1 ? (left + colLefts[i + 1]!) / 2 : Infinity
  ])
  const columnOf = (w: OcrWord): number => {
    const cx = (w.x0 + w.x1) / 2
    for (let i = 0; i < ranges.length; i++) if (cx >= ranges[i]![0] && cx < ranges[i]![1]) return i
    return cx < ranges[0]![0] ? 0 : ranges.length - 1
  }

  const columns: OcrWord[][] = ranges.map(() => [])
  for (const w of clean) columns[columnOf(w)]!.push(w)
  return columns.map(emitColumn).filter(Boolean).join('\n\n')
}

/** Order one column's words top-to-bottom, grouping into lines by vertical proximity. */
function emitColumn(words: OcrWord[]): string {
  const sorted = [...words].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  const lines: string[] = []
  let line: OcrWord[] = []
  let lineCy = Number.NEGATIVE_INFINITY
  const flush = () => {
    if (line.length) lines.push([...line].sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' '))
    line = []
  }
  for (const w of sorted) {
    const cy = (w.y0 + w.y1) / 2
    const h = Math.max(1, w.y1 - w.y0)
    if (Math.abs(cy - lineCy) > h * 0.6) {
      flush()
      lineCy = cy
    }
    line.push(w)
  }
  flush()
  return lines.join('\n')
}
