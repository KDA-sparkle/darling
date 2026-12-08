import type { QuestCategory, RewardType } from './schemas'
import { zonedWallTimeToUtc } from './time'

/**
 * Heuristic parser for Discord Quest cards pasted as text or produced by OCR.
 *
 * It is deliberately forgiving: OCR drops accents, mangles punctuation and
 * splits lines oddly, so matching is accent-insensitive and anchor-based.
 * Every parsed quest is user-provided data → provenance "manual". The parser
 * never invents a deadline: it only uses a date the card actually shows, and it
 * flags that the exact time was assumed (Discord cards show a day, not a time).
 */

export interface ParsedQuest {
  title: string
  game: string
  partner: string
  category: QuestCategory
  requirements: string
  rewardName: string
  rewardType: RewardType
  estimatedMinutes: number | null
  /** ISO instant for the assumed end-of-day, or null when no date was found. */
  expiresAt: string | null
  /** True when a date was found but the time was defaulted to end of day. */
  timeAssumed: boolean
  /** i18n keys describing anything the user should double-check. */
  warnings: string[]
  /** The source text this quest was parsed from (for the review UI). */
  raw: string
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/** Card boundary anchors in both languages. OCR-tolerant (accents already stripped by norm). */
const CARD_ANCHOR = /promotion\s+(?:par|by)|sponsored\s+by/i

function splitCards(text: string): string[] {
  const lines = text.split(/\r?\n/)
  const cards: string[] = []
  let current: string[] = []
  let started = false
  for (const line of lines) {
    if (CARD_ANCHOR.test(norm(line))) {
      if (started && current.length) cards.push(current.join('\n'))
      current = [line]
      started = true
    } else if (started) {
      current.push(line)
    }
  }
  if (started && current.length) cards.push(current.join('\n'))
  return cards
}

function cleanupField(s: string): string {
  return s
    .replace(/d[ée]verrouille\s+[\d.,]+x/gi, '') // "Déverrouille 1,2x" multiplier badge
    .replace(/unlocks?\s+[\d.,]+x/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[|•·]+/g, ' ')
    .trim()
}

function matchLine(card: string, re: RegExp): string | null {
  for (const line of card.split(/\r?\n/)) {
    const m = re.exec(line)
    if (m) return cleanupField(m[1] ?? '')
  }
  return null
}

function detectCategory(text: string): QuestCategory {
  const n = norm(text)
  if (/\bregarde|\bwatch|video|vide?o|trailer|bande[- ]annonce/.test(n)) return 'watch'
  if (/\bdiffuse|\bstream/.test(n)) return 'stream'
  if (/\bjoue a|\bjouer|\bplay\b/.test(n)) return 'play'
  return 'other'
}

function detectRewardType(name: string): RewardType {
  const n = norm(name)
  if (/\borbs?\b/.test(n)) return 'orbs'
  if (/d[ée]coration|decoration/.test(n)) return 'decoration'
  if (/effet|effect/.test(n)) return 'avatar-effect'
  if (/\bcode\b/.test(n)) return 'game-code'
  if (/token|2xp|\bxp\b|carte de visite|calling card|skin|expansion|item|objet|pack|bundle/.test(n)) return 'game-item'
  return 'other'
}

/** Resolve DD/MM (or MM/DD for EN) to an end-of-day instant, choosing the next future occurrence. */
function resolveDeadline(day: number, month: number, now: Date, timeZone: string): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const build = (year: number) => {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T23:59`
    try {
      return zonedWallTimeToUtc(iso, timeZone)
    } catch {
      return null
    }
  }
  const year = now.getFullYear()
  let d = build(year)
  // If the date already passed (more than a day ago), assume next year.
  if (d && d.getTime() < now.getTime() - 24 * 3600_000) d = build(year + 1)
  return d ? d.toISOString() : null
}

function parseDeadline(card: string, now: Date, timeZone: string): { expiresAt: string | null; found: boolean } {
  // FR: "Finit le 07/11"  EN: "Ends 11/07" or "Ends on 07/11"
  const dm = /(?:finit(?:\s+le)?|se termine(?:\s+le)?)\s+(\d{1,2})[/.](\d{1,2})/i.exec(norm(card))
  if (dm) return { expiresAt: resolveDeadline(Number(dm[1]), Number(dm[2]), now, timeZone), found: true }
  const en = /ends?(?:\s+on)?\s+(\d{1,2})[/.](\d{1,2})/i.exec(norm(card))
  if (en) return { expiresAt: resolveDeadline(Number(en[2]), Number(en[1]), now, timeZone), found: true }
  return { expiresAt: null, found: false }
}

function parseCard(card: string, now: Date, timeZone: string): ParsedQuest | null {
  const warnings: string[] = []

  const title = matchLine(card, /qu[eê]te\s*[:：]?\s*(.+)/i) || matchLine(card, /quest\s*[:：]\s*(.+)/i) || ''
  const partner = matchLine(card, /promotion\s+(?:par|by)\s+(.+)/i) || matchLine(card, /sponsored\s+by\s+(.+)/i) || ''

  // Requirement line: "Joue à <game> pendant N minutes pour gagner <reward>." / "Regarde la vidéo pour gagner <reward>"
  let requirements = ''
  for (const line of card.split(/\r?\n/)) {
    const n = norm(line)
    if (/joue a|regarde|diffuse|play |watch |stream /.test(n) && !/accepter|jouer$|regarder \d/.test(n)) {
      requirements = cleanupField(line)
      break
    }
  }

  // Reward: prefer "Récupère <X>", fall back to "pour gagner <X>" / "to earn <X>".
  let rewardName =
    matchLine(card, /r[ée]cup[eè]re\s+(.+)/i) ||
    matchLine(card, /(?:claim|earn|get)\s+(.+)/i) ||
    ''
  const earnM = /(?:pour gagner|to earn)\s+(.+?)[.!]/i.exec(requirements) || /(?:pour gagner|to earn)\s+(.+)/i.exec(requirements)
  if (!rewardName && earnM) rewardName = cleanupField(earnM[1] ?? '')
  // Strip a leading orb glyph artifact and stray single letters from OCR.
  rewardName = rewardName.replace(/^[^\w\d]+/, '').replace(/^A\s+(?=\d)/, '').trim()

  const game = matchLine(card, /joue\s+[aà]\s+(.+?)\s+pendant/i) || matchLine(card, /play\s+(.+?)\s+for\b/i) || ''

  const category = detectCategory(`${requirements} ${title}`)
  const rewardType = detectRewardType(rewardName || title)

  // Estimate: "pendant N minutes", "Regarder N min", or any "N min".
  const estM =
    /pendant\s+(\d+)\s*min/i.exec(norm(card)) ||
    /for\s+(\d+)\s*min/i.exec(norm(card)) ||
    /regarder\s+(\d+)\s*min/i.exec(norm(card)) ||
    /watch\s+(\d+)\s*min/i.exec(norm(card)) ||
    /(\d+)\s*min/i.exec(norm(card))
  const estimatedMinutes = estM ? Math.min(10_000, Number(estM[1])) : null

  const { expiresAt, found } = parseDeadline(card, now, timeZone)

  // A card is only meaningful if we got at least a title or a requirement.
  if (!title && !requirements) return null

  if (!title) warnings.push('import.warn.noTitle')
  if (!found) warnings.push('import.warn.noDeadline')
  else if (!expiresAt) warnings.push('import.warn.badDeadline')
  if (!game && category !== 'watch') warnings.push('import.warn.noGame')
  if (!rewardName) warnings.push('import.warn.noReward')

  return {
    title: title || game || partner || 'Quest',
    game,
    partner,
    category,
    requirements,
    rewardName,
    rewardType,
    estimatedMinutes,
    expiresAt,
    timeAssumed: !!expiresAt,
    warnings,
    raw: card.trim()
  }
}

export interface ParseResult {
  quests: ParsedQuest[]
  /** True when the text contained no recognizable quest card at all. */
  empty: boolean
}

export function parseQuests(text: string, now: Date, timeZone: string): ParseResult {
  if (!text || text.trim().length < 3) return { quests: [], empty: true }
  const cards = splitCards(text)
  const quests = cards.map((c) => parseCard(c, now, timeZone)).filter((q): q is ParsedQuest => q !== null)
  return { quests, empty: quests.length === 0 }
}

/** Normalized key for duplicate detection against existing quest titles. */
export function dedupeKey(title: string): string {
  return norm(title).replace(/[^a-z0-9]+/g, ' ').trim()
}
