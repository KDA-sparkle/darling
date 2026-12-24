import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Home, Search, Settings as SettingsIcon, Palette, Languages, FileText, DownloadCloud, BookOpen, Info, UserRound } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx, normalize, byLabel } from '../lib/format'
import { visibleModules } from '@shared/modules'
import { THEMES } from '@shared/settings'
import { ModuleIcon } from './ModuleIcon'

interface Command {
  id: string
  label: string
  hint: string
  icon: ReactNode
  group: string
  run: () => void
}

export function CommandPalette(): ReactNode {
  const { t, navigate, settings, updateSettings, yandere } = useApp()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  // global Ctrl/Cmd+K toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (open) {
      setQuery('')
      setIndex(0)
      // focus after paint
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  const commands = useMemo<Command[]>(() => {
    const go = (route: Parameters<typeof navigate>[0]) => (): void => navigate(route)
    const nav: Command[] = [
      { id: 'dashboard', label: t('nav.dashboard'), hint: '', icon: <Home className="size-4" />, group: t('cmd.group.nav'), run: go('dashboard') },
      { id: 'docs', label: t('nav.docs'), hint: '', icon: <BookOpen className="size-4" />, group: t('cmd.group.nav'), run: go('docs') },
      { id: 'account', label: t('nav.account'), hint: '', icon: <UserRound className="size-4" />, group: t('cmd.group.nav'), run: go('account') },
      { id: 'about', label: t('nav.about'), hint: '', icon: <Info className="size-4" />, group: t('cmd.group.nav'), run: go('about') },
      { id: 'settings', label: t('nav.settings'), hint: '', icon: <SettingsIcon className="size-4" />, group: t('cmd.group.nav'), run: go('settings') }
    ]
    const baseMods = visibleModules(settings.hiddenModules, settings.moduleOrder)
    // Alphabetical by default; a manual order from the Module Manager wins.
    const orderedMods =
      settings.moduleOrder.length === 0
        ? [...baseMods].sort((a, b) => byLabel(t(a.nameKey), t(b.nameKey)))
        : baseMods
    const mods: Command[] = orderedMods.map((m) => ({
      id: m.id,
      label: t(m.nameKey),
      hint: t(m.descKey),
      icon: <ModuleIcon name={m.icon} className="size-4" />,
      group: t('cmd.group.modules'),
      run: go(m.id as Parameters<typeof navigate>[0])
    }))
    // Action commands: do things, not just navigate.
    const themeActions: Command[] = THEMES.map((th) => ({
      id: `theme-${th}`,
      label: `${t('set.theme')} : ${t(`set.theme.${th}`)}`,
      hint: t('cmd.action.theme'),
      icon: <Palette className="size-4" />,
      group: t('cmd.group.actions'),
      run: () => updateSettings({ theme: th })
    }))
    const actions: Command[] = [
      {
        id: 'lang-toggle',
        label: `${t('set.language')} : ${settings.lang === 'fr' ? 'English' : 'Français'}`,
        hint: t('cmd.action.lang'),
        icon: <Languages className="size-4" />,
        group: t('cmd.group.actions'),
        run: () => updateSettings({ lang: settings.lang === 'fr' ? 'en' : 'fr' })
      },
      {
        id: 'open-logs',
        label: t('set.diag.open'),
        hint: t('set.diag'),
        icon: <FileText className="size-4" />,
        group: t('cmd.group.actions'),
        run: () => void window.updater.openLogs()
      },
      {
        id: 'check-update',
        label: t('set.diag.check'),
        hint: t('set.diag'),
        icon: <DownloadCloud className="size-4" />,
        group: t('cmd.group.actions'),
        run: () => void window.updater.check()
      }
    ]
    return [...nav, ...mods, ...themeActions, ...actions]
  }, [t, navigate, updateSettings, settings.hiddenModules, settings.moduleOrder, settings.lang])

  const results = useMemo(() => {
    const q = normalize(query)
    if (!q) return commands
    return commands.filter((c) => normalize(c.label).includes(q) || normalize(c.hint).includes(q))
  }, [commands, query])

  useEffect(() => {
    if (index >= results.length) setIndex(0)
  }, [results.length, index])

  const run = (c: Command | undefined): void => {
    if (!c) return
    c.run()
    setOpen(false)
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIndex((i) => Math.min(i + 1, results.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(results[index])
    }
  }

  // keep the highlighted row in view
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [index])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/50 px-4 pt-[14vh] backdrop-blur-sm"
      onMouseDown={() => setOpen(false)}
    >
      <div
        className="w-full max-w-[560px] overflow-hidden rounded-xl border border-line/20 bg-surface shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-line/10 px-3.5">
          <Search className="size-4 shrink-0 text-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setIndex(0)
            }}
            onKeyDown={onKeyDown}
            placeholder={yandere ? t('cmd.placeholder.yandere') : t('cmd.placeholder')}
            className="h-12 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint"
          />
          <kbd className="rounded border border-line/20 px-1.5 py-0.5 text-[10px] text-faint">Esc</kbd>
        </div>

        <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-faint">{t('cmd.empty')}</p>
          ) : (
            results.map((c, i) => {
              const showHeader = i === 0 || results[i - 1]?.group !== c.group
              return (
                <div key={c.id}>
                  {showHeader && (
                    <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-faint">
                      {c.group}
                    </div>
                  )}
                  <button
                    data-i={i}
                    onMouseEnter={() => setIndex(i)}
                    onClick={() => run(c)}
                    className={cx(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors',
                      i === index ? 'bg-accent/[0.14]' : 'hover:bg-white/[0.04]'
                    )}
                  >
                    <span className={cx('grid size-7 shrink-0 place-items-center rounded-md', i === index ? 'text-accent' : 'text-faint')}>
                      {c.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{c.label}</span>
                      {c.hint && <span className="block truncate text-[11px] text-faint">{c.hint}</span>}
                    </span>
                  </button>
                </div>
              )
            })
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-line/10 px-3.5 py-2 text-[10.5px] text-faint">
          <span>
            <kbd className="rounded border border-line/20 px-1 py-0.5">↑</kbd>{' '}
            <kbd className="rounded border border-line/20 px-1 py-0.5">↓</kbd> {t('cmd.nav')}
          </span>
          <span>
            <kbd className="rounded border border-line/20 px-1 py-0.5">↵</kbd> {t('cmd.open')}
          </span>
          <span className="ml-auto">
            <kbd className="rounded border border-line/20 px-1 py-0.5">Ctrl</kbd>+
            <kbd className="rounded border border-line/20 px-1 py-0.5">K</kbd>
          </span>
        </div>
      </div>
    </div>
  )
}
