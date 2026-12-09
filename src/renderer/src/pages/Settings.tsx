import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Eye, EyeOff, KeyRound, Plus, Trash2, ShieldAlert, FolderOpen, Copy, RefreshCw, FileText } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, Row, SectionTitle, Segmented, Toggle } from '../components/ui'
import { ACCENTS, LANGS, THEMES, type Accent } from '@shared/settings'
import type { UpState } from '@shared/updater'

function AccentPicker(): ReactNode {
  const { settings, updateSettings } = useApp()
  return (
    <div className="flex gap-2">
      {ACCENTS.map((a: Accent) => (
        <button
          key={a}
          onClick={() => updateSettings({ accent: a })}
          aria-label={a}
          data-accent={a}
          className={cx(
            'size-7 rounded-full border-2 transition',
            settings.accent === a ? 'border-ink scale-110' : 'border-transparent hover:scale-105'
          )}
          style={{ background: 'linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent-2)))' }}
        />
      ))}
    </div>
  )
}

function Vault(): ReactNode {
  const { t, info, vault, refreshVault } = useApp()
  const [adding, setAdding] = useState(false)
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [revealed, setRevealed] = useState<Record<string, string>>({})

  const save = async (): Promise<void> => {
    if (!token.trim()) return
    setBusy(true)
    try {
      await window.api.vault.add(label, token)
      setLabel('')
      setToken('')
      setAdding(false)
      await refreshVault()
    } finally {
      setBusy(false)
    }
  }

  const toggleReveal = async (id: string): Promise<void> => {
    if (revealed[id]) {
      setRevealed((r) => {
        const next = { ...r }
        delete next[id]
        return next
      })
      return
    }
    const value = await window.api.vault.reveal(id)
    if (value) setRevealed((r) => ({ ...r, [id]: value }))
  }

  return (
    <Card>
      <SectionTitle title={t('set.vault')} hint={t('set.vault.desc')} />

      {!info.encryptionAvailable && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 p-3 text-[12px] text-warn">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <span>{t('set.vault.noenc')}</span>
        </div>
      )}

      <div className="space-y-2">
        {vault.length === 0 && !adding && <p className="text-[12.5px] text-faint">{t('set.vault.empty')}</p>}
        {vault.map((e) => (
          <div key={e.id} className="flex items-center gap-3 rounded-lg border border-line/10 bg-raised/40 px-3 py-2">
            <KeyRound className="size-4 shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-ink">{e.label}</div>
              <div className="truncate font-mono text-[11px] text-faint">
                {revealed[e.id] ?? '••••••••••••••••••••••••••••'}
              </div>
            </div>
            <button className="btn-ghost !px-2 !py-1.5" title={revealed[e.id] ? t('set.vault.hide') : t('set.vault.reveal')} onClick={() => toggleReveal(e.id)}>
              {revealed[e.id] ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
            <button
              className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
              title={t('set.vault.remove')}
              onClick={async () => {
                await window.api.vault.remove(e.id)
                await refreshVault()
              }}
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        ))}
      </div>

      {adding ? (
        <div className="mt-3 space-y-2 rounded-lg border border-line/10 bg-raised/40 p-3">
          <input className="input" placeholder={t('set.vault.label')} value={label} onChange={(e) => setLabel(e.target.value)} />
          <input
            className="input font-mono"
            type="password"
            placeholder={t('set.vault.token')}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button className="btn-ghost" onClick={() => setAdding(false)}>
              {t('set.vault.cancel')}
            </button>
            <button className="btn-primary" disabled={busy || !token.trim()} onClick={save}>
              {t('set.vault.save')}
            </button>
          </div>
        </div>
      ) : (
        <button
          className="btn-quiet mt-3"
          disabled={!info.encryptionAvailable}
          onClick={() => setAdding(true)}
        >
          <Plus className="size-4" /> {t('set.vault.add')}
        </button>
      )}
    </Card>
  )
}

function Diagnostics(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<UpState | null>(null)
  const [copied, setCopied] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    let alive = true
    window.updater.getState().then((s) => alive && setState(s))
    const off = window.updater.onEvent(setState)
    return () => {
      alive = false
      off()
    }
  }, [])

  const copyPath = async (): Promise<void> => {
    if (!state?.logFile) return
    await navigator.clipboard.writeText(state.logFile)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const check = async (): Promise<void> => {
    setChecking(true)
    const s = await window.updater.check()
    setState(s)
    setChecking(false)
  }

  const isDev = state?.status === 'dev'

  return (
    <Card>
      <SectionTitle title={t('set.diag')} hint={t('set.diag.desc')} />

      <div className="space-y-3">
        <Row label={t('set.diag.version')}>
          <span className="font-mono text-[12.5px] text-ink">{state?.currentVersion ?? '…'}</span>
        </Row>

        <div className="rounded-lg border border-line/10 bg-raised/40 p-3">
          <div className="mb-1 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-faint">
            <FileText className="size-3.5" /> {t('set.diag.path')}
          </div>
          <div className="break-all font-mono text-[11.5px] text-muted">
            {state?.logFile ?? t('set.diag.nolog')}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="btn-primary"
              disabled={!state?.logFile}
              onClick={() => window.updater.openLogs()}
            >
              <FolderOpen className="size-4" /> {t('set.diag.open')}
            </button>
            <button className="btn-quiet" disabled={!state?.logFile} onClick={copyPath}>
              <Copy className="size-4" /> {copied ? t('set.diag.copied') : t('set.diag.copy')}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-quiet" disabled={checking || isDev} onClick={check}>
            <RefreshCw className={cx('size-4', checking && 'animate-spin')} />
            {checking ? t('set.diag.checking') : t('set.diag.check')}
          </button>
          {isDev && <span className="text-[12px] text-faint">{t('set.diag.dev')}</span>}
          {state?.status === 'uptodate' && (
            <span className="text-[12px] text-ok">{t('set.diag.uptodate')}</span>
          )}
        </div>
      </div>
    </Card>
  )
}

export function SettingsPage(): ReactNode {
  const { t, settings, updateSettings } = useApp()
  return (
    <div className="space-y-5">
      <h1 className="text-[22px] font-bold text-ink">{t('set.title')}</h1>

      <Card>
        <SectionTitle title={t('set.appearance')} />
        <div className="divide-y divide-line/[0.06]">
          <Row label={t('set.language')}>
            <Segmented
              value={settings.lang}
              onChange={(v) => updateSettings({ lang: v })}
              options={LANGS.map((l) => ({ value: l, label: l.toUpperCase() }))}
            />
          </Row>
          <Row label={t('set.theme')}>
            <Segmented
              value={settings.theme}
              onChange={(v) => updateSettings({ theme: v })}
              options={THEMES.map((th) => ({ value: th, label: t(`set.theme.${th}`) }))}
            />
          </Row>
          <Row label={t('set.accent')}>
            <AccentPicker />
          </Row>
          <Row label={t('set.compact')}>
            <Toggle on={settings.compact} onChange={(v) => updateSettings({ compact: v })} label={t('set.compact')} />
          </Row>
          <Row label={t('set.reduceMotion')}>
            <Toggle on={settings.reduceMotion} onChange={(v) => updateSettings({ reduceMotion: v })} label={t('set.reduceMotion')} />
          </Row>
          <Row label={t('set.tray')}>
            <Toggle on={settings.minimizeToTray} onChange={(v) => updateSettings({ minimizeToTray: v })} label={t('set.tray')} />
          </Row>
        </div>
      </Card>

      <Vault />

      <Diagnostics />

      <Card>
        <SectionTitle title={t('set.about')} />
        <p className="text-[12.5px] leading-relaxed text-muted">{t('set.about.body')}</p>
      </Card>
    </div>
  )
}
