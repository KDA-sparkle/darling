import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bot, Plus, ShieldCheck, SkipForward, Trash2, Volume2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { TtsLocalVoice } from './TtsLocalVoice'
import { TtsPronunciation } from './TtsPronunciation'
import { cx } from '../lib/format'
import { Card, Field, Row, SectionTitle, Toggle } from './ui'
import { cleanProfile, type TtsGuild, type TtsMember, type TtsProfile, type TtsSession, type TtsState, type TtsVoice } from '@shared/ttsbot'
import { defaultCode, languageName, languageOf } from '@shared/ttsLanguages'

// The TTS settings, shared by the Bot TTS page and the Bot Hub cards.

const DOT = { live: 'bg-ok', connecting: 'bg-warn animate-pulse', offline: 'bg-faint' }
export const keyOf = (p: { botId: string; guildId: string }): string => `${p.botId}:${p.guildId}`

// ---------------------------------------------------------------- add a server
export function AddServer({
  s,
  onAdded,
  onCancel,
  onlyBot
}: {
  s: TtsState
  onAdded: (key: string) => void
  onCancel?: () => void
  /** Set on a Bot Hub card: the server is added for this bot, with no bot to pick. */
  onlyBot?: string
}): ReactNode {
  const { t, settings } = useApp()
  const [botId, setBotId] = useState(onlyBot ?? s.bots[0]?.id ?? '')
  const [guilds, setGuilds] = useState<TtsGuild[] | null>(null)
  const [guildId, setGuildId] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)

  useEffect(() => {
    if (!botId && s.bots[0]) setBotId(s.bots[0].id)
  }, [s.bots, botId])
  useEffect(() => {
    setGuilds(null)
    setGuildId('')
    let live = true
    if (botId) void window.ttsbot.listGuilds(botId).then((g) => live && setGuilds(g))
    return () => {
      live = false
    }
  }, [botId])

  const addBot = async (): Promise<void> => {
    setBusy(true)
    setBad(false)
    const r = await window.ttsbot.addBot('TTS', token)
    setBusy(false)
    if (r.ok && r.botId) {
      setToken('')
      setBotId(r.botId)
    } else setBad(true)
  }

  const free = (guilds ?? []).filter((g) => !s.profiles.some((p) => p.botId === botId && p.guildId === g.guildId))
  const add = async (): Promise<void> => {
    const g = free.find((x) => x.guildId === guildId)
    if (!g) return
    const profile = cleanProfile(
      { botId, guildId, guildName: g.guildName, textChannelId: g.channels[0]?.id ?? '' },
      settings.lang === 'en' ? 'g:en-US' : 'g:fr-FR'
    )
    await window.ttsbot.saveProfile(profile)
    onAdded(keyOf(profile))
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={t('tts.add.title')} hint={t('tts.add.hint')} />
      <div className={cx('grid grid-cols-1 gap-3', !onlyBot && 'sm:grid-cols-2')}>
        {!onlyBot && (
        <Field label={t('tts.bot')}>
          <select className="input" value={botId} onChange={(e) => setBotId(e.target.value)} disabled={!s.bots.length}>
            {!s.bots.length && <option value="">{t('tts.bot.none')}</option>}
            {s.bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
                {b.botName ? ` (@${b.botName})` : ''}
              </option>
            ))}
          </select>
        </Field>
        )}
        <Field label={t('tts.server')} hint={guilds && !free.length ? t('tts.server.none') : undefined}>
          <select className="input" value={guildId} onChange={(e) => setGuildId(e.target.value)} disabled={!free.length}>
            <option value="">{botId && !guilds ? t('tts.loading') : t('tts.server.pick')}</option>
            {free.map((g) => (
              <option key={g.guildId} value={g.guildId}>
                {g.guildName}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {!onlyBot && (
          <>
            <div className="min-w-[220px] flex-1">
              <Field label={t('tts.bot.token')}>
                <input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="MTA…" />
              </Field>
            </div>
            <button className="btn-quiet" disabled={busy || !token.trim()} onClick={addBot}>
              <Bot className="size-4" /> {t('tts.bot.add')}
            </button>
          </>
        )}
        <div className="ml-auto flex gap-2">
          {onCancel && (
            <button className="btn-ghost" onClick={onCancel}>
              {t('tts.cancel')}
            </button>
          )}
          <button className="btn-primary" disabled={!guildId} onClick={add}>
            <Plus className="size-4" /> {t('tts.add.button')}
          </button>
        </div>
      </div>
      {bad && <p className="text-[12px] text-danger">{t('tts.bot.invalid')}</p>}
    </Card>
  )
}

// ----------------------------------------------------------------------- voice
function VoiceCard({ p, voices, save }: { p: TtsProfile; voices: TtsVoice[]; save: (patch: Partial<TtsProfile>) => void }): ReactNode {
  const { t, settings } = useApp()
  const ui = settings.lang === 'en' ? 'en' : 'fr'
  const [speed, setSpeed] = useState(p.speed)
  const [volume, setVolume] = useState(p.volume)
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'fallback'>('idle')
  const audio = useRef<AudioContext | null>(null)
  useEffect(() => {
    setSpeed(p.speed)
    setVolume(p.volume)
    setState('idle')
  }, [p.botId, p.guildId])
  useEffect(() => () => void audio.current?.close(), [])

  const usable = voices.filter((v) => p.online || v.kind !== 'online')
  const current = voices.find((v) => v.id === p.voice)
  const lang = languageOf(current?.lang ?? (p.voice.startsWith('n:') ? 'fr-FR' : p.voice.slice(2)))
  const langs = [...new Set(usable.map((v) => languageOf(v.lang)))]
    .map((code) => ({ code, name: languageName(code, ui) }))
    .sort((a, b) => a.name.localeCompare(b.name, ui))
  const inLang = usable.filter((v) => languageOf(v.lang) === lang)

  const pickLang = (code: string): void => {
    const best = usable.find((v) => v.id === `g:${defaultCode(code)}`) ?? usable.find((v) => languageOf(v.lang) === code)
    if (best) save({ voice: best.id })
  }

  const listen = async (): Promise<void> => {
    setState('busy')
    const r = await window.ttsbot.preview({ voice: p.voice, speed, volume, online: p.online, text: t(lang === 'fr' ? 'tts.sample.fr' : 'tts.sample.en') })
    if (!r.ok || !r.wav) return setState('failed')
    void audio.current?.close()
    const ctx = (audio.current = new AudioContext())
    const buffer = await ctx.decodeAudioData(new Uint8Array(r.wav).buffer)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    source.start()
    setState(r.fallback ? 'fallback' : 'idle')
  }

  const slider = (label: string, value: number, min: number, max: number, set: (v: number) => void, done: () => void, shown: string): ReactNode => (
    <Field label={`${label} · ${shown}`}>
      <input
        type="range"
        className="range-accent w-full"
        min={min}
        max={max}
        step={0.05}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
        onPointerUp={done}
        onKeyUp={done}
      />
    </Field>
  )

  return (
    <Card className="space-y-4">
      <SectionTitle title={t('tts.voice.title')} hint={t('tts.voice.hint')} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t('tts.voice.lang')}>
          <select className="input" value={lang} onChange={(e) => pickLang(e.target.value)}>
            {!langs.some((l) => l.code === lang) && <option value={lang}>{languageName(lang, ui)}</option>}
            {langs.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('tts.voice.voice')}>
          <select className="input" value={p.voice} onChange={(e) => save({ voice: e.target.value })}>
            {!inLang.some((v) => v.id === p.voice) && <option value={p.voice}>{current?.label ?? p.voice.slice(2)}</option>}
            {inLang.map((v) => (
              <option key={v.id} value={v.id}>
                {v.kind === 'online' ? `${languageName(v.lang, ui)} · ${t('tts.voice.online')}` : `${v.label} · ${t(v.kind === 'neural' ? 'tts.voice.neural' : 'tts.voice.local')}`}
              </option>
            ))}
          </select>
        </Field>
        {slider(t('tts.speed'), speed, 0.75, 1.75, setSpeed, () => save({ speed }), `×${speed.toFixed(2)}`)}
        {slider(t('tts.volume'), volume, 0, 1.5, setVolume, () => save({ volume }), `${Math.round(volume * 100)} %`)}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-quiet" disabled={state === 'busy'} onClick={listen}>
          <Volume2 className="size-4" /> {state === 'busy' ? t('tts.loading') : t('tts.listen')}
        </button>
        {state === 'failed' && <span className="text-[12px] text-danger">{t('tts.listen.failed')}</span>}
        {state === 'fallback' && <span className="text-[12px] text-warn">{t('tts.listen.fallback')}</span>}
      </div>
      <div className="divide-y divide-line/[0.06] border-t border-line/[0.06]">
        <Row label={t('tts.sayName')} hint={t('tts.sayName.hint')}>
          <Toggle on={p.sayName} onChange={(v) => save({ sayName: v })} label={t('tts.sayName')} />
        </Row>
        <Row label={t('tts.online')} hint={t('tts.online.hint')}>
          <Toggle on={p.online} onChange={(v) => save({ online: v })} label={t('tts.online')} />
        </Row>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------- followed members
function Followed({ p, save }: { p: TtsProfile; save: (patch: Partial<TtsProfile>) => void }): ReactNode {
  const { t } = useApp()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<TtsMember[] | null>(null)
  useEffect(() => {
    setQuery('')
    setFound(null)
  }, [p.botId, p.guildId])

  const search = async (): Promise<void> => {
    if (query.trim()) setFound(await window.ttsbot.searchMembers(p.botId, p.guildId, query))
  }
  const face = (m: TtsMember): ReactNode =>
    m.avatar ? (
      <img src={m.avatar} alt="" className="size-6 shrink-0 rounded-full" />
    ) : (
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
        {(m.name || '?').slice(0, 1).toUpperCase()}
      </span>
    )

  return (
    <Card className="space-y-3">
      <Row label={t('tts.follow')} hint={t('tts.follow.hint')}>
        <Toggle on={p.follow} onChange={(v) => save({ follow: v })} label={t('tts.follow')} />
      </Row>
      {p.follow && (
        <>
          <div className="flex flex-wrap gap-2">
            {p.followed.map((m) => (
              <span key={m.id} className="panel flex max-w-full items-center gap-2 py-1 pl-1.5 pr-1">
                {face(m)}
                <span className="truncate text-[12.5px] text-ink">{m.name || m.id}</span>
                <button
                  className="btn-ghost !p-1 hover:!text-danger"
                  title={t('tts.follow.remove')}
                  onClick={() => save({ followed: p.followed.filter((x) => x.id !== m.id) })}
                >
                  <X className="size-3.5" />
                </button>
              </span>
            ))}
            {!p.followed.length && <span className="text-[12px] text-faint">{t('tts.follow.none')}</span>}
          </div>
          <div className="flex gap-2">
            <input
              className="input min-w-0 flex-1"
              value={query}
              placeholder={t('tts.follow.search')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void search()}
            />
            <button className="btn-quiet shrink-0" disabled={!query.trim()} onClick={search}>
              {t('tts.follow.find')}
            </button>
          </div>
          {found && !found.length && <p className="text-[12px] text-warn">{t('tts.follow.nothing')}</p>}
          {found?.map((m) => (
            <div key={m.id} className="panel flex items-center gap-2.5 p-2">
              {face(m)}
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">{m.name}</span>
              <button
                className="btn-quiet !py-1"
                disabled={p.followed.some((x) => x.id === m.id)}
                onClick={() => save({ followed: [...p.followed, m] })}
              >
                <Plus className="size-4" /> {t('tts.follow.add')}
              </button>
            </div>
          ))}
          <p className="text-[11.5px] leading-relaxed text-faint">{t('tts.follow.intent')}</p>
        </>
      )}
    </Card>
  )
}

// ------------------------------------------------------------------------ live
function Live({ p, session, link }: { p: TtsProfile; session: TtsSession | undefined; link: keyof typeof DOT }): ReactNode {
  const { t } = useApp()
  const act = (a: 'skip' | 'clear' | 'stop' | 'leave'): void => void window.ttsbot.control(p.botId, p.guildId, a)
  const status = session
    ? `${session.connected ? t('tts.live.in') : t('tts.live.joining')} ${session.channelName}`
    : link === 'live'
      ? t('tts.live.ready')
      : link === 'connecting'
        ? t('tts.live.connecting')
        : t('tts.live.off')

  return (
    <Card className="space-y-3">
      <SectionTitle title={t('tts.live.title')} />
      <div className="flex items-center gap-2.5">
        <span className={cx('size-2.5 shrink-0 rounded-full', DOT[link])} />
        <span className="min-w-0 truncate text-[13px] text-ink">{status}</span>
      </div>
      {session?.speaking && (
        <div className="rounded-xl border border-accent/30 bg-accent/10 p-3">
          <div className="text-[11px] font-semibold text-accent">
            {t('tts.live.now')} · {session.speaking.name}
          </div>
          <div className="mt-0.5 break-words text-[12.5px] text-ink">{session.speaking.text}</div>
        </div>
      )}
      {session && (
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
            {t('tts.live.queue')} · {session.queue.length}
          </div>
          <ol className="mt-1.5 max-h-48 space-y-1 overflow-y-auto">
            {session.queue.map((q) => (
              <li key={q.id} className="flex gap-2 text-[12px]">
                <span className="shrink-0 font-medium text-ink">{q.name}</span>
                <span className="min-w-0 truncate text-muted">{q.text}</span>
              </li>
            ))}
            {!session.queue.length && <li className="text-[12px] text-faint">{t('tts.live.empty')}</li>}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-quiet" disabled={!session.speaking} onClick={() => act('skip')}>
              <SkipForward className="size-4" /> {t('tts.live.skip')}
            </button>
            <button className="btn-ghost" disabled={!session.queue.length} onClick={() => act('clear')}>
              {t('tts.live.clear')}
            </button>
            <button className="btn-ghost" disabled={!session.speaking} onClick={() => act('stop')}>
              {t('tts.live.stop')}
            </button>
            <button className="btn-ghost hover:!text-danger" onClick={() => act('leave')}>
              {t('tts.live.leave')}
            </button>
          </div>
        </div>
      )}
    </Card>
  )
}

// -------------------------------------------------------------------- shared
export function useTts(): { s: TtsState | null; setS: (s: TtsState) => void; voices: TtsVoice[] } {
  const [s, setS] = useState<TtsState | null>(null)
  const [voices, setVoices] = useState<TtsVoice[]>([])
  useEffect(() => {
    void window.ttsbot.getState().then(setS)
    const load = (): void => void window.ttsbot.listVoices().then(setVoices)
    load()
    // A voice downloaded or deleted changes the list; progress alone does not.
    let installed = ''
    const offLocal = window.ttsvoice.onEvent((engines) => {
      const now = engines.map((e) => e.status).join()
      if (now !== installed) load()
      installed = now
    })
    const off = window.ttsbot.onEvent(setS)
    return () => {
      off()
      offLocal()
    }
  }, [])
  return { s, setS, voices }
}

export function TtsRequirements(): ReactNode {
  const { t } = useApp()
  return (
    <div className="panel flex items-start gap-3 p-4">
      <ShieldCheck className="mt-0.5 size-5 shrink-0 text-ok" />
      <ul className="min-w-0 space-y-1 text-[12.5px] leading-relaxed text-muted">
        <li>{t('tts.req.intent')}</li>
        <li>{t('tts.req.rights')}</li>
        <li>{t('tts.req.privacy')}</li>
      </ul>
    </div>
  )
}

export function ProfileTabs({
  s,
  profiles,
  p,
  onPick,
  onAdd
}: {
  s: TtsState
  profiles: TtsProfile[]
  p: TtsProfile | undefined
  onPick: (key: string) => void
  onAdd: () => void
}): ReactNode {
  const { t } = useApp()
  return (
    <div className="flex flex-wrap items-center gap-2" role="tablist">
      {profiles.map((x) => (
        <button
          key={keyOf(x)}
          role="tab"
          aria-selected={p === x}
          onClick={() => onPick(keyOf(x))}
          className={cx(
            'flex min-h-10 max-w-full items-center gap-2 rounded-xl border px-3.5 text-[12.5px] font-semibold',
            p === x ? 'border-accent/60 bg-accent/15 text-ink' : 'border-line/15 text-muted hover:text-ink'
          )}
        >
          <span className={cx('size-2 shrink-0 rounded-full', x.enabled && s.running ? 'bg-ok' : 'bg-faint')} />
          <span className="truncate">{x.guildName}</span>
          <span className="truncate text-[11px] font-normal text-faint">{s.bots.find((b) => b.id === x.botId)?.label}</span>
        </button>
      ))}
      <button className="btn-quiet" onClick={onAdd}>
        <Plus className="size-4" /> {t('tts.add.short')}
      </button>
    </div>
  )
}

/** The settings of one bot on one server, with what is going on and what is wrong. */
export function TtsProfilePanel({
  s,
  p,
  voices,
  onState,
  split
}: {
  s: TtsState
  p: TtsProfile
  voices: TtsVoice[]
  onState: (s: TtsState) => void
  /** Two columns on a wide window: the page has the room, a hub card does not. */
  split?: boolean
}): ReactNode {
  const { t } = useApp()
  const [channels, setChannels] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    setChannels([])
    let live = true
    if (p) {
      void window.ttsbot.listGuilds(p.botId).then((g) => live && setChannels(g.find((x) => x.guildId === p.guildId)?.channels ?? []))
    }
    return () => {
      live = false
    }
  }, [p?.botId, p?.guildId])

  const save = (patch: Partial<TtsProfile>): void => {
    if (p) void window.ttsbot.saveProfile({ ...p, ...patch }).then(onState)
  }
  const source = (k: keyof TtsProfile['sources']): ReactNode => (
    <Row label={t(`tts.src.${k}`)} hint={t(`tts.src.${k}.hint`)}>
      <Toggle on={!!p?.sources[k]} onChange={(v) => p && save({ sources: { ...p.sources, [k]: v } })} label={t(`tts.src.${k}`)} />
    </Row>
  )
  const bot = s.bots.find((b) => b.id === p?.botId)
  const session = s.sessions.find((x) => p && keyOf(x) === keyOf(p))
  const journal = s.problems.filter((x) => p && x.botId === p.botId && (x.guildId === p.guildId || !x.guildId)).sort((a, b) => b.at - a.at)
  const needsContent = journal.some((x) => x.code === 'intents')

  return (
    <div className={cx('grid grid-cols-1 items-start gap-5', split && 'xl:grid-cols-[minmax(0,1fr)_340px]')}>
      <div className={cx('min-w-0 space-y-5', split && 'xl:col-start-2 xl:row-start-1')}>
        <Live p={p} session={session} link={s.running && p.enabled ? (bot?.link ?? 'offline') : 'offline'} />
        {!!journal.length && (
          <Card className="space-y-2">
            <SectionTitle title={t('tts.journal')} />
            {journal.slice(0, 8).map((x) => (
              <div key={`${x.code}${x.detail ?? ''}`} className="flex gap-2 text-[12px] leading-relaxed">
                <span className="shrink-0 tabular-nums text-faint">{new Date(x.at).toLocaleTimeString().slice(0, 5)}</span>
                <span className="min-w-0 text-warn">
                  {t(`tts.problem.${x.code}`)}
                  {x.detail ? ` (${x.detail})` : ''}
                </span>
              </div>
            ))}
          </Card>
        )}
      </div>

      <div className={cx('min-w-0 space-y-5', split && 'xl:col-start-1 xl:row-start-1')}>
        <Card className="space-y-2">
          <SectionTitle title={t('tts.read.title')} hint={t('tts.read.hint')} />
          <Row label={t('tts.enabled')} hint={p.guildName}>
            <Toggle on={p.enabled} onChange={(v) => save({ enabled: v })} label={t('tts.enabled')} />
          </Row>
          <div className="divide-y divide-line/[0.06] border-t border-line/[0.06]">
            {source('channel')}
            {p.sources.channel && (
              <div className="py-3">
                <Field label={t('tts.channel')}>
                  <select className="input" value={p.textChannelId} onChange={(e) => save({ textChannelId: e.target.value })}>
                    <option value="">{t('tts.channel.pick')}</option>
                    {!channels.some((c) => c.id === p.textChannelId) && p.textChannelId && <option value={p.textChannelId}>{p.textChannelId}</option>}
                    {channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        # {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
            {source('voiceChat')}
            {source('command')}
            <Row label={t('tts.joinAuthor')} hint={t('tts.joinAuthor.hint')}>
              <Toggle on={p.joinAuthor} onChange={(v) => save({ joinAuthor: v })} label={t('tts.joinAuthor')} />
            </Row>
            <Row label={t('tts.announce')} hint={t('tts.announce.hint')}>
              <Toggle on={p.announce} onChange={(v) => save({ announce: v })} label={t('tts.announce')} />
            </Row>
          </div>
          <p className="rounded-lg bg-base/50 p-3 text-[11.5px] leading-relaxed text-muted">{t('tts.commands')}</p>
        </Card>
        <Followed p={p} save={save} />
        <VoiceCard p={p} voices={voices} save={save} />
        <TtsLocalVoice p={p} save={save} />
        <TtsPronunciation p={p} words={s.words[p.botId] ?? []} onState={onState} />
        <button
          className="btn-ghost hover:!text-danger"
          onClick={() => void window.ttsbot.removeProfile(p.botId, p.guildId).then(onState)}
        >
          <Trash2 className="size-4" /> {t('tts.remove')}
        </button>
      </div>
    </div>
  )
}
