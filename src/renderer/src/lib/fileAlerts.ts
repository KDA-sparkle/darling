import type { VaultProblem } from '@shared/ipc'
import type { AppNotifyInput } from './appNotify'

interface Deps {
  t: (key: string, vars?: Record<string, string | number>) => string
  notify: (n: AppNotifyInput) => void
}

// Problems already shown, so a remount does not repeat them.
const shown = new Set<number>()
// Open module problems: they share one toast, one line each.
const pending = new Map<string, { id: number; name: string; line: string }>()

/** A damaged file's copy, without the file name and the seconds. */
const shortCopy = (copy = ''): string => copy.replace(/^.*\.corrupt-(\d{4}-\d\d-\d\dT\d\d-\d\d).*$/, '….corrupt-$1…')

export function showProblem(p: VaultProblem, { t, notify }: Deps): void {
  // only an explicit settlement removes a line, never its absence from a list
  if (p.settled) {
    shown.add(p.id)
    for (const [key, l] of pending) if (l.id === p.id) pending.delete(key)
    return
  }
  if (shown.has(p.id)) return
  shown.add(p.id)
  const isVault = p.vault === 'accounts' || p.vault === 'bots'
  // the phone link never takes its pairing or counters back from a backup
  const text = p.kind !== 'restored' ? p.kind : p.vault === 'link' ? 'restoredLink' : p.copy ? 'restored' : 'restoredMissing'
  const name = t(isVault ? `vault.name.${p.vault}` : `mod.${p.vault}.name`)
  const vars = { file: shortCopy(p.copy), base: p.base }
  const message = t(`vault.problem.${text}`, { vault: name, ...vars })
  const base = { level: p.kind === 'restored' ? 'warn' : 'error', ttl: 0 } as const
  if (isVault) {
    notify({ ...base, title: t('vault.problem.title'), message, priority: 2 })
    return
  }
  const line = t(`file.line.${text}`, vars)
  pending.set(`${p.vault}:${p.base}:${line}`, { id: p.id, name, line })
  const byModule = new Map<string, Set<string>>()
  for (const l of pending.values()) byModule.set(l.name, (byModule.get(l.name) ?? new Set()).add(l.line))
  notify({
    ...base,
    title: t('file.problem.title'),
    message: pending.size > 1 ? [...byModule].map(([mod, lines]) => `${mod} : ${[...lines].join(' · ')}`).join('\n') : message,
    group: 'file-problems',
    priority: 1,
    onClose: () => pending.clear()
  })
}
