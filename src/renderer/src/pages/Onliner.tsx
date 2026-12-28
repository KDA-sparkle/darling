import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Image as ImageIcon,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  UserRound,
  Users
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, Field, PageHeader, SectionTitle } from '../components/ui'
import type { OnActivityType, OnLink, OnProfile, OnPronouns, OnState, OnStatus } from '@shared/onliner'

const LINK_COLOR: Record<OnLink, string> = {
  online: 'bg-ok',
  connecting: 'bg-warn animate-pulse',
  offline: 'bg-faint',
  error: 'bg-danger'
}

const STATUSES: OnStatus[] = ['online', 'idle', 'dnd', 'invisible']
const ACTIVITY_TYPES: OnActivityType[] = ['PLAYING', 'LISTENING', 'WATCHING', 'COMPETING', 'STREAMING']
const PRONOUNS: OnPronouns[] = ['', 'he/him', 'she/her', 'they/them', 'random']

// ----------------------------------------------------------------- accounts
function AccountsCard({ s, refresh }: { s: OnState; refresh: () => void }): ReactNode {
  const { t } = useApp()
  const [tokens, setTokens] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const add = async (): Promise<void> => {
    if (!tokens.trim()) return
    const r = await window.onliner.addTokens(tokens)
    setMsg(t('on.added', { n: r.added }))
    setTokens('')
    refresh()
    setTimeout(() => setMsg(null), 4000)
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={t('on.accounts.title')} hint={t('on.accounts.count', { n: s.count })} />
      {s.accounts.length === 0 ? (
        <p className="text-[12.5px] text-faint">{t('on.accounts.none')}</p>
      ) : (
        <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
          {s.accounts.map((a) => (
            <div key={a.id} className="panel flex items-center gap-3 p-2.5">
              {a.avatar ? (
                <img src={a.avatar} alt="" className="size-7 rounded-full" />
              ) : (
                <span className="grid size-7 place-items-center rounded-full bg-accent/15 text-accent">
                  <UserRound className="size-4" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-ink">
                  {a.tag ?? t('on.accounts.pending')}
                </div>
                {a.error && <div className="truncate text-[11px] text-danger">{a.error}</div>}
                {a.unreadable && <div className="text-[11px] text-danger">{t('secret.reenterEntry')}</div>}
              </div>
              <span className={cx('size-2.5 shrink-0 rounded-full', LINK_COLOR[a.link])} title={a.link} />
              <button
                className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                title={t('on.accounts.remove')}
                onClick={() => window.onliner.removeAccount(a.id).then(refresh)}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2.5 border-t border-line/[0.06] pt-4">
        <Field label={t('on.accounts.add')} hint={t('on.accounts.addHint')}>
          <textarea
            className="input min-h-[88px] resize-y font-mono text-[11.5px]"
            value={tokens}
            onChange={(e) => setTokens(e.target.value)}
            placeholder={'MTA...\nMTA...'}
          />
        </Field>
        <div className="flex items-center justify-between gap-3">
          {msg && <span className="text-[11.5px] text-muted">{msg}</span>}
          <button className="btn-primary ml-auto" disabled={!tokens.trim()} onClick={add}>
            {t('on.accounts.addBtn')}
          </button>
        </div>
      </div>
    </Card>
  )
}

// ----------------------------------------------------------------- profile
function ProfileCard({ s, refresh }: { s: OnState; refresh: () => void }): ReactNode {
  const { t } = useApp()
  const [p, setP] = useState<OnProfile>(s.profile)
  const [saved, setSaved] = useState(false)

  // Keep in sync if another event updates the profile (e.g. avatar pick).
  useEffect(() => setP(s.profile), [s.profile])

  const upd = (patch: Partial<OnProfile>): void => setP((prev) => ({ ...prev, ...patch }))
  const save = async (): Promise<void> => {
    await window.onliner.setProfile(p)
    setSaved(true)
    refresh()
    setTimeout(() => setSaved(false), 2500)
  }
  const pickAvatars = async (): Promise<void> => {
    await window.onliner.pickAvatars()
    refresh()
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={t('on.profile.title')} hint={t('on.profile.hint')} />

      <Field label={t('on.profile.names')} hint={t('on.profile.lineHint')}>
        <textarea
          className="input min-h-[64px] resize-y text-[12px]"
          value={p.names}
          onChange={(e) => upd({ names: e.target.value })}
        />
      </Field>
      <Field label={t('on.profile.bios')} hint={t('on.profile.lineHint')}>
        <textarea
          className="input min-h-[64px] resize-y text-[12px]"
          value={p.bios}
          onChange={(e) => upd({ bios: e.target.value })}
        />
      </Field>
      <Field label={t('on.profile.activities')} hint={t('on.profile.lineHint')}>
        <textarea
          className="input min-h-[64px] resize-y text-[12px]"
          value={p.activities}
          onChange={(e) => upd({ activities: e.target.value })}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('on.profile.status')}>
          <select className="input" value={p.status} onChange={(e) => upd({ status: e.target.value as OnStatus })}>
            {STATUSES.map((v) => (
              <option key={v} value={v}>
                {t(`on.status.${v}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('on.profile.activityType')}>
          <select
            className="input"
            value={p.activityType}
            onChange={(e) => upd({ activityType: e.target.value as OnActivityType })}
          >
            {ACTIVITY_TYPES.map((v) => (
              <option key={v} value={v}>
                {t(`on.act.${v}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('on.profile.pronouns')}>
          <select
            className="input"
            value={p.pronouns}
            onChange={(e) => upd({ pronouns: e.target.value as OnPronouns })}
          >
            {PRONOUNS.map((v) => (
              <option key={v || 'none'} value={v}>
                {v === '' ? t('on.pronouns.none') : v === 'random' ? t('on.pronouns.random') : v}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="flex items-center justify-between gap-3">
        <button className="btn-quiet" onClick={pickAvatars}>
          <ImageIcon className="size-4" /> {t('on.profile.avatars', { n: p.avatarPaths.length })}
        </button>
        <div className="flex items-center gap-3">
          {saved && <span className="text-[11.5px] text-ok">{t('on.profile.saved')}</span>}
          <button className="btn-primary" onClick={save}>
            {t('on.profile.save')}
          </button>
        </div>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ page
export function Onliner(): ReactNode {
  const { t } = useApp()
  const [s, setS] = useState<OnState | null>(null)
  const logRef = useRef<HTMLDivElement | null>(null)

  const refresh = (): void => {
    window.onliner.getState().then(setS)
  }
  useEffect(() => {
    refresh()
    const off = window.onliner.onEvent(setS)
    return off
  }, [])
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s?.logs.length])

  if (!s) return null
  const onlineCount = s.accounts.filter((a) => a.link === 'online').length

  return (
    <div className="space-y-6">
      <PageHeader icon={<Users className="size-6" />} title={t('mod.onliner.name')} subtitle={t('mod.onliner.desc')} />

      <div className="panel flex items-start gap-3 border border-danger/30 p-4">
        <ShieldAlert className="mt-0.5 size-5 shrink-0 text-danger" />
        <p className="text-[12.5px] leading-relaxed text-muted">{t('on.warn')}</p>
      </div>
      {!s.encryptionOk && (
        <div className="panel border border-danger/30 p-4 text-[12.5px] text-danger">{t('on.encWarn')}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <AccountsCard s={s} refresh={refresh} />
        <ProfileCard s={s} refresh={refresh} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="space-y-4">
          <SectionTitle
            title={t('on.control.title')}
            hint={t('on.control.online', { n: onlineCount, total: s.count })}
          />
          <div className="flex flex-wrap items-center gap-2">
            {s.running ? (
              <button className="btn-ghost" onClick={() => window.onliner.stop()}>
                <Square className="size-4" /> {t('on.stop')}
              </button>
            ) : (
              <button className="btn-primary" disabled={s.count === 0} onClick={() => window.onliner.start()}>
                <Play className="size-4" /> {t('on.start')}
              </button>
            )}
            <button className="btn-quiet" disabled={!s.running} onClick={() => window.onliner.applyAll()}>
              <RefreshCw className="size-4" /> {t('on.applyAll')}
            </button>
            <button className="btn-quiet ml-auto" onClick={() => window.onliner.clearLogs()}>
              {t('on.clearLogs')}
            </button>
          </div>
          <p className="text-[11.5px] leading-relaxed text-faint">{t('on.control.note')}</p>
        </Card>

        <ConsoleBox title={t('on.console')} heightClass="h-[48vh]" scrollRef={logRef}>
          {s.logs.map((l, i) => (
            <div
              key={i}
              className={cx(
                l.level === 'error'
                  ? 'text-danger'
                  : l.level === 'warn'
                    ? 'text-warn'
                    : l.level === 'love'
                      ? 'text-accent'
                      : l.level === 'ok'
                        ? 'text-ok'
                        : 'text-muted'
              )}
            >
              {l.tag ? `[${l.tag}] ` : ''}
              {l.text}
            </div>
          ))}
        </ConsoleBox>
      </div>
    </div>
  )
}
