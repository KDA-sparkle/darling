// Bot identity + presence editor for a single vault bot: username, avatar,
// banner, Discord status, activity and the guild list. Shared by the Twitch
// Notif page and the Bot Hub so the bot's status can be customized from either.
// Presence only shows on Discord while the bot is kept online (Twitch "keep
// online" toggle), since that is what holds the gateway connection.
import { useEffect, useState, type ReactNode } from 'react'
import { Check, Image as ImageIcon, LogOut, Server } from 'lucide-react'
import { useApp } from '../lib/store'
import { Field, Segmented } from './ui'
import { TW_ACTIVITY_TYPES, type TwBot, type TwBotActivityType, type TwBotGuild, type TwBotStatus } from '@shared/twitch'

export function BotCustomize({ b, refresh }: { b: TwBot; refresh: () => void }): ReactNode {
  const { t, settings } = useApp()
  const lang = settings.lang
  const [name, setName] = useState(b.botName ?? '')
  const [status, setStatus] = useState<TwBotStatus>(b.status)
  const [actType, setActType] = useState<TwBotActivityType>(b.activityType)
  const [actText, setActText] = useState(b.activityText)
  const [actUrl, setActUrl] = useState(b.activityUrl)
  const [guilds, setGuilds] = useState<TwBotGuild[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    setName(b.botName ?? '')
    setStatus(b.status)
    setActType(b.activityType)
    setActText(b.activityText)
    setActUrl(b.activityUrl)
  }, [b.id, b.botName, b.status, b.activityType, b.activityText, b.activityUrl])

  const savePresence = (patch: Partial<{ status: TwBotStatus; activityType: TwBotActivityType; activityText: string; activityUrl: string }>): void => {
    void window.twitch
      .setBotPresence(b.id, {
        status: patch.status ?? status,
        activityType: patch.activityType ?? actType,
        activityText: patch.activityText ?? actText,
        activityUrl: patch.activityUrl ?? actUrl
      })
      .then(refresh)
  }

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>): Promise<void> => {
    setBusy(key)
    setMsg(null)
    try {
      const r = await fn()
      if (!r.ok && r.error !== 'cancelled') setMsg(t('tw.cust.failed') + (r.error ? ` (${r.error})` : ''))
      else if (r.ok) setMsg(t('tw.cust.done'))
      refresh()
    } finally {
      setBusy(null)
    }
  }

  const loadGuilds = async (): Promise<void> => {
    setBusy('guilds')
    try {
      setGuilds(await window.twitch.listBotGuilds(b.id))
    } finally {
      setBusy(null)
    }
  }

  const streaming = actType === 'STREAMING'

  return (
    <div className="space-y-4 border-t border-line/[0.06] bg-black/20 p-4">
      {/* identity */}
      <div className="flex items-end gap-2">
        <Field label={t('tw.cust.username')}>
          <input className="input" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
        </Field>
        <button
          className="btn-quiet mb-[1px] shrink-0"
          disabled={busy === 'name' || name.trim() === (b.botName ?? '')}
          onClick={() => run('name', () => window.twitch.setBotUsername(b.id, name))}
        >
          <Check className="size-4" /> {t('tw.cust.save')}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-quiet" disabled={busy === 'avatar'} onClick={() => run('avatar', () => window.twitch.setBotAvatar(b.id))}>
          <ImageIcon className="size-4" /> {t('tw.cust.avatar')}
        </button>
        <button className="btn-quiet" disabled={busy === 'banner'} onClick={() => run('banner', () => window.twitch.setBotBanner(b.id))}>
          <ImageIcon className="size-4" /> {t('tw.cust.banner')}
        </button>
        {msg && <span className="self-center text-[11.5px] text-muted">{msg}</span>}
      </div>

      {/* presence */}
      <Field label={t('tw.cust.status')} hint={t('tw.cust.statusHint')}>
        <Segmented<TwBotStatus>
          value={status}
          onChange={(v) => {
            setStatus(v)
            savePresence({ status: v })
          }}
          options={[
            { value: 'online', label: t('pr.status.online') },
            { value: 'idle', label: t('pr.status.idle') },
            { value: 'dnd', label: t('pr.status.dnd') },
            { value: 'invisible', label: t('pr.status.invisible') }
          ]}
        />
      </Field>
      <Field label={t('tw.cust.activity')}>
        <Segmented<TwBotActivityType>
          value={actType}
          onChange={(v) => {
            setActType(v)
            savePresence({ activityType: v })
          }}
          options={TW_ACTIVITY_TYPES.map((o) => ({ value: o.value, label: lang === 'en' ? o.en : o.fr }))}
        />
      </Field>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          className="input"
          value={actText}
          maxLength={128}
          placeholder={t('tw.cust.activityText')}
          onChange={(e) => setActText(e.target.value)}
          onBlur={() => savePresence({})}
        />
        {streaming && (
          <input
            className="input"
            value={actUrl}
            placeholder="https://www.twitch.tv/kda_sythra"
            onChange={(e) => setActUrl(e.target.value)}
            onBlur={() => savePresence({})}
          />
        )}
      </div>

      {/* guilds */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] font-medium text-ink">{t('tw.cust.guilds')}</span>
          <button className="btn-ghost !px-2 !py-1 text-[11px]" disabled={busy === 'guilds'} onClick={loadGuilds}>
            <Server className="size-3.5" /> {guilds ? t('tw.cust.reload') : t('tw.cust.load')}
          </button>
        </div>
        {guilds && guilds.length === 0 && <p className="text-[11.5px] text-faint">{t('tw.cust.noGuilds')}</p>}
        {guilds && guilds.length > 0 && (
          <div className="max-h-52 space-y-1 overflow-y-auto">
            {guilds.map((g) => (
              <div key={g.id} className="flex items-center gap-2 rounded-md bg-black/25 px-2 py-1.5">
                {g.icon ? (
                  <img src={g.icon} alt="" className="size-5 rounded" />
                ) : (
                  <span className="grid size-5 place-items-center rounded bg-accent/15 text-[9px] text-accent">
                    {g.name.slice(0, 1)}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{g.name}</span>
                {g.owner ? (
                  <span className="text-[10px] text-amber-400" title={t('tw.cust.owner')}>
                    👑
                  </span>
                ) : (
                  <button
                    className="btn-ghost !px-1.5 !py-1 text-[10px] hover:!text-danger"
                    title={t('tw.cust.leave')}
                    onClick={() =>
                      void window.twitch.leaveBotGuild(b.id, g.id).then(() => {
                        setGuilds((prev) => (prev ? prev.filter((x) => x.id !== g.id) : prev))
                      })
                    }
                  >
                    <LogOut className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
