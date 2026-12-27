import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2, Send, FlaskConical, Check, X, Pencil, Webhook as WebhookIcon, Eraser, CircleCheck, CircleX } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, EmptyState } from '../components/ui'
import {
  WEBHOOK_RE,
  WH_DEFAULT_COLOR,
  emptyMessage,
  maskUrl,
  type WhHook,
  type WhMessage,
  type WhState
} from '@shared/webhookstudio'

const EMPTY: WhState = { hooks: [], log: [] }

export function WebhookStudio(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<WhState>(EMPTY)
  const [activeId, setActiveId] = useState<string>('')

  useEffect(() => {
    void window.webhookstudio.getState().then((s) => {
      setState(s)
      setActiveId((cur) => cur || s.hooks[0]?.id || '')
    })
    const off = window.webhookstudio.onEvent(setState)
    return off
  }, [])

  const active = state.hooks.find((h) => h.id === activeId) ?? null

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-ink">{t('mod.webhookstudio.name')}</h1>
        <p className="mt-1 text-[13px] text-muted">{t('wh.subtitle')}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <Library
          hooks={state.hooks}
          activeId={activeId}
          onSelect={setActiveId}
          onChange={(s) => {
            setState(s)
            if (!s.hooks.some((h) => h.id === activeId)) setActiveId(s.hooks[0]?.id ?? '')
          }}
        />
        <div className="space-y-5">
          {active ? (
            <Composer hook={active} />
          ) : (
            <Card>
              <EmptyState icon={<WebhookIcon className="size-6" />} text={t('wh.pickHint')} />
            </Card>
          )}
          <DeleteByUrl />
          <LogPanel log={state.log} />
        </div>
      </div>
    </div>
  )
}

function DeleteByUrl(): ReactNode {
  const { t } = useApp()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<{ ok: boolean; msg: string } | null>(null)

  const valid = WEBHOOK_RE.test(url.trim())

  const run = async (): Promise<void> => {
    if (!valid || busy) return
    setBusy(true)
    setRes(null)
    const r = await window.webhookstudio.deleteByUrl(url.trim())
    setRes(
      r.ok
        ? { ok: true, msg: t('wh.del.ok') }
        : { ok: false, msg: r.error === 'url-invalide' ? t('wh.del.bad') : t('wh.del.fail', { e: r.error ?? '?' }) }
    )
    if (r.ok) setUrl('')
    setBusy(false)
  }

  return (
    <Card>
      <SectionTitle title={t('wh.del.title')} hint={t('wh.del.hint')} />
      <div className="mt-3 flex gap-2">
        <input
          className={cx('input flex-1', url && !valid && 'ring-1 ring-rose-500/50')}
          placeholder="https://discord.com/api/webhooks/..."
          value={url}
          onChange={(e) => {
            setUrl(e.target.value)
            setRes(null)
          }}
        />
        <button
          className="btn-ghost inline-flex items-center gap-1.5 text-danger"
          disabled={!valid || busy}
          onClick={run}
        >
          <Trash2 className="size-4" /> {busy ? '…' : t('wh.del.btn')}
        </button>
      </div>
      {res && (
        <div
          className={cx(
            'mt-2 inline-flex items-center gap-1.5 text-[12.5px]',
            res.ok ? 'text-emerald-400' : 'text-rose-400'
          )}
        >
          {res.ok ? <CircleCheck className="size-4" /> : <CircleX className="size-4" />}
          {res.msg}
        </div>
      )}
    </Card>
  )
}

function Library({
  hooks,
  activeId,
  onSelect,
  onChange
}: {
  hooks: WhHook[]
  activeId: string
  onSelect: (id: string) => void
  onChange: (s: WhState) => void
}): ReactNode {
  const { t } = useApp()
  const [editId, setEditId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)

  const valid = WEBHOOK_RE.test(url.trim())

  const openAdd = (): void => {
    setEditId(null)
    setName('')
    setUrl('')
    setAdding(true)
  }
  const openEdit = (h: WhHook): void => {
    setEditId(h.id)
    setName(h.name)
    setUrl(h.url)
    setAdding(true)
  }
  const cancel = (): void => {
    setAdding(false)
    setEditId(null)
  }
  const save = async (): Promise<void> => {
    if (!valid) return
    const s = await window.webhookstudio.save(name, url.trim(), editId)
    onChange(s)
    cancel()
  }
  const remove = async (id: string): Promise<void> => {
    onChange(await window.webhookstudio.remove(id))
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <SectionTitle title={t('wh.library')} />
        {!adding && (
          <button className="btn-quiet" onClick={openAdd}>
            <Plus className="size-4" /> {t('wh.add')}
          </button>
        )}
      </div>

      {adding && (
        <div className="mb-3 space-y-2 rounded-lg border border-line/15 bg-raised/40 p-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('wh.name')}
            className="w-full rounded-md border border-line/20 bg-surface/60 px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent/40"
          />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://discord.com/api/webhooks/…"
            className={cx(
              'w-full rounded-md border bg-surface/60 px-2.5 py-1.5 font-mono text-[11.5px] text-ink outline-none',
              url && !valid ? 'border-danger/50' : 'border-line/20 focus:border-accent/40'
            )}
          />
          {url && !valid && <p className="text-[11px] text-danger">{t('wh.invalidUrl')}</p>}
          <div className="flex justify-end gap-2">
            <button className="btn-quiet" onClick={cancel}>
              <X className="size-4" /> {t('wh.cancel')}
            </button>
            <button className="btn-primary" disabled={!valid} onClick={save}>
              <Check className="size-4" /> {t('wh.saveHook')}
            </button>
          </div>
        </div>
      )}

      {hooks.length === 0 && !adding ? (
        <EmptyState text={t('wh.empty')} />
      ) : (
        <div className="space-y-1">
          {hooks.map((h) => (
            <div
              key={h.id}
              className={cx(
                'group flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors',
                activeId === h.id ? 'border-accent/40 bg-accent/[0.10]' : 'border-line/10 bg-raised/25 hover:bg-raised/50'
              )}
            >
              <button className="min-w-0 flex-1 text-left" onClick={() => onSelect(h.id)}>
                <div className="truncate text-[13px] font-medium text-ink">{h.name}</div>
                <div className="truncate font-mono text-[10.5px] text-faint">{h.url ? maskUrl(h.url) : t('wh.reenter')}</div>
              </button>
              <button className="btn-ghost grid size-7 place-items-center !px-0 opacity-0 group-hover:opacity-100" onClick={() => openEdit(h)} title={t('wh.edit')}>
                <Pencil className="size-3.5" />
              </button>
              <button className="btn-ghost grid size-7 place-items-center !px-0 text-danger opacity-0 group-hover:opacity-100" onClick={() => remove(h.id)} title={t('wh.remove')}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function Composer({ hook }: { hook: WhHook }): ReactNode {
  const { t } = useApp()
  const [msg, setMsg] = useState<WhMessage>(emptyMessage())
  const [useEmbed, setUseEmbed] = useState(false)
  const [rawMode, setRawMode] = useState(false)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; error?: string } | null>(null)

  // reset the composer when switching webhook
  useEffect(() => {
    setMsg(emptyMessage())
    setUseEmbed(false)
    setRawMode(false)
    setResult(null)
  }, [hook.id])

  const colorHex = useMemo(() => `#${(msg.embed?.color ?? WH_DEFAULT_COLOR).toString(16).padStart(6, '0')}`, [msg.embed])

  const build = (): WhMessage => ({
    content: msg.content,
    username: msg.username,
    avatarUrl: msg.avatarUrl,
    embed: useEmbed && !rawMode ? (msg.embed ?? { title: '', description: '', color: WH_DEFAULT_COLOR }) : null,
    raw: rawMode ? msg.raw : null
  })

  const canSend = rawMode ? !!msg.raw?.trim() : !!msg.content.trim() || (useEmbed && !!(msg.embed?.title || msg.embed?.description))

  const send = async (): Promise<void> => {
    setSending(true)
    setResult(null)
    try {
      setResult(await window.webhookstudio.send(hook.id, build()))
    } finally {
      setSending(false)
    }
  }
  const test = async (): Promise<void> => {
    setSending(true)
    setResult(null)
    try {
      setResult(await window.webhookstudio.test(hook.id))
    } finally {
      setSending(false)
    }
  }

  const setEmbed = (patch: Partial<NonNullable<WhMessage['embed']>>): void =>
    setMsg((m) => ({ ...m, embed: { title: '', description: '', color: WH_DEFAULT_COLOR, ...m.embed, ...patch } }))

  return (
    <Card>
      <div className="mb-4 flex items-center justify-between">
        <SectionTitle title={t('wh.compose')} hint={hook.name} />
        <label className="flex items-center gap-2 text-[12px] text-muted">
          {t('wh.rawMode')} <Toggle on={rawMode} onChange={setRawMode} />
        </label>
      </div>

      {rawMode ? (
        <textarea
          value={msg.raw ?? ''}
          onChange={(e) => setMsg((m) => ({ ...m, raw: e.target.value }))}
          placeholder={'{\n  "content": "Hello",\n  "embeds": [ … ]\n}'}
          rows={10}
          className="w-full rounded-lg border border-line/20 bg-surface/60 px-3 py-2 font-mono text-[12px] text-ink outline-none focus:border-accent/40"
        />
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('wh.username')}>
              <input value={msg.username} onChange={(e) => setMsg((m) => ({ ...m, username: e.target.value }))} placeholder="Darling" className="input" />
            </Field>
            <Field label={t('wh.avatar')}>
              <input value={msg.avatarUrl} onChange={(e) => setMsg((m) => ({ ...m, avatarUrl: e.target.value }))} placeholder="https://…/avatar.png" className="input" />
            </Field>
          </div>
          <Field label={t('wh.content')}>
            <textarea
              value={msg.content}
              onChange={(e) => setMsg((m) => ({ ...m, content: e.target.value }))}
              rows={4}
              placeholder={t('wh.contentPlaceholder')}
              className="input resize-y"
            />
          </Field>

          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            <Toggle on={useEmbed} onChange={setUseEmbed} /> {t('wh.withEmbed')}
          </label>

          {useEmbed && (
            <div className="space-y-3 rounded-lg border border-line/15 bg-raised/30 p-3">
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={colorHex}
                  onChange={(e) => setEmbed({ color: parseInt(e.target.value.slice(1), 16) })}
                  className="size-9 shrink-0 cursor-pointer rounded-md border border-line/20 bg-transparent"
                  title={t('wh.color')}
                />
                <input
                  value={msg.embed?.title ?? ''}
                  onChange={(e) => setEmbed({ title: e.target.value })}
                  placeholder={t('wh.embedTitle')}
                  className="input flex-1"
                />
              </div>
              <textarea
                value={msg.embed?.description ?? ''}
                onChange={(e) => setEmbed({ description: e.target.value })}
                rows={3}
                placeholder={t('wh.embedDesc')}
                className="input resize-y"
              />
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex items-center gap-2 border-t border-line/10 pt-3">
        {result && (
          <span className={cx('mr-auto inline-flex items-center gap-1.5 text-[12.5px]', result.ok ? 'text-ok' : 'text-danger')}>
            {result.ok ? <CircleCheck className="size-4" /> : <CircleX className="size-4" />}
            {result.ok ? t('wh.sent') : result.error === 'url-a-ressaisir' ? t('wh.reenter') : result.error}
          </span>
        )}
        {!result && <span className="mr-auto" />}
        <button className="btn-quiet" onClick={test} disabled={sending}>
          <FlaskConical className="size-4" /> {t('wh.test')}
        </button>
        <button className="btn-primary" onClick={send} disabled={sending || !canSend}>
          <Send className="size-4" /> {t('wh.send')}
        </button>
      </div>
    </Card>
  )
}

function LogPanel({ log }: { log: WhState['log'] }): ReactNode {
  const { t } = useApp()
  const clear = async (): Promise<void> => {
    await window.webhookstudio.clearLog()
  }
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <SectionTitle title={t('wh.log')} />
        {log.length > 0 && (
          <button className="btn-quiet" onClick={clear}>
            <Eraser className="size-4" /> {t('wh.clearLog')}
          </button>
        )}
      </div>
      {log.length === 0 ? (
        <EmptyState text={t('wh.logEmpty')} />
      ) : (
        <div className="max-h-[260px] space-y-1 overflow-y-auto pr-1">
          {log.map((e) => (
            <div key={e.id} className="flex items-center gap-2.5 rounded-lg border border-line/10 bg-raised/25 px-2.5 py-1.5 text-[12px]">
              {e.ok ? <CircleCheck className="size-4 shrink-0 text-ok" /> : <CircleX className="size-4 shrink-0 text-danger" />}
              <span className="font-medium text-ink">{e.hookName}</span>
              <span className="min-w-0 flex-1 truncate text-faint">{e.snippet || (e.ok ? '-' : e.error)}</span>
              <span className="shrink-0 text-faint">{new Date(e.at).toLocaleTimeString()}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-faint">{label}</span>
      {children}
    </label>
  )
}
