// A short rolling log of recent state changes, built by diffing successive
// snapshots. It lives entirely in the link module: it watches the bot / module
// / selfbot state the snapshot already carries and records transitions, so the
// phone's home can show "what just happened" without any module having to emit
// anything. No secret is ever recorded, only a name/label and the kind of change.

import type { LinkActivity } from '@shared/link'

const MAX = 20

interface Prev {
  enabled: boolean
  link: string
}

let log: LinkActivity[] = []
const prev = new Map<string, Prev>()
let seq = 0

function push(src: string, kind: LinkActivity['kind'], event: LinkActivity['event'], nameKey?: string, label?: string): void {
  log.unshift({ id: `${src}:${++seq}`, at: Date.now(), event, kind, nameKey, label })
  if (log.length > MAX) log.length = MAX
}

interface Item {
  id: string
  enabled: boolean
  link: string
  nameKey?: string
  label?: string
}

/**
 * Diff the latest bot / module / selfbot state against the last observation and
 * record the transitions. The first time a source is seen it is only seeded (no
 * event), so enabling the link never floods the feed with everything already on.
 */
export function recordActivity(bots: Item[], modules: Item[], selfbot: Item[]): void {
  const seen = new Set<string>()
  const visit = (prefix: string, kind: LinkActivity['kind'], it: Item): void => {
    const src = `${prefix}:${it.id}`
    seen.add(src)
    const p = prev.get(src)
    prev.set(src, { enabled: it.enabled, link: it.link })
    if (!p) return // first sight: seed only, do not emit
    if (p.enabled !== it.enabled) {
      push(src, kind, it.enabled ? 'on' : 'off', it.nameKey, it.label)
    } else if (it.enabled && p.link !== it.link && (it.link === 'live' || it.link === 'error' || it.link === 'offline')) {
      push(src, kind, it.link, it.nameKey, it.label)
    }
  }
  for (const b of bots) visit('b', 'bot', b)
  for (const m of modules) visit('m', 'module', m)
  for (const s of selfbot) visit('s', 'selfbot', s)
  // Forget sources that vanished, so they re-seed (no spurious event) if they return.
  for (const k of [...prev.keys()]) if (!seen.has(k)) prev.delete(k)
}

/** The feed, newest first. */
export const recentActivity = (): LinkActivity[] => log

/** Drop the feed and the diff baseline (on unpair / stop). */
export function clearActivity(): void {
  log = []
  prev.clear()
  seq = 0
}
