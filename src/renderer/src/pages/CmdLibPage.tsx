import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { BookMarked, Power, Plus, Trash2, Star, Download, FolderOpen } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Toggle, ConsoleBox } from '../components/ui'
import { CLIB_DEFAULT_CONFIG, type ClibConfig, type ClibState } from '@shared/cmdlib'

const EMPTY: ClibState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  collecting: false,
  config: { ...CLIB_DEFAULT_CONFIG },
  commands: [],
  lastExport: null,
  logs: []
}

const LINK_STYLE: Record<ClibState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function CmdLibPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<ClibState>(EMPTY)
  const [query, setQuery] = useState('')
  const [favOnly, setFavOnly] = useState(false)
  const [newCmd, setNewCmd] = useState('')
  const [newCat, setNewCat] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.cmdlib.getState().then(setState)
    return window.cmdlib.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (x: Partial<ClibConfig>): void => {
    void window.cmdlib.setConfig(x).then(setState)
  }

  const q = query.trim().toLowerCase()
  const filtered = state.commands.filter((cmd) => {
    if (favOnly && !cmd.favorite) return false
    if (!q) return true
    return cmd.command.toLowerCase().includes(q) || cmd.category.toLowerCase().includes(q) || cmd.description.toLowerCase().includes(q)
  })

  const addCommand = (): void => {
    const command = newCmd.trim()
    if (!command) return
    void window.cmdlib.add({ command, category: newCat.trim() }).then(setState)
    setNewCmd('')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <BookMarked className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.cmdlib.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('clib.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`clib.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('clib.collectTitle')} hint={t('clib.collectHint')} />
        <Field label={t('clib.account')} hint={t('clib.accountHint')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.cmdlib.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('clib.accountPlaceholder')}</option>
            {state.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
                {a.username ? ` (${a.username})` : ''}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          {online ? (
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.cmdlib.disconnect().then(setState)}>
              <Power className="size-4" /> {t('clib.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.cmdlib.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('clib.connecting') : t('clib.connect')}
            </button>
          )}
          <label className="ml-auto flex items-center gap-2 text-[13px] text-muted">
            {t('clib.collecting')}
            <Toggle on={state.collecting} onChange={(v) => void window.cmdlib.setCollecting(v).then(setState)} label={t('clib.collecting')} />
          </label>
        </div>
        {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        <div className="grid grid-cols-1 gap-3 border-t border-white/5 pt-4 sm:grid-cols-2">
          <Field label={t('clib.prefixes')} hint={t('clib.prefixesHint')}>
            <input className="input" value={c.prefixes} onChange={(e) => patch({ prefixes: e.target.value })} />
          </Field>
          <Field label={t('clib.collectCat')} hint={t('clib.collectCatHint')}>
            <input className="input" value={c.collectCategory} onChange={(e) => patch({ collectCategory: e.target.value })} />
          </Field>
        </div>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <SectionTitle title={t('clib.libTitle')} hint={t('clib.libCount').replace('{n}', String(state.commands.length))} />
          <div className="flex items-center gap-2">
            <button className="btn-ghost inline-flex items-center gap-1.5 text-[12px]" onClick={() => void window.cmdlib.export().then(setState)} disabled={state.commands.length === 0}>
              <Download className="size-3.5" /> {t('clib.export')}
            </button>
            <button className="btn-ghost inline-flex items-center gap-1.5 text-[12px]" onClick={() => void window.cmdlib.openFolder().then(setState)}>
              <FolderOpen className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <input className="input flex-1" placeholder={t('clib.addPh')} value={newCmd} onChange={(e) => setNewCmd(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCommand()} />
          <input className="input w-40" placeholder={t('clib.catPh')} value={newCat} onChange={(e) => setNewCat(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCommand()} />
          <button className="btn-primary inline-flex items-center gap-1" disabled={!newCmd.trim()} onClick={addCommand}>
            <Plus className="size-4" /> {t('clib.add')}
          </button>
        </div>

        <div className="flex items-center gap-3">
          <input className="input flex-1" placeholder={t('clib.searchPh')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <label className="flex items-center gap-2 whitespace-nowrap text-[13px] text-muted">
            <Star className="size-3.5" /> {t('clib.favOnly')}
            <Toggle on={favOnly} onChange={setFavOnly} label={t('clib.favOnly')} />
          </label>
        </div>

        {filtered.length === 0 ? (
          <p className="text-[13px] text-faint">{state.commands.length === 0 ? t('clib.empty') : t('clib.noMatch')}</p>
        ) : (
          <div className="space-y-1.5">
            {filtered.map((cmd) => (
              <div key={cmd.id} className="group flex items-center gap-2 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2">
                <button
                  className={cx('shrink-0 transition', cmd.favorite ? 'text-amber-300' : 'text-faint hover:text-amber-300')}
                  onClick={() => void window.cmdlib.update(cmd.id, { favorite: !cmd.favorite }).then(setState)}
                  title={t('clib.favOnly')}
                >
                  <Star className={cx('size-4', cmd.favorite && 'fill-current')} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-[13px] text-ink">{cmd.command}</div>
                  <input
                    className="mt-0.5 w-full bg-transparent text-[12px] text-muted outline-none placeholder:text-faint"
                    placeholder={t('clib.descPh')}
                    defaultValue={cmd.description}
                    onBlur={(e) => {
                      if (e.target.value !== cmd.description) void window.cmdlib.update(cmd.id, { description: e.target.value }).then(setState)
                    }}
                  />
                </div>
                <input
                  className="w-28 shrink-0 rounded-md bg-white/[0.03] px-2 py-1 text-[12px] text-muted outline-none ring-1 ring-white/5 focus:ring-white/15"
                  placeholder={t('clib.catPh')}
                  defaultValue={cmd.category}
                  onBlur={(e) => {
                    if (e.target.value !== cmd.category) void window.cmdlib.update(cmd.id, { category: e.target.value }).then(setState)
                  }}
                />
                {cmd.uses > 0 && <span className="shrink-0 text-[11px] text-faint">x{cmd.uses}</span>}
                <button className="shrink-0 text-faint opacity-0 transition hover:text-danger group-hover:opacity-100" onClick={() => void window.cmdlib.remove(cmd.id).then(setState)}>
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {state.commands.length > 0 && (
          <button className="btn-ghost inline-flex items-center gap-1.5 text-[12px] text-rose-300" onClick={() => void window.cmdlib.clearAll().then(setState)}>
            <Trash2 className="size-3.5" /> {t('clib.clearAll')}
          </button>
        )}
        {state.lastExport && <p className="text-[12px] text-muted">{t('clib.lastExport')}: {state.lastExport}</p>}
      </Card>

      <ConsoleBox
        title={t('clib.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.cmdlib.clearLog().then(setState)}>
            {t('clib.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('clib.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-300')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
