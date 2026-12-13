// Minimal protobuf wire-format codec for the favorite-GIFs part of Discord's
// FrecencyUserSettings blob (settings-proto type 2). No schema library: fields
// are kept as raw bytes, so everything this code does not understand (stickers,
// emojis, versions, unknown future fields...) is written back byte for byte.
//
//   FrecencyUserSettings { ... FavoriteGIFs favorite_gifs = 2; ... }
//   FavoriteGIFs         { map<string, FavoriteGIF> gifs = 1; bool hide_tooltip = 2; }
//   map entry            { string key = 1; FavoriteGIF value = 2; }
//   FavoriteGIF          { format = 1; src = 2; width = 3; height = 4; uint32 order = 5; }

const WT_VARINT = 0
const WT_I64 = 1
const WT_LEN = 2
const WT_I32 = 5

const FRECENCY_FAVORITE_GIFS = 2
const FAVGIFS_GIFS = 1
const ENTRY_KEY = 1
const ENTRY_VALUE = 2
const GIF_ORDER = 5

interface Field {
  num: number
  wt: number
  /** Whole field, tag included: written back untouched when not edited. */
  raw: Buffer
  /** Payload of a length-delimited field. */
  payload?: Buffer
  /** Value of a varint field (safe for the small numbers we read). */
  value?: number
}

function readVarint(buf: Buffer, pos: number): { value: number; pos: number } {
  let value = 0
  let mul = 1
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) throw new Error('protobuf tronqué (varint)')
    const b = buf[pos++]
    value += (b & 0x7f) * mul
    if (!(b & 0x80)) return { value, pos }
    mul *= 128
  }
  throw new Error('protobuf invalide (varint trop long)')
}

function encodeVarint(n: number): Buffer {
  const out: number[] = []
  let v = Math.max(0, Math.floor(n))
  while (v >= 0x80) {
    out.push((v % 128) | 0x80)
    v = Math.floor(v / 128)
  }
  out.push(v)
  return Buffer.from(out)
}

function lenField(num: number, payload: Buffer): Buffer {
  return Buffer.concat([encodeVarint(num * 8 + WT_LEN), encodeVarint(payload.length), payload])
}

function varintField(num: number, value: number): Buffer {
  return Buffer.concat([encodeVarint(num * 8 + WT_VARINT), encodeVarint(value)])
}

function parseFields(buf: Buffer): Field[] {
  const fields: Field[] = []
  let pos = 0
  while (pos < buf.length) {
    const start = pos
    const tag = readVarint(buf, pos)
    pos = tag.pos
    const num = Math.floor(tag.value / 8)
    const wt = tag.value % 8
    const f: Field = { num, wt, raw: Buffer.alloc(0) }
    if (wt === WT_VARINT) {
      const v = readVarint(buf, pos)
      f.value = v.value
      pos = v.pos
    } else if (wt === WT_I64) {
      pos += 8
    } else if (wt === WT_I32) {
      pos += 4
    } else if (wt === WT_LEN) {
      const len = readVarint(buf, pos)
      pos = len.pos
      if (pos + len.value > buf.length) throw new Error('protobuf tronqué (longueur)')
      f.payload = buf.subarray(pos, pos + len.value)
      pos += len.value
    } else {
      throw new Error(`protobuf : type de champ ${wt} non géré`)
    }
    if (pos > buf.length) throw new Error('protobuf tronqué')
    f.raw = buf.subarray(start, pos)
    fields.push(f)
  }
  return fields
}

interface GifEntry {
  key: string
  value: Buffer
  order: number
}

/**
 * FavoriteGIFs payload of a settings blob. Protobuf merges repeated occurrences
 * of an embedded message, so every `favorite_gifs` occurrence is concatenated.
 */
function favoriteGifsPayload(top: Field[]): Buffer {
  return Buffer.concat(top.filter((f) => f.num === FRECENCY_FAVORITE_GIFS && f.wt === WT_LEN).map((f) => f.payload as Buffer))
}

function gifEntries(favPayload: Buffer): GifEntry[] {
  // Map semantics: a later entry with the same key wins.
  const byKey = new Map<string, GifEntry>()
  for (const f of parseFields(favPayload)) {
    if (f.num !== FAVGIFS_GIFS || f.wt !== WT_LEN) continue
    let key = ''
    let value = Buffer.alloc(0)
    for (const e of parseFields(f.payload as Buffer)) {
      if (e.num === ENTRY_KEY && e.wt === WT_LEN) key = (e.payload as Buffer).toString('utf8')
      else if (e.num === ENTRY_VALUE && e.wt === WT_LEN) value = Buffer.from(e.payload as Buffer)
    }
    if (!key) continue
    let order = 0
    for (const g of parseFields(value)) if (g.num === GIF_ORDER && g.wt === WT_VARINT) order = g.value ?? 0
    byKey.set(key, { key, value, order })
  }
  return [...byKey.values()]
}

/** Favorite GIF urls of a base64 settings blob (empty blob = none). */
export function listGifKeys(base64: string): string[] {
  const top = parseFields(Buffer.from(base64 || '', 'base64'))
  return gifEntries(favoriteGifsPayload(top)).map((e) => e.key)
}

export interface MergeResult {
  /** New base64 blob for the target (unchanged if nothing to add). */
  settings: string
  sourceCount: number
  targetCount: number
  added: number
}

/**
 * Merge the source's favorite GIFs into the target's blob. The target keeps all
 * of its GIFs and every other setting untouched; source GIFs it does not have
 * yet are appended after its own (their `order` renumbered past the target's
 * highest, so they land at the end of the picker in the source's order).
 */
export function mergeFavoriteGifs(targetB64: string, sourceB64: string): MergeResult {
  const targetBuf = Buffer.from(targetB64 || '', 'base64')
  const top = parseFields(targetBuf)
  const targetFav = favoriteGifsPayload(top)
  const targetGifs = gifEntries(targetFav)
  const sourceGifs = gifEntries(favoriteGifsPayload(parseFields(Buffer.from(sourceB64 || '', 'base64'))))

  const have = new Set(targetGifs.map((g) => g.key))
  let order = targetGifs.reduce((m, g) => Math.max(m, g.order), 0)
  const toAdd = sourceGifs.filter((g) => !have.has(g.key)).sort((a, b) => a.order - b.order)
  if (!toAdd.length) {
    return { settings: targetB64 || '', sourceCount: sourceGifs.length, targetCount: targetGifs.length, added: 0 }
  }

  const appended = toAdd.map((g) => {
    order += 1
    // Same FavoriteGIF, only `order` replaced (every other field kept raw).
    const kept = parseFields(g.value).filter((f) => f.num !== GIF_ORDER)
    const value = Buffer.concat([...kept.map((f) => f.raw), varintField(GIF_ORDER, order)])
    const entry = Buffer.concat([lenField(ENTRY_KEY, Buffer.from(g.key, 'utf8')), lenField(ENTRY_VALUE, value)])
    return lenField(FAVGIFS_GIFS, entry)
  })
  const newFav = lenField(FRECENCY_FAVORITE_GIFS, Buffer.concat([targetFav, ...appended]))

  // Rebuild: every top-level field kept as-is, favorite_gifs folded into one
  // occurrence at the place of the first one (or appended if there was none).
  const parts: Buffer[] = []
  let placed = false
  for (const f of top) {
    if (f.num === FRECENCY_FAVORITE_GIFS && f.wt === WT_LEN) {
      if (!placed) {
        parts.push(newFav)
        placed = true
      }
      continue
    }
    parts.push(f.raw)
  }
  if (!placed) parts.push(newFav)

  const settings = Buffer.concat(parts).toString('base64')
  // Sanity check: the result must parse and contain every GIF we meant to have.
  const check = new Set(listGifKeys(settings))
  for (const g of [...targetGifs, ...toAdd]) {
    if (!check.has(g.key)) throw new Error('vérification du blob fusionné échouée, rien n’a été envoyé')
  }
  return { settings, sourceCount: sourceGifs.length, targetCount: targetGifs.length, added: toAdd.length }
}
