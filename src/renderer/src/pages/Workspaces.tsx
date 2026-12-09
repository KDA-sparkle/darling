import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, LayoutGrid, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, Field, PageHeader, SectionTitle } from '../components/ui'
import type { Accent } from '@shared/settings'
import type { WsProfile, WsSettings } from '@shared/profiles'

const ACCENT_HEX: Record<Accent, string> = {
  indigo: '#6366f1',
  violet: '#8b5cf6',
  rose: '#f43f5e',
  blood: '#b91c1c',
  cyan: '#06b6d4',
  emerald: '#10b981'
}

export function Workspaces(): ReactNode {
  const { t, settings, updateSettings } = useApp()
  const [profiles, setProfiles] = useState<WsProfile[]>([])
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('⭐')

  useEffect(() => {
    window.workspaces.getProfiles().then(setProfiles)
    const off = window.workspaces.onEvent(setProfiles)
    return off
  }, [])

  // Current appearance/behaviour snapshot (profiles ignore launchCount).
  const current: WsSettings = useMemo(
    () => ({
      lang: settings.lang,
      theme: settings.theme,
      accent: settings.accent,
      compact: settings.compact,
      reduceMotion: settings.reduceMotion,
      sidebarCollapsed: settings.sidebarCollapsed,
      minimizeToTray: settings.minimizeToTray
    }),
    [settings]
  )

  const sameAsCurrent = (s: WsSettings): boolean => JSON.stringify(s) === JSON.stringify(current)

  const apply = (s: WsSettings): void => {
    void updateSettings(s)
  }
  const saveCurrent = async (): Promise<void> => {
    if (!name.trim()) return
    await window.workspaces.saveProfile(name, emoji, current)
    setName('')
    setEmoji('⭐')
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<LayoutGrid className="size-6" />}
        title={t('mod.workspaces.name')}
        subtitle={t('mod.workspaces.desc')}
      />

      <Card className="space-y-4">
        <SectionTitle title={t('ws.saveCurrent')} hint={t('ws.saveHint')} />
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('ws.emoji')}>
            <input
              className="input !w-20 text-center text-lg"
              value={emoji}
              onChange={(e) => setEmoji(e.target.value.slice(0, 4))}
            />
          </Field>
          <Field label={t('ws.name')}>
            <input
              className="input !w-56"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Mon profil"
            />
          </Field>
          <button className="btn-primary" disabled={!name.trim()} onClick={saveCurrent}>
            <Plus className="size-4" /> {t('ws.save')}
          </button>
        </div>
      </Card>

      {profiles.length === 0 ? (
        <Card>
          <p className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-faint">
            <LayoutGrid className="size-7 opacity-40" />
            {t('ws.none')}
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {profiles.map((p) => {
            const active = sameAsCurrent(p.settings)
            return (
              <Card key={p.id} className={cx('flex flex-col gap-3', active && 'ring-1 ring-accent/60')}>
                <div className="flex items-start gap-3">
                  <span className="text-2xl leading-none">{p.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold text-ink">{p.name}</div>
                    {active && <span className="text-[11px] text-accent">{t('ws.active')}</span>}
                  </div>
                  <button
                    className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                    onClick={() => window.workspaces.deleteProfile(p.id)}
                    title={t('ws.remove')}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-flex items-center gap-1 rounded-md bg-raised/60 px-2 py-0.5 text-[11px] text-muted"
                    title={t('ws.accent')}
                  >
                    <span className="size-2.5 rounded-full" style={{ background: ACCENT_HEX[p.settings.accent] }} />
                    {p.settings.accent}
                  </span>
                  <span className="chip">{t(`ws.theme.${p.settings.theme}`)}</span>
                  <span className="chip">{p.settings.lang.toUpperCase()}</span>
                  {p.settings.compact && <span className="chip">{t('ws.compact')}</span>}
                  {p.settings.sidebarCollapsed && <span className="chip">{t('ws.collapsed')}</span>}
                </div>

                <div className="mt-auto flex gap-2">
                  <button
                    className={cx('flex-1 justify-center', active ? 'btn-ghost' : 'btn-primary')}
                    disabled={active}
                    onClick={() => apply(p.settings)}
                  >
                    {active ? <Check className="size-4" /> : null}
                    {active ? t('ws.applied') : t('ws.apply')}
                  </button>
                  <button
                    className="btn-quiet"
                    onClick={() => window.workspaces.updateProfile(p.id, current)}
                    title={t('ws.updateHint')}
                  >
                    <RefreshCw className="size-4" /> {t('ws.update')}
                  </button>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
