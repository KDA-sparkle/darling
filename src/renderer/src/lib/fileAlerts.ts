import type { VaultProblem } from '@shared/ipc'
import type { AppNotifyInput } from './appNotify'

interface Deps {
  t: (key: string, vars?: Record<string, string | number>) => string
  notify: (n: AppNotifyInput) => void
}

// Problems already shown, so a remount does not repeat them.
const shown = new Set<number>()
// Open module problems: they share one toast, one line each.
const pending = new Map<string, { name: string; line: string; message: string; restored: boolean }>()

/** A damaged file's copy, without the file name and the seconds. */
const shortCopy = (copy = ''): string => copy.replace(/^.*\.corrupt-(\d{4}-\d\d-\d\dT\d\d-\d\d).*$/, '….corrupt-$1…')

/** The same problem on the same file, as the main process counts it. */
const keyOf = (p: VaultProblem): string => [p.vault, p.base, p.kind, p.copy ?? ''].join('|')

/** Shows the module toast for what is still open, or closes it. */
function showPending({ t, notify }: Deps): void {
  const all = [...pending.values()]
  const byModule = new Map<string, Set<string>>()
  for (const l of all) byModule.set(l.name, (byModule.get(l.name) ?? new Set()).add(l.line))
  notify({
    level: all.every((l) => l.restored) ? 'warn' : 'error',
    ttl: 0,
    title: t('file.problem.title'),
    message: all.length > 1 ? [...byModule].map(([mod, lines]) => `${mod} : ${[...lines].join(' · ')}`).join('\n') : all[0]?.message,
    group: 'file-problems',
    priority: 1,
    closed: !all.length,
    onClose: () => pending.clear()
  })
}

export function showProblem(p: VaultProblem, deps: Deps): void {
  const { t, notify } = deps
  const isVault = p.vault === 'accounts' || p.vault === 'bots'
  // only an explicit settlement removes an alert, never its absence from a list
  if (p.settled) {
    shown.add(p.id)
    if (isVault) notify({ level: 'ok', title: '', group: keyOf(p), closed: true })
    else if (pending.delete(keyOf(p))) showPending(deps)
    return
  }
  if (shown.has(p.id)) return
  shown.add(p.id)
  // the phone link never takes its pairing or counters back from a backup
  const text = p.kind !== 'restored' ? p.kind : p.vault === 'link' ? 'restoredLink' : p.copy ? 'restored' : 'restoredMissing'
  const name = t(isVault ? `vault.name.${p.vault}` : `mod.${p.vault}.name`)
  const vars = { file: shortCopy(p.copy), base: p.base }
  const message = t(`vault.problem.${text}`, { vault: name, ...vars })
  if (isVault) {
    const level = p.kind === 'restored' ? 'warn' : 'error'
    notify({ level, ttl: 0, title: t('vault.problem.title'), message, group: keyOf(p), priority: 2 })
    return
  }
  pending.set(keyOf(p), { name, line: t(`file.line.${text}`, vars), message, restored: p.kind === 'restored' })
  showPending(deps)
}
