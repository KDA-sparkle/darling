import {
  CapacitorBarcodeScanner,
  CapacitorBarcodeScannerAndroidScanningLibrary,
  CapacitorBarcodeScannerTypeHint
} from '@capacitor/barcode-scanner'
import { Capacitor } from '@capacitor/core'
import {
  LINK_SVM_CHANNEL_LISTS,
  LINK_SVM_CHANNELS,
  LINK_SVM_NUMBER_RANGE,
  LINK_SVM_NUMBERS,
  LINK_SVM_ROLE_LISTS,
  LINK_SVM_ROLES,
  LINK_SVM_TEXTS,
  LINK_SVM_TOGGLES,
  LINK_SVM_VOICE,
  LINK_TW_ACTIVITY,
  LINK_TW_STATUS,
  type LinkBot,
  type LinkFeature,
  type LinkPairing,
  type LinkSbAccount,
  type LinkSbFeature,
  type LinkSchedJob,
  type LinkSchedAccount,
  type LinkSchedDraft,
  type LinkAbAccount,
  type LinkAbTask,
  type LinkSvmBot,
  type LinkSvmChannel,
  type LinkSvmChannelList,
  type LinkSvmDetail,
  type LinkSvmNumber,
  type LinkSvmOption,
  type LinkSvmRole,
  type LinkSvmRoleList,
  type LinkSvmText,
  type LinkActivity,
  type LinkSbSettings,
  type LinkSvmToggle,
  type LinkSvmVoice,
  type LinkTwActivity,
  type LinkTwBot,
  type LinkTwStatus
} from '@shared/link'
import type { SbSettingField } from '@shared/selfbot'
import { App as CapApp } from '@capacitor/app'
import secretGif from './assets/secret.gif'
import secret500k from './assets/secret500k.jpg'
import {
  ArrowDownToLine,
  Bot,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Home,
  Play,
  Trash2,
  Lock,
  Send,
  ShieldCheck,
  LogOut,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Unplug,
  UserRound,
  X,
  Zap
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { SVM_COMMAND_GROUPS } from '@shared/servermod'
import {
  botKey,
  sbKey,
  svmBadwordsKey,
  svmChKey,
  svmKey,
  svmModeKey,
  svmNumKey,
  svmPrefixKey,
  sbSetKey,
  svmRoleKey,
  svmTextKey,
  twKeepKey,
  twNameKey,
  twPresenceKey,
  type CmdResult,
  type LinkView
} from './link/client'
import { parsePairing } from './link/pairing'
import { ago, lang, moduleName, svmFieldLabel, svmNumberLabel, svmToggleLabel, t, twActivityLabel, twStatusLabel } from './text'
import { checkForUpdate, installUpdate, type UpdateInfo } from './update'
import { useLink } from './useLink'

export function App(): ReactNode {
  return (
    <>
      <UpdateBanner />
      <Screens />
    </>
  )
}

function UpdateBanner(): ReactNode {
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'permission' | 'error'>('idle')
  useEffect(() => {
    void checkForUpdate().then(setUpdate)
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void checkForUpdate().then((u) => u && setUpdate(u))
    })
    return () => void sub.then((h) => h.remove())
  }, [])
  if (!update) return null
  const go = async (): Promise<void> => {
    setState('busy')
    try {
      setState((await installUpdate(update)) === 'permission' ? 'permission' : 'idle')
    } catch {
      setState('error')
    }
  }
  return (
    <div className="update">
      <div className="grow">
        <div className="item-title">{t('updateTitle', { v: update.version })}</div>
        <div className="muted small">
          {state === 'permission' ? t('updatePermission') : state === 'error' ? t('updateError') : t('updateBody')}
        </div>
      </div>
      <button className="btn primary" disabled={state === 'busy'} onClick={() => void go()}>
        <ArrowDownToLine size={16} className={state === 'busy' ? 'spin' : undefined} /> {t('updateAction')}
      </button>
    </div>
  )
}

function Screens(): ReactNode {
  const link = useLink()
  const { phase } = link
  if (phase.kind === 'loading') return <main className="screen center" />
  if (phase.kind === 'unpaired') return <PairScreen onPair={link.pair} />
  if (phase.view.status === 'revoked')
    return (
      <main className="screen center">
        <Unplug className="hero-icon" />
        <h1>{t('revokedTitle')}</h1>
        <p className="muted">{t('revokedBody')}</p>
        <button className="btn primary" onClick={() => void link.forget()}>
          {t('repair')}
        </button>
      </main>
    )
  return <Dashboard view={phase.view} link={link} />
}

// ------------------------------------------------------------------ pairing
function PairScreen({ onPair }: { onPair: (p: LinkPairing) => Promise<void> }): ReactNode {
  const [pasting, setPasting] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const tryCode = (raw: string): void => {
    const r = parsePairing(raw)
    if (r.ok) void onPair(r.pairing)
    else setError(r.error === 'version' ? t('badVersion') : t('badCode'))
  }
  // Dev server only: ?pair=1 links the fake PC without scanning.
  useEffect(() => {
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('pair'))
      void fetch('/dev/payload').then((r) => r.text()).then(tryCode)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const scan = async (): Promise<void> => {
    setError(null)
    try {
      const r = await CapacitorBarcodeScanner.scanBarcode({
        hint: CapacitorBarcodeScannerTypeHint.QR_CODE,
        scanInstructions: t('pairStep2'),
        android: { scanningLibrary: CapacitorBarcodeScannerAndroidScanningLibrary.MLKIT }
      })
      if (r.ScanResult) tryCode(r.ScanResult)
    } catch {
      setError(t('scanFailed'))
    }
  }

  return (
    <main className="screen pair">
      <header className="brand">
        <span className="mark">D</span>
        <div>
          <div className="brand-name">Darling Remote</div>
          <div className="muted small">{t('appTagline')}</div>
        </div>
      </header>

      <section className="panel">
        <h1>{t('pairTitle')}</h1>
        <ol className="steps">
          <li>{t('pairStep1')}</li>
          <li>{t('pairStep2')}</li>
        </ol>
        {pasting ? (
          <div className="stack">
            <textarea
              className="input"
              rows={5}
              autoFocus
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              placeholder={t('pasteHint')}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setError(null)
              }}
            />
            <div className="row">
              <button className="btn ghost" onClick={() => setPasting(false)}>
                {t('cancel')}
              </button>
              <button className="btn primary grow" disabled={!text.trim()} onClick={() => tryCode(text)}>
                {t('pair')}
              </button>
            </div>
          </div>
        ) : (
          <div className="stack">
            {/* The native camera scanner only exists in the installed app; in a
                browser / PWA the pairing code is pasted (copied from the PC). */}
            {Capacitor.isNativePlatform() && (
              <button className="btn primary" onClick={() => void scan()}>
                <QrCode size={18} /> {t('scan')}
              </button>
            )}
            <button className={Capacitor.isNativePlatform() ? 'btn ghost' : 'btn primary'} onClick={() => setPasting(true)}>
              <ClipboardPaste size={18} /> {t('paste')}
            </button>
          </div>
        )}
        {error && <p className="form-error">{error}</p>}
      </section>

      <p className="privacy">
        <Lock size={14} /> {t('privacy')}
      </p>
    </main>
  )
}

// ---------------------------------------------------------------- dashboard
type Tab = 'home' | 'selfbot' | 'bots' | 'sched'

function Dashboard({ view, link }: { view: LinkView; link: ReturnType<typeof useLink> }): ReactNode {
  const [tab, setTab] = useState<Tab>('home')
  const [menu, setMenu] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [spinning, setSpinning] = useState(false)
  const [, tickClock] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tickClock((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(id)
  }, [toast])

  const online = view.status === 'online'
  const snap = view.snapshot
  const report = (r: CmdResult): void => {
    if (!r.ok) setToast(r.error === 'refused' ? t('refused', { detail: r.detail ?? '?' }) : t(r.error))
  }
  const toggle = async (f: LinkFeature): Promise<void> => report(await link.setFeature(f.id, !f.enabled))
  const toggleSb = async (id: string, accountId: string | null, on: boolean): Promise<void> =>
    report(await link.setSbFeature(id, accountId, on))
  const toggleBot = async (b: LinkBot): Promise<void> => report(await link.setBotEnabled(b.id, !b.enabled))
  const toggleSvm = async (botId: string, guildId: string, key: LinkSvmToggle, on: boolean): Promise<void> =>
    report(await link.setSvmToggle(botId, guildId, key, on))
  const svmNumber = async (botId: string, guildId: string, key: LinkSvmNumber, value: number): Promise<void> =>
    report(await link.setSvmNumber(botId, guildId, key, value))
  const svmMode = async (botId: string, guildId: string, value: 'invite' | 'all'): Promise<void> =>
    report(await link.setSvmMode(botId, guildId, value))
  const svmPrefix = async (botId: string, guildId: string, value: string): Promise<void> =>
    report(await link.setSvmPrefix(botId, guildId, value))
  const svmFocus = (botId: string | null, guildId: string | null): void => void link.setSvmFocus(botId, guildId)
  const svmChannel = async (botId: string, guildId: string, key: LinkSvmChannel | LinkSvmVoice, value: string | null): Promise<void> =>
    report(await link.setSvmChannel(botId, guildId, key, value))
  const svmChannelList = async (botId: string, guildId: string, key: LinkSvmChannelList, channelId: string, on: boolean): Promise<void> =>
    report(await link.setSvmChannelList(botId, guildId, key, channelId, on))
  const svmRole = async (botId: string, guildId: string, key: LinkSvmRole, value: string | null): Promise<void> =>
    report(await link.setSvmRole(botId, guildId, key, value))
  const svmRoleList = async (botId: string, guildId: string, key: LinkSvmRoleList, roleId: string, on: boolean): Promise<void> =>
    report(await link.setSvmRoleList(botId, guildId, key, roleId, on))
  const svmBadwords = async (botId: string, guildId: string, words: string[]): Promise<void> =>
    report(await link.setSvmBadwords(botId, guildId, words))
  const svmText = async (botId: string, guildId: string, key: LinkSvmText, value: string): Promise<void> =>
    report(await link.setSvmText(botId, guildId, key, value))
  // The console awaits the host's ack and surfaces its error inline, so it does
  // not go through report() (which only flashes a toast on failure).
  const svmRunCommand = async (botId: string, guildId: string, channelId: string, text: string): Promise<{ ok: boolean; detail?: string }> => {
    const r = await link.svmRunCommand(botId, guildId, channelId, text)
    return r.ok ? { ok: true } : { ok: false, detail: r.detail ?? r.error }
  }
  const twPresence = async (
    botId: string,
    p: { status: LinkTwStatus; activityType: LinkTwActivity; activityText: string; activityUrl: string }
  ): Promise<void> => report(await link.setTwPresence(botId, p))
  const twUsername = async (botId: string, name: string): Promise<void> => report(await link.setTwUsername(botId, name))
  const twKeep = async (on: boolean): Promise<void> => report(await link.setTwKeepOnline(on))
  const sbFocus = (id: string | null, accountId: string | null): void => void link.setSbFocus(id, accountId)
  const sbSetting = async (id: string, accountId: string, key: string, value: string | number | boolean | string[]): Promise<void> =>
    report(await link.setSbSetting(id, accountId, key, value))
  const sbListItem = async (id: string, accountId: string, key: string, op: 'add' | 'remove', item: string): Promise<void> =>
    report(await link.setSbListItem(id, accountId, key, op, item))
  const schSave = async (job: LinkSchedDraft): Promise<boolean> => {
    const r = await link.schSave(job)
    report(r)
    return r.ok
  }
  const schToggle = async (id: string, on: boolean): Promise<void> => report(await link.schToggle(id, on))
  const schRemove = async (id: string): Promise<void> => report(await link.schRemove(id))
  const schRunNow = async (id: string): Promise<void> => report(await link.schRunNow(id))
  const abInterval = async (accountId: string, taskId: string, minutes: number): Promise<void> =>
    report(await link.abInterval(accountId, taskId, minutes))
  const abToggle = async (accountId: string, taskId: string, on: boolean): Promise<void> =>
    report(await link.abToggle(accountId, taskId, on))
  const abRunNow = async (accountId: string, taskId: string): Promise<void> => report(await link.abRunNow(accountId, taskId))
  const abRemove = async (accountId: string, taskId: string): Promise<void> => report(await link.abRemove(accountId, taskId))
  const refresh = async (): Promise<void> => {
    setSpinning(true)
    await link.refresh()
    setSpinning(false)
  }

  return (
    <main className="screen app">
      <header className="top">
        <div>
          <div className={`status ${view.status}`}>
            <span className="dot" />
            {t(view.status === 'online' ? 'online' : view.status === 'offline' ? 'offline' : 'connecting')}
          </div>
          {view.lastSeenAt && !online && <div className="muted small">{t('lastSeen', { time: ago(view.lastSeenAt) })}</div>}
        </div>
        <div className="row tight">
          <button className="icon-btn" aria-label={t('refresh')} onClick={() => void refresh()}>
            <RefreshCw size={18} className={spinning ? 'spin' : undefined} />
          </button>
          <button className="icon-btn" aria-label={t('settings')} onClick={() => setMenu((m) => !m)}>
            <Settings2 size={18} />
          </button>
        </div>
      </header>

      {menu && (
        <div className="panel menu">
          <button
            className="btn danger-ghost"
            onClick={() => {
              if (confirm(t('forgetConfirm'))) void link.forget()
            }}
          >
            <LogOut size={16} /> {t('forget')}
          </button>
          <div className="muted small">{t('version', { v: __APP_VERSION__ })}</div>
        </div>
      )}

      {view.networkError && <div className="banner">{t('netError')}</div>}
      {!view.networkError && view.status === 'offline' && <div className="banner">{t('offlineHint')}</div>}

      <div className="tab-view" key={tab}>
      {tab === 'home' && <HomeTab snap={snap} status={view.status} onGo={setTab} />}

      {tab === 'selfbot' && (
        <>
          <Section title={t('modules')}>
            {snap && snap.features.length === 0 && <p className="muted empty">{t('noModules')}</p>}
            {snap?.features.map((f) => (
              <FeatureRow key={f.id} f={f} busy={view.busy.includes(f.id)} disabled={!online} onToggle={() => void toggle(f)} />
            ))}
          </Section>
          {snap && snap.sbFeatures && snap.sbFeatures.length > 0 && (
            <Section title={t('selfbot')}>
              {snap.sbFeatures.map((f) => (
                <SbFeatureRow
                  key={f.id}
                  f={f}
                  busy={view.busy}
                  disabled={!online}
                  settings={snap.sbSettings}
                  onToggle={toggleSb}
                  onSbFocus={sbFocus}
                  onSbSetting={sbSetting}
                  onSbListItem={sbListItem}
                />
              ))}
            </Section>
          )}
          {snap?.ab && snap.ab.some((a) => a.tasks.length > 0) && (
            <Section title={t('abTitle')}>
              {snap.ab
                .filter((a) => a.tasks.length > 0)
                .map((a) => (
                  <AbAccountBlock
                    key={a.accountId}
                    acct={a}
                    busy={view.busy}
                    disabled={!online}
                    onInterval={abInterval}
                    onToggle={abToggle}
                    onRunNow={abRunNow}
                    onRemove={abRemove}
                  />
                ))}
            </Section>
          )}
        </>
      )}

      {tab === 'bots' && (
        <>
          <Section title={t('bots')}>
            {snap && snap.bots.length === 0 && <p className="muted empty">{t('noBots')}</p>}
            {snap?.bots.map((b) => (
              <BotBlock
                key={b.id}
                b={b}
                svm={snap.svm?.find((s) => s.botId === b.id)}
                detail={snap.svmDetail}
                busy={view.busy}
                disabled={!online}
                onToggle={() => void toggleBot(b)}
                onSvm={toggleSvm}
                onSvmNumber={svmNumber}
                onSvmMode={svmMode}
                onSvmPrefix={svmPrefix}
                onSvmFocus={svmFocus}
                onSvmChannel={svmChannel}
                onSvmChannelList={svmChannelList}
                onSvmRole={svmRole}
                onSvmRoleList={svmRoleList}
                onSvmBadwords={svmBadwords}
                onSvmText={svmText}
                onSvmRunCommand={svmRunCommand}
              />
            ))}
          </Section>

          {snap && snap.twBots && snap.twBots.length > 0 && (
            <section>
              <h2 className="section-title">{t('twPresenceTitle')}</h2>
              <div className="panel list">
                <div className="item">
                  <div className="item-main">
                    <div className="item-title">{t('twKeepOnline')}</div>
                    <div className="muted small">{t('twKeepHint')}</div>
                  </div>
                  <SwitchBtn
                    on={!!snap.twKeepOnline}
                    busy={view.busy.includes(twKeepKey())}
                    disabled={!online}
                    label={t('twKeepOnline')}
                    onClick={() => void twKeep(!snap.twKeepOnline)}
                  />
                </div>
                {snap.twBots.map((b) => (
                  <TwBotCard
                    key={b.id}
                    b={b}
                    busy={view.busy}
                    disabled={!online}
                    onPresence={twPresence}
                    onUsername={twUsername}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {tab === 'sched' && (
        <SchedSection
          jobs={snap?.sched ?? []}
          accounts={snap?.schedAccounts ?? []}
          busy={view.busy}
          disabled={!online}
          onSave={schSave}
          onToggle={schToggle}
          onRemove={schRemove}
          onRunNow={schRunNow}
        />
      )}
      </div>

      {toast && <div className="toast">{toast}</div>}

      <TabBar tab={tab} onChange={setTab} />
    </main>
  )
}

// --------------------------------------------------------------------- home
/** Aggregate link status of a hub from its enabled members: live wins, then
 *  connecting, then error; nothing enabled reads as idle (offline). */
function hubStatus(items: { enabled: boolean; link: string }[]): string {
  const on = items.filter((i) => i.enabled)
  if (on.some((i) => i.link === 'live')) return 'live'
  if (on.some((i) => i.link === 'connecting')) return 'connecting'
  if (on.some((i) => i.link === 'error')) return 'error'
  return 'offline'
}

const RUNNING_MAX = 6
const ACTIVITY_MAX = 6

const ACT_KEY: Record<LinkActivity['event'], 'actOn' | 'actOff' | 'actLive' | 'actError' | 'actOffline'> = {
  on: 'actOn',
  off: 'actOff',
  live: 'actLive',
  error: 'actError',
  offline: 'actOffline'
}
/** Colour dot for an activity event, reusing the generic .dot.X classes. */
function activityDot(event: LinkActivity['event']): string {
  if (event === 'error') return 'error'
  if (event === 'off' || event === 'offline') return 'offline'
  return 'live'
}

function HomeTab({ snap, status, onGo }: { snap: LinkView['snapshot']; status: LinkView['status']; onGo: (t: Tab) => void }): ReactNode {
  const features = snap?.features ?? []
  const sb = snap?.sbFeatures ?? []
  const bots = snap?.bots ?? []
  const svm = snap?.svm ?? []
  const botsOn = bots.filter((b) => b.enabled).length
  const modsOn = features.filter((f) => f.enabled).length
  const sbOn = sb.filter((f) => f.enabled).length

  // Managed servers = guilds with the master gate on, across every managed bot.
  const svmGuilds = svm.flatMap((b) => b.guilds)
  const svmOn = svmGuilds.filter((g) => g.enabled).length
  // A managed server's live state follows the bot that runs it, not the guild.
  const svmStatus = hubStatus(
    svm.map((b) => ({
      enabled: b.guilds.some((g) => g.enabled),
      link: bots.find((x) => x.id === b.botId)?.link ?? 'offline'
    }))
  )

  // Everything currently live, newest kind first, for the "Running" glance.
  const running: { key: string; name: string; kind: string; link: string }[] = [
    ...bots.filter((b) => b.enabled).map((b) => ({ key: `b:${b.id}`, name: b.label, kind: t('kindBot'), link: b.link })),
    ...sb.filter((f) => f.enabled).map((f) => ({ key: `s:${f.id}`, name: moduleName(f.nameKey), kind: t('kindSelfbot'), link: f.link })),
    ...features.filter((f) => f.enabled).map((f) => ({ key: `m:${f.id}`, name: moduleName(f.nameKey), kind: t('kindModule'), link: f.link }))
  ]
  const shown = running.slice(0, RUNNING_MAX)
  const extra = running.length - shown.length

  const heroStatus = status === 'online' ? 'heroLinked' : status === 'offline' ? 'heroOffline' : 'heroConnecting'
  const skin = snap?.secretSkin ?? 'none'
  const skinPfp = skin === 's1b' ? secretGif : skin === 's500k' ? secret500k : null

  return (
    <>
      <section className={`hero${skinPfp ? ' hero-skin' : ''}`}>
        <div className="hero-glow" />
        <div className="hero-body">
          {skinPfp && <img className="hero-pfp" src={skinPfp} alt="" />}
          <span className="hero-tag">
            <Zap size={12} /> {t('heroTag')}
          </span>
          <h1 className="hero-hi">{t('heroHi')}</h1>
          <p className="hero-intro">{t('heroIntro')}</p>
          <span className={`hero-link ${status}`}>
            <span className="dot" /> {t(heroStatus)}
          </span>
        </div>
      </section>

      <section className="stats">
        <StatTile
          icon={<UserRound size={18} />}
          label={t('statSelfbot')}
          on={sbOn}
          total={sb.length}
          status={hubStatus(sb)}
          onClick={() => onGo('selfbot')}
        />
        <StatTile
          icon={<Settings2 size={18} />}
          label={t('statModules')}
          on={modsOn}
          total={features.length}
          status={hubStatus(features)}
          onClick={() => onGo('selfbot')}
        />
        <StatTile
          icon={<Bot size={18} />}
          label={t('statBots')}
          on={botsOn}
          total={bots.length}
          status={hubStatus(bots)}
          onClick={() => onGo('bots')}
        />
      </section>

      {svmGuilds.length > 0 && (
        <button className="panel hub-row" onClick={() => onGo('bots')}>
          <div className="stat-icon">
            <ShieldCheck size={18} />
          </div>
          <div className="item-main">
            <div className="item-title">{t('manageServers')}</div>
            <div className="muted small">{t('serversManaged', { n: svmOn })}</div>
          </div>
          <span className={`dot ${svmStatus}`} />
          <ChevronRight size={18} className="faint" />
        </button>
      )}

      <section>
        <h2 className="section-title">{t('runningNow')}</h2>
        <div className="panel list">
          {running.length === 0 ? (
            <p className="muted empty">{t('nothingRunning')}</p>
          ) : (
            <>
              {shown.map((r) => (
                <button className="item item-tap" key={r.key} onClick={() => onGo(r.key[0] === 'b' ? 'bots' : 'selfbot')}>
                  <div className="item-main">
                    <div className="item-title">{r.name}</div>
                    <div className="muted small">{r.kind}</div>
                  </div>
                  <span className={`pill ${r.link}`}>{linkLabel(r.link)}</span>
                </button>
              ))}
              {extra > 0 && <p className="muted empty">{t('moreRunning', { n: extra })}</p>}
            </>
          )}
        </div>
      </section>

      {snap?.recent && snap.recent.length > 0 && (
        <section>
          <h2 className="section-title">{t('activityTitle')}</h2>
          <div className="panel list">
            {snap.recent.slice(0, ACTIVITY_MAX).map((a) => (
              <button className="item item-tap" key={a.id} onClick={() => onGo(a.kind === 'bot' ? 'bots' : 'selfbot')}>
                <span className={`dot ${activityDot(a.event)}`} />
                <div className="item-main">
                  <div className="item-title">{a.nameKey ? moduleName(a.nameKey) : (a.label ?? '')}</div>
                  <div className="muted small">{t(ACT_KEY[a.event])}</div>
                </div>
                <span className="muted small">{ago(a.at)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <p className="privacy">
        <Lock size={14} /> {t('manageHint')}
      </p>
    </>
  )
}

function StatTile({
  icon,
  label,
  on,
  total,
  status,
  onClick
}: {
  icon: ReactNode
  label: string
  on: number
  total: number
  status?: string
  onClick: () => void
}): ReactNode {
  return (
    <button className="stat" onClick={onClick}>
      {status && <span className={`dot stat-dot ${status}`} />}
      <div className="stat-icon">{icon}</div>
      <div className="stat-num">
        {on}
        <span className="stat-total">/{total}</span>
      </div>
      <div className="stat-label">{label}</div>
      <div className="stat-sub">{status === 'offline' ? t('hubIdle') : t('active')}</div>
    </button>
  )
}

function TabBar({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }): ReactNode {
  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'home', label: t('tabHome'), icon: <Home size={20} /> },
    { id: 'selfbot', label: t('tabSelfbot'), icon: <UserRound size={20} /> },
    { id: 'bots', label: t('tabBots'), icon: <Bot size={20} /> },
    { id: 'sched', label: t('tabSched'), icon: <CalendarClock size={20} /> }
  ]
  return (
    <nav className="tabbar">
      {tabs.map((x) => (
        <button
          key={x.id}
          className={`tab${tab === x.id ? ' active' : ''}`}
          aria-current={tab === x.id}
          onClick={() => onChange(x.id)}
        >
          {x.icon}
          <span>{x.label}</span>
        </button>
      ))}
    </nav>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <section>
      <h2 className="section-title">{title}</h2>
      <div className="panel list">{children}</div>
    </section>
  )
}

// ---------------------------------------------------------------- scheduler
interface SchedDraft {
  id?: string
  type: 'message' | 'reminder'
  accountId: string
  target: 'channel' | 'user'
  channelId: string
  content: string
  kind: 'once' | 'daily' | 'interval'
  whenLocal: string
  time: string
  intervalMin: number
  enabled: boolean
}
function emptySchedDraft(accountId: string): SchedDraft {
  return {
    type: accountId ? 'message' : 'reminder',
    accountId,
    target: 'channel',
    channelId: '',
    content: '',
    kind: 'once',
    whenLocal: '',
    time: '09:00',
    intervalMin: 60,
    enabled: true
  }
}
function schedToLocal(ts: number): string {
  const d = new Date(ts - new Date().getTimezoneOffset() * 60000)
  return d.toISOString().slice(0, 16)
}
function draftFromJob(j: LinkSchedJob, keepId: boolean): SchedDraft {
  return {
    id: keepId ? j.id : undefined,
    type: j.type,
    accountId: j.accountId,
    target: j.target,
    channelId: j.channelId,
    content: j.content,
    kind: j.kind,
    whenLocal: keepId && j.when ? schedToLocal(j.when) : '',
    time: j.time ?? '09:00',
    intervalMin: j.intervalMin ?? 60,
    enabled: j.enabled
  }
}
function describeSched(j: LinkSchedJob): string {
  if (j.kind === 'once') return j.when ? new Date(j.when).toLocaleString() : '-'
  if (j.kind === 'daily') return j.time ?? '-'
  return j.intervalMin ? `~${j.intervalMin} min` : '-'
}

function SchedSection({
  jobs,
  accounts,
  busy,
  disabled,
  onSave,
  onToggle,
  onRemove,
  onRunNow
}: {
  jobs: LinkSchedJob[]
  accounts: LinkSchedAccount[]
  busy: string[]
  disabled: boolean
  onSave: (job: LinkSchedDraft) => Promise<boolean>
  onToggle: (id: string, on: boolean) => Promise<void>
  onRemove: (id: string) => Promise<void>
  onRunNow: (id: string) => Promise<void>
}): ReactNode {
  const [draft, setDraft] = useState<SchedDraft | null>(null)
  return (
    <section>
      <div className="sched-head">
        <h2 className="section-title">{t('schTitle')}</h2>
        {!draft && (
          <button className="btn primary small" disabled={disabled} onClick={() => setDraft(emptySchedDraft(accounts[0]?.id ?? ''))}>
            <Plus size={16} /> {t('schNew')}
          </button>
        )}
      </div>
      {draft && (
        <SchedForm
          draft={draft}
          accounts={accounts}
          disabled={disabled}
          onChange={setDraft}
          onCancel={() => setDraft(null)}
          onSubmit={async (payload) => {
            const ok = await onSave(payload)
            if (ok) setDraft(null)
          }}
        />
      )}
      <div className="panel list">
        {jobs.length === 0 && <p className="muted empty">{t('schEmpty')}</p>}
        {jobs.map((j) => (
          <div className="item" key={j.id}>
            <div className="item-main">
              <div className="item-title">
                {j.type === 'reminder' ? t('schReminder') : j.target === 'user' ? `DM ${j.channelId}` : `#${j.channelId}`}
              </div>
              <div className="muted small">
                {describeSched(j)}
                {j.type === 'message' ? ` · ${j.accountLabel}` : ''}
                {j.lastStatus === 'error' ? ` · ${t('schFailed')}` : ''}
              </div>
            </div>
            <div className="row tight">
              <button
                className="icon-btn"
                aria-label={t('schRunNow')}
                disabled={disabled || busy.includes(`sch-run-${j.id}`)}
                onClick={() => void onRunNow(j.id)}
              >
                <Play size={16} />
              </button>
              <button className="icon-btn" aria-label={t('schDuplicate')} disabled={disabled} onClick={() => setDraft(draftFromJob(j, false))}>
                <Copy size={16} />
              </button>
              <button
                className="icon-btn"
                aria-label={t('schRemove')}
                disabled={disabled || busy.includes(`sch-remove-${j.id}`)}
                onClick={() => void onRemove(j.id)}
              >
                <Trash2 size={16} />
              </button>
              <SwitchBtn
                on={j.enabled}
                busy={busy.includes(`sch-toggle-${j.id}`)}
                disabled={disabled}
                label={t('schEnabled')}
                onClick={() => void onToggle(j.id, !j.enabled)}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function SchedForm({
  draft,
  accounts,
  disabled,
  onChange,
  onCancel,
  onSubmit
}: {
  draft: SchedDraft
  accounts: LinkSchedAccount[]
  disabled: boolean
  onChange: (d: SchedDraft) => void
  onCancel: () => void
  onSubmit: (job: LinkSchedDraft) => Promise<void>
}): ReactNode {
  const [saving, setSaving] = useState(false)
  const reminder = draft.type === 'reminder'
  const idOk = /^\d{5,}$/.test(draft.channelId.trim())
  const canSave =
    (reminder || (!!draft.accountId && idOk)) &&
    draft.content.trim().length > 0 &&
    (draft.kind !== 'once' || !!draft.whenLocal) &&
    (draft.kind !== 'daily' || /^\d{2}:\d{2}$/.test(draft.time)) &&
    (draft.kind !== 'interval' || draft.intervalMin > 0)
  const submit = async (): Promise<void> => {
    setSaving(true)
    const payload: LinkSchedDraft = {
      id: draft.id,
      type: draft.type,
      accountId: reminder ? '' : draft.accountId,
      target: draft.target,
      channelId: reminder ? '' : draft.channelId.trim(),
      content: draft.content,
      kind: draft.kind,
      when: draft.kind === 'once' && draft.whenLocal ? new Date(draft.whenLocal).getTime() : null,
      time: draft.kind === 'daily' ? draft.time : null,
      intervalMin: draft.kind === 'interval' ? draft.intervalMin : null,
      enabled: draft.enabled
    }
    await onSubmit(payload)
    setSaving(false)
  }
  return (
    <div className="panel sched-form">
      {accounts.length > 0 && (
        <label className="field">
          <span>{t('schType')}</span>
          <select className="pick" value={draft.type} onChange={(e) => onChange({ ...draft, type: e.target.value as 'message' | 'reminder' })}>
            <option value="message">{t('schTypeMessage')}</option>
            <option value="reminder">{t('schTypeReminder')}</option>
          </select>
        </label>
      )}
      {!reminder && (
        <>
          <label className="field">
            <span>{t('schAccount')}</span>
            <select className="pick" value={draft.accountId} onChange={(e) => onChange({ ...draft, accountId: e.target.value })}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('schTarget')}</span>
            <select className="pick" value={draft.target} onChange={(e) => onChange({ ...draft, target: e.target.value as 'channel' | 'user' })}>
              <option value="channel">{t('schTargetChannel')}</option>
              <option value="user">{t('schTargetUser')}</option>
            </select>
          </label>
          <label className="field">
            <span>{draft.target === 'user' ? t('schUser') : t('schChannel')}</span>
            <input
              className="input"
              inputMode="numeric"
              value={draft.channelId}
              onChange={(e) => onChange({ ...draft, channelId: e.target.value })}
              placeholder="123456789012345678"
            />
          </label>
        </>
      )}
      <label className="field">
        <span>{reminder ? t('schReminderText') : t('schContent')}</span>
        <textarea className="input" rows={3} value={draft.content} onChange={(e) => onChange({ ...draft, content: e.target.value })} />
      </label>
      <label className="field">
        <span>{t('schKind')}</span>
        <select className="pick" value={draft.kind} onChange={(e) => onChange({ ...draft, kind: e.target.value as SchedDraft['kind'] })}>
          <option value="once">{t('schOnce')}</option>
          <option value="daily">{t('schDaily')}</option>
          <option value="interval">{t('schInterval')}</option>
        </select>
      </label>
      {draft.kind === 'once' && (
        <label className="field">
          <span>{t('schWhen')}</span>
          <input className="input" type="datetime-local" value={draft.whenLocal} onChange={(e) => onChange({ ...draft, whenLocal: e.target.value })} />
        </label>
      )}
      {draft.kind === 'daily' && (
        <label className="field">
          <span>{t('schTime')}</span>
          <input className="input" type="time" value={draft.time} onChange={(e) => onChange({ ...draft, time: e.target.value })} />
        </label>
      )}
      {draft.kind === 'interval' && (
        <label className="field">
          <span>{t('schEvery')}</span>
          <input
            className="input"
            type="number"
            min={1}
            value={draft.intervalMin}
            onChange={(e) => onChange({ ...draft, intervalMin: Math.max(1, parseInt(e.target.value, 10) || 1) })}
          />
        </label>
      )}
      <div className="row tight sched-actions">
        <button className="btn ghost grow" onClick={onCancel}>
          {t('schCancel')}
        </button>
        <button className="btn primary grow" disabled={!canSave || saving || disabled} onClick={() => void submit()}>
          {t('schSaveBtn')}
        </button>
      </div>
    </div>
  )
}

const LINK_TEXT = { live: 'linkLive', connecting: 'linkConnecting', error: 'linkError' } as const
const linkLabel = (link: string): string => t(LINK_TEXT[link as keyof typeof LINK_TEXT] ?? 'linkOffline')

function FeatureRow(props: { f: LinkFeature; busy: boolean; disabled: boolean; onToggle: () => void }): ReactNode {
  const { f, busy, disabled, onToggle } = props
  return (
    <div className="item">
      <div className="item-main">
        <div className="item-title">{moduleName(f.nameKey)}</div>
        <div className={`pill ${f.link}`}>{linkLabel(f.link)}</div>
      </div>
      <button
        role="switch"
        aria-checked={f.enabled}
        aria-label={moduleName(f.nameKey)}
        className={`switch${f.enabled ? ' on' : ''}${busy ? ' busy' : ''}`}
        disabled={disabled || busy}
        onClick={onToggle}
      >
        <span />
      </button>
    </div>
  )
}

function SwitchBtn(props: { on: boolean; busy: boolean; disabled: boolean; label: string; onClick: () => void }): ReactNode {
  const { on, busy, disabled, label, onClick } = props
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`switch${on ? ' on' : ''}${busy ? ' busy' : ''}`}
      disabled={disabled || busy}
      onClick={onClick}
    >
      <span />
    </button>
  )
}

interface SvmHandlers {
  onSvm: (botId: string, guildId: string, key: LinkSvmToggle, on: boolean) => void
  onSvmNumber: (botId: string, guildId: string, key: LinkSvmNumber, value: number) => void
  onSvmMode: (botId: string, guildId: string, value: 'invite' | 'all') => void
  onSvmPrefix: (botId: string, guildId: string, value: string) => void
  onSvmFocus: (botId: string | null, guildId: string | null) => void
  onSvmChannel: (botId: string, guildId: string, key: LinkSvmChannel | LinkSvmVoice, value: string | null) => void
  onSvmChannelList: (botId: string, guildId: string, key: LinkSvmChannelList, channelId: string, on: boolean) => void
  onSvmRole: (botId: string, guildId: string, key: LinkSvmRole, value: string | null) => void
  onSvmRoleList: (botId: string, guildId: string, key: LinkSvmRoleList, roleId: string, on: boolean) => void
  onSvmBadwords: (botId: string, guildId: string, words: string[]) => void
  onSvmText: (botId: string, guildId: string, key: LinkSvmText, value: string) => void
  onSvmRunCommand: (botId: string, guildId: string, channelId: string, text: string) => Promise<{ ok: boolean; detail?: string }>
}

function BotBlock(props: {
  b: LinkBot
  svm?: LinkSvmBot
  detail?: LinkSvmDetail
  busy: string[]
  disabled: boolean
  onToggle: () => void
} & SvmHandlers): ReactNode {
  const { b, svm, detail, busy, disabled, onToggle, ...h } = props
  const [open, setOpen] = useState(false)
  const guilds = svm?.guilds ?? []
  return (
    <>
      <div className="item">
        <div className="avatar">{b.label.slice(0, 1).toUpperCase()}</div>
        <div className="item-main">
          <div className="item-title">{b.label}</div>
          <div className="muted small">
            {t('servers', { n: b.guildCount })} · <span className={`pill ${b.link}`}>{linkLabel(b.link)}</span>
          </div>
        </div>
        <button
          className={`chev${open ? ' open' : ''}`}
          aria-label={t('gestion')}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <SlidersHorizontal size={16} />
          <ChevronDown size={15} />
        </button>
        <SwitchBtn on={b.enabled} busy={busy.includes(botKey(b.id))} disabled={disabled} label={b.label} onClick={onToggle} />
      </div>
      {open && (
        <div className="sub-block">
          <div className="sub-head">{t('manageServers')}</div>
          {guilds.length === 0 ? (
            <p className="muted empty">{t(b.enabled ? 'noServers' : 'noServersOnline')}</p>
          ) : (
            guilds.map((g) => (
              <GuildRow key={g.guildId} botId={b.id} g={g} detail={detail} busy={busy} disabled={disabled} {...h} />
            ))
          )}
        </div>
      )}
    </>
  )
}

function GuildRow(props: {
  botId: string
  g: LinkSvmBot['guilds'][number]
  detail?: LinkSvmDetail
  busy: string[]
  disabled: boolean
} & SvmHandlers): ReactNode {
  const { botId, g, detail, busy, disabled } = props
  const { onSvm, onSvmNumber, onSvmMode, onSvmPrefix, onSvmFocus } = props
  const { onSvmChannel, onSvmChannelList, onSvmRole, onSvmRoleList, onSvmBadwords, onSvmText, onSvmRunCommand } = props
  const [open, setOpen] = useState(false)
  const gid = g.guildId
  return (
    <>
      <button className={`guild${open ? ' open' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className={`dot ${g.enabled ? 'on' : 'off'}`} />
        <span className="guild-name">{g.name}</span>
        <ChevronDown size={16} className="guild-chev" />
      </button>
      {open && (
        <>
          <div className="svm-head">{t('svmSwitches')}</div>
          {LINK_SVM_TOGGLES.map((key) => (
            <div className="item sub" key={key}>
              <div className="item-main">
                <div className="item-title small">{svmToggleLabel(key)}</div>
              </div>
              <SwitchBtn
                on={g.toggles[key]}
                busy={busy.includes(svmKey(botId, gid, key))}
                disabled={disabled}
                label={svmToggleLabel(key)}
                onClick={() => onSvm(botId, gid, key, !g.toggles[key])}
              />
            </div>
          ))}

          {g.numbers && (
            <>
              <div className="svm-head">{t('svmSettings')}</div>
              {LINK_SVM_NUMBERS.map((key) => (
                <NumberStepper
                  key={key}
                  label={svmNumberLabel(key)}
                  value={g.numbers![key]}
                  range={LINK_SVM_NUMBER_RANGE[key]}
                  busy={busy.includes(svmNumKey(botId, gid, key))}
                  disabled={disabled}
                  onChange={(v) => onSvmNumber(botId, gid, key, v)}
                />
              ))}
              <div className="item sub">
                <div className="item-main">
                  <div className="item-title small">{t('antilinkScope')}</div>
                </div>
                <div className="seg">
                  {(['invite', 'all'] as const).map((m) => (
                    <button
                      key={m}
                      className={`seg-btn${(g.antilinkMode ?? 'invite') === m ? ' on' : ''}`}
                      disabled={disabled || busy.includes(svmModeKey(botId, gid))}
                      onClick={() => onSvmMode(botId, gid, m)}
                    >
                      {t(m === 'invite' ? 'antilinkInvite' : 'antilinkAll')}
                    </button>
                  ))}
                </div>
              </div>
              <PrefixRow
                value={g.prefix ?? '+'}
                busy={busy.includes(svmPrefixKey(botId, gid))}
                disabled={disabled}
                onSet={(v) => onSvmPrefix(botId, gid, v)}
              />
            </>
          )}

          <PickSection
            botId={botId}
            gid={gid}
            detail={detail}
            busy={busy}
            disabled={disabled}
            onFocus={onSvmFocus}
            onChannel={onSvmChannel}
            onChannelList={onSvmChannelList}
            onRole={onSvmRole}
            onRoleList={onSvmRoleList}
            onBadwords={onSvmBadwords}
            onText={onSvmText}
            onRunCommand={onSvmRunCommand}
          />
        </>
      )}
    </>
  )
}

// The channel/role/bad-word/text pickers for one server. Opening it "focuses"
// the server so the host attaches its pick lists to the snapshot; closing it
// (or collapsing the row) focuses null again, keeping the snapshot small.
function PickSection(props: {
  botId: string
  gid: string
  detail?: LinkSvmDetail
  busy: string[]
  disabled: boolean
  onFocus: (botId: string | null, guildId: string | null) => void
  onChannel: (botId: string, guildId: string, key: LinkSvmChannel | LinkSvmVoice, value: string | null) => void
  onChannelList: (botId: string, guildId: string, key: LinkSvmChannelList, channelId: string, on: boolean) => void
  onRole: (botId: string, guildId: string, key: LinkSvmRole, value: string | null) => void
  onRoleList: (botId: string, guildId: string, key: LinkSvmRoleList, roleId: string, on: boolean) => void
  onBadwords: (botId: string, guildId: string, words: string[]) => void
  onText: (botId: string, guildId: string, key: LinkSvmText, value: string) => void
  onRunCommand: (botId: string, guildId: string, channelId: string, text: string) => Promise<{ ok: boolean; detail?: string }>
}): ReactNode {
  const { botId, gid, detail, busy, disabled } = props
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    props.onFocus(botId, gid)
    return () => props.onFocus(null, null)
    // onFocus identity changes each render; we only react to open/bot/guild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, botId, gid])

  const mine = detail && detail.botId === botId && detail.guildId === gid
  const anyBusy = (prefix: string): boolean => busy.some((k) => k.startsWith(prefix))

  return (
    <>
      <button className={`guild sub-pick${open ? ' open' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="guild-name small">{t('svmPickers')}</span>
        <ChevronDown size={15} className="guild-chev" />
      </button>
      {open && !mine && <p className="muted empty">{t('pickLoading')}</p>}
      {open && mine && (
        <>
          <div className="svm-head">{t('svmChannelsHead')}</div>
          {LINK_SVM_CHANNELS.map((key) => (
            <PickSelect
              key={key}
              label={svmFieldLabel(key)}
              value={detail!.channelSel[key]}
              options={detail!.channels}
              busy={busy.includes(svmChKey(botId, gid, key))}
              disabled={disabled}
              onChange={(v) => props.onChannel(botId, gid, key, v)}
            />
          ))}
          {LINK_SVM_VOICE.map((key) => (
            <PickSelect
              key={key}
              label={svmFieldLabel(key)}
              value={detail!.voiceSel[key]}
              options={detail!.voiceChannels}
              busy={busy.includes(svmChKey(botId, gid, key))}
              disabled={disabled}
              onChange={(v) => props.onChannel(botId, gid, key, v)}
            />
          ))}
          {LINK_SVM_CHANNEL_LISTS.map((key) => (
            <PickMulti
              key={key}
              label={svmFieldLabel(key)}
              selected={detail!.channelLists[key]}
              options={detail!.channels}
              busy={disabled || anyBusy(`svmcl:${botId}:${gid}:${key}:`)}
              onToggle={(id, on) => props.onChannelList(botId, gid, key, id, on)}
            />
          ))}

          <div className="svm-head">{t('svmRolesHead')}</div>
          {LINK_SVM_ROLES.map((key) => (
            <PickSelect
              key={key}
              label={svmFieldLabel(key)}
              value={detail!.roleSel[key]}
              options={detail!.roles}
              busy={busy.includes(svmRoleKey(botId, gid, key))}
              disabled={disabled}
              onChange={(v) => props.onRole(botId, gid, key, v)}
            />
          ))}
          {LINK_SVM_ROLE_LISTS.map((key) => (
            <PickMulti
              key={key}
              label={svmFieldLabel(key)}
              selected={detail!.roleLists[key]}
              options={detail!.roles}
              busy={disabled || anyBusy(`svmrl:${botId}:${gid}:${key}:`)}
              onToggle={(id, on) => props.onRoleList(botId, gid, key, id, on)}
            />
          ))}

          <div className="svm-head">{t('svmBadwordsHead')}</div>
          <BadwordEditor
            words={detail!.badwords}
            busy={busy.includes(svmBadwordsKey(botId, gid))}
            disabled={disabled}
            onSet={(w) => props.onBadwords(botId, gid, w)}
          />

          <div className="svm-head">{t('svmTextsHead')}</div>
          {LINK_SVM_TEXTS.map((key) => (
            <TextField
              key={key}
              label={svmFieldLabel(key)}
              value={detail!.texts[key]}
              busy={busy.includes(svmTextKey(botId, gid, key))}
              disabled={disabled}
              onSet={(v) => props.onText(botId, gid, key, v)}
            />
          ))}

          <div className="svm-head">{t('svmConsoleHead')}</div>
          <SvmConsole
            channels={detail!.channels}
            disabled={disabled}
            onRun={(channelId, text) => props.onRunCommand(botId, gid, channelId, text)}
          />
        </>
      )}
    </>
  )
}

// Mobile command console: pick a channel, run any bot command, see ok/error.
function SvmConsole(props: {
  channels: LinkSvmOption[]
  disabled: boolean
  onRun: (channelId: string, text: string) => Promise<{ ok: boolean; detail?: string }>
}): ReactNode {
  const { channels, disabled, onRun } = props
  const [channelId, setChannelId] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [refOpen, setRefOpen] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    if (!channelId && channels.length) setChannelId(channels[0].id)
  }, [channels, channelId])

  const groups = useMemo(() => {
    const needle = q.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const match = (s: string): boolean => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(needle)
    if (!needle) return SVM_COMMAND_GROUPS
    return SVM_COMMAND_GROUPS.map((g) => ({ title: g.title, commands: g.commands.filter((c) => match(c) || match(g.title)) })).filter((g) => g.commands.length)
  }, [q])

  const run = async (): Promise<void> => {
    const cmd = text.trim()
    if (!cmd || busy) return
    if (!channelId) {
      setMsg({ ok: false, text: t('svmConsolePick') })
      return
    }
    setBusy(true)
    setMsg(null)
    const r = await onRun(channelId, cmd)
    setMsg(r.ok ? { ok: true, text: t('svmConsoleOk') } : { ok: false, text: r.detail ?? '…' })
    if (r.ok) setText('')
    setBusy(false)
  }

  return (
    <div className="svm-console">
      <p className="muted small">{t('svmConsoleHint')}</p>
      <select className="pick" value={channelId} disabled={disabled} onChange={(e) => setChannelId(e.target.value)}>
        <option value="">{t('pickNone')}</option>
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <div className="console-row">
        <input
          className="prefix-input console-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('svmConsolePh')}
        />
        <button className="btn-run" disabled={disabled || busy} onClick={() => void run()}>
          <Send size={15} /> {t('svmConsoleRun')}
        </button>
      </div>
      {msg && <p className={msg.ok ? 'ok small' : 'err small'}>{msg.text}</p>}
      <button className="guild sub-pick" aria-expanded={refOpen} onClick={() => setRefOpen((o) => !o)}>
        <span className="guild-name small">{t('svmConsoleAll')}</span>
        <ChevronDown size={15} className="guild-chev" />
      </button>
      {refOpen && (
        <>
          <input className="prefix-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('svmConsoleSearch')} />
          <div className="cmd-ref">
            {groups.map((g) => (
              <div key={g.title} className="cmd-group">
                <div className="svm-head">{g.title}</div>
                <div className="cmd-chips">
                  {g.commands.map((c) => (
                    <button
                      key={c}
                      className="cmd-chip"
                      onClick={() => {
                        setText(c.replace(/\s*[<[].*$/, '').trim())
                        setRefOpen(false)
                      }}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function PickSelect(props: {
  label: string
  value: string | null
  options: LinkSvmOption[]
  busy: boolean
  disabled: boolean
  onChange: (value: string | null) => void
}): ReactNode {
  const { label, value, options, busy, disabled, onChange } = props
  return (
    <div className="item sub">
      <div className="item-main">
        <div className="item-title small">{label}</div>
      </div>
      <select className="pick" value={value ?? ''} disabled={disabled || busy} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{t('pickNone')}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  )
}

function PickMulti(props: {
  label: string
  selected: string[]
  options: LinkSvmOption[]
  busy: boolean
  onToggle: (id: string, on: boolean) => void
}): ReactNode {
  const { label, selected, options, busy, onToggle } = props
  const byId = new Map(options.map((o) => [o.id, o.name]))
  const avail = options.filter((o) => !selected.includes(o.id))
  return (
    <div className="pick-multi">
      <div className="pick-label">{label}</div>
      <div className="chips">
        {selected.length === 0 && <span className="muted small">{t('pickEmpty')}</span>}
        {selected.map((id) => (
          <button key={id} className="chip" disabled={busy} onClick={() => onToggle(id, false)}>
            {byId.get(id) ?? id} <X size={12} />
          </button>
        ))}
      </div>
      <select
        className="pick"
        value=""
        disabled={busy || avail.length === 0}
        onChange={(e) => {
          if (e.target.value) onToggle(e.target.value, true)
        }}
      >
        <option value="">{t('pickAdd')}</option>
        {avail.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  )
}

function BadwordEditor(props: { words: string[]; busy: boolean; disabled: boolean; onSet: (words: string[]) => void }): ReactNode {
  const { words, busy, disabled, onSet } = props
  const [val, setVal] = useState('')
  const add = (): void => {
    const w = val.trim()
    setVal('')
    if (w && !words.includes(w)) onSet([...words, w])
  }
  return (
    <div className="pick-multi">
      <div className="chips">
        {words.length === 0 && <span className="muted small">{t('pickEmpty')}</span>}
        {words.map((w) => (
          <button key={w} className="chip" disabled={disabled || busy} onClick={() => onSet(words.filter((x) => x !== w))}>
            {w} <X size={12} />
          </button>
        ))}
      </div>
      <div className="row tight">
        <input
          className="input grow"
          value={val}
          maxLength={60}
          placeholder={t('svmBadwordAdd')}
          disabled={disabled || busy}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add()
          }}
        />
        <button className="btn ghost" disabled={disabled || busy || !val.trim()} onClick={add}>
          {t('pickAddBtn')}
        </button>
      </div>
    </div>
  )
}

function TextField(props: { label: string; value: string; busy: boolean; disabled: boolean; onSet: (value: string) => void }): ReactNode {
  const { label, value, busy, disabled, onSet } = props
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div className="pick-multi">
      <div className="pick-label">{label}</div>
      <textarea
        className="input"
        rows={2}
        value={v}
        maxLength={500}
        disabled={disabled || busy}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          if (v !== value) onSet(v)
        }}
      />
    </div>
  )
}

function NumberStepper(props: {
  label: string
  value: number
  range: { min: number; max: number; step: number }
  busy: boolean
  disabled: boolean
  onChange: (value: number) => void
}): ReactNode {
  const { label, value, range, busy, disabled, onChange } = props
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const set = (next: number): void => {
    const c = Math.min(range.max, Math.max(range.min, next))
    if (c === v) return
    setV(c)
    onChange(c)
  }
  const off = disabled || busy
  return (
    <div className="item sub">
      <div className="item-main">
        <div className="item-title small">{label}</div>
      </div>
      <div className="stepper">
        <button className="step-btn" aria-label="-" disabled={off || v <= range.min} onClick={() => set(v - range.step)}>
          <Minus size={15} />
        </button>
        <span className="step-val">{v}</span>
        <button className="step-btn" aria-label="+" disabled={off || v >= range.max} onClick={() => set(v + range.step)}>
          <Plus size={15} />
        </button>
      </div>
    </div>
  )
}

function PrefixRow(props: { value: string; busy: boolean; disabled: boolean; onSet: (value: string) => void }): ReactNode {
  const { value, busy, disabled, onSet } = props
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const commit = (): void => {
    const trimmed = v.trim()
    if (!trimmed || trimmed === value) {
      setV(value)
      return
    }
    onSet(trimmed)
  }
  return (
    <div className="item sub">
      <div className="item-main">
        <div className="item-title small">{t('prefixLabel')}</div>
      </div>
      <input
        className="prefix-input"
        value={v}
        maxLength={8}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        disabled={disabled || busy}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
    </div>
  )
}

function TwBotCard(props: {
  b: LinkTwBot
  busy: string[]
  disabled: boolean
  onPresence: (botId: string, p: { status: LinkTwStatus; activityType: LinkTwActivity; activityText: string; activityUrl: string }) => void
  onUsername: (botId: string, name: string) => void
}): ReactNode {
  const { b, busy, disabled, onPresence, onUsername } = props
  const [name, setName] = useState(b.botName ?? '')
  const [text, setText] = useState(b.activityText)
  const [url, setUrl] = useState(b.activityUrl)
  useEffect(() => setName(b.botName ?? ''), [b.botName])
  useEffect(() => setText(b.activityText), [b.activityText])
  useEffect(() => setUrl(b.activityUrl), [b.activityUrl])
  const pBusy = busy.includes(twPresenceKey(b.id))
  const nBusy = busy.includes(twNameKey(b.id))
  const apply = (patch: Partial<{ status: LinkTwStatus; activityType: LinkTwActivity; activityText: string; activityUrl: string }>): void =>
    onPresence(b.id, {
      status: patch.status ?? b.status,
      activityType: patch.activityType ?? b.activityType,
      activityText: patch.activityText ?? text,
      activityUrl: patch.activityUrl ?? url
    })
  const streaming = b.activityType === 'STREAMING'
  const nameChanged = name.trim().length >= 2 && name.trim() !== (b.botName ?? '')
  return (
    <div className="tw-card">
      <div className="tw-head">
        <div className="avatar">{(b.botName ?? b.label).slice(0, 1).toUpperCase()}</div>
        <div className="item-main">
          <div className="item-title">{b.botName ?? b.label}</div>
          <div className={`pill ${b.online ? 'live' : 'offline'}`}>{t(b.online ? 'twOnline' : 'twOffline')}</div>
        </div>
      </div>
      <div className="row tight">
        <input
          className="input grow"
          value={name}
          maxLength={32}
          disabled={disabled || nBusy}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn ghost" disabled={disabled || nBusy || !nameChanged} onClick={() => onUsername(b.id, name.trim())}>
          {t('twSaveName')}
        </button>
      </div>
      <div className="pick-label">{t('twStatus')}</div>
      <div className="seg-wrap">
        {LINK_TW_STATUS.map((s) => (
          <button key={s} className={`seg-btn${b.status === s ? ' on' : ''}`} disabled={disabled || pBusy} onClick={() => apply({ status: s })}>
            {twStatusLabel(s)}
          </button>
        ))}
      </div>
      <div className="pick-label">{t('twActivity')}</div>
      <div className="seg-wrap">
        {LINK_TW_ACTIVITY.map((a) => (
          <button
            key={a}
            className={`seg-btn${b.activityType === a ? ' on' : ''}`}
            disabled={disabled || pBusy}
            onClick={() => apply({ activityType: a })}
          >
            {twActivityLabel(a)}
          </button>
        ))}
      </div>
      <input
        className="input"
        value={text}
        maxLength={128}
        placeholder={t('twActivityText')}
        disabled={disabled || pBusy}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text !== b.activityText) apply({})
        }}
      />
      {streaming && (
        <input
          className="input"
          value={url}
          placeholder="https://twitch.tv/…"
          disabled={disabled || pBusy}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => {
            if (url !== b.activityUrl) apply({})
          }}
        />
      )}
    </div>
  )
}

// --------------------------------------------------------------- auto-bump
function AbAccountBlock(props: {
  acct: LinkAbAccount
  busy: string[]
  disabled: boolean
  onInterval: (accountId: string, taskId: string, minutes: number) => void
  onToggle: (accountId: string, taskId: string, on: boolean) => void
  onRunNow: (accountId: string, taskId: string) => void
  onRemove: (accountId: string, taskId: string) => void
}): ReactNode {
  const { acct, busy, disabled, onInterval, onToggle, onRunNow, onRemove } = props
  // The host reports AbLink ('online'); the mobile dot vocabulary uses 'live'.
  const dot = acct.link === 'online' ? 'live' : acct.link
  return (
    <div className="ab-acct">
      <div className="ab-acct-head">
        <span className={`dot ${dot}`} />
        <span className="item-title small">{acct.label}</span>
      </div>
      {acct.tasks.map((task) => (
        <AbTaskRow
          key={task.id}
          accountId={acct.accountId}
          task={task}
          busy={busy}
          disabled={disabled}
          onInterval={onInterval}
          onToggle={onToggle}
          onRunNow={onRunNow}
          onRemove={onRemove}
        />
      ))}
    </div>
  )
}

function AbTaskRow(props: {
  accountId: string
  task: LinkAbTask
  busy: string[]
  disabled: boolean
  onInterval: (accountId: string, taskId: string, minutes: number) => void
  onToggle: (accountId: string, taskId: string, on: boolean) => void
  onRunNow: (accountId: string, taskId: string) => void
  onRemove: (accountId: string, taskId: string) => void
}): ReactNode {
  const { accountId, task, busy, disabled, onInterval, onToggle, onRunNow, onRemove } = props
  const [mins, setMins] = useState(task.intervalMinutes)
  useEffect(() => setMins(task.intervalMinutes), [task.intervalMinutes])
  const changed = mins !== task.intervalMinutes
  const where = [task.channelName, task.guildName].filter(Boolean).join(' • ')
  const sub = [task.botName, task.command].filter(Boolean).join(' ')
  return (
    <div className="ab-task">
      <div className="ab-task-head">
        <div className="item-main">
          <div className="item-title small">{task.name || task.command || t('abTask')}</div>
          {where && <div className="muted small">{where}</div>}
          {sub && <div className="muted small">{sub}</div>}
        </div>
        <SwitchBtn
          on={task.enabled}
          busy={busy.includes(`ab-tog-${task.id}`)}
          disabled={disabled}
          label={t('abEnabled')}
          onClick={() => onToggle(accountId, task.id, !task.enabled)}
        />
      </div>
      <NumberStepper
        label={t('abEvery')}
        value={mins}
        range={{ min: 1, max: 1440, step: 5 }}
        busy={busy.includes(`ab-int-${task.id}`)}
        disabled={disabled}
        onChange={(v) => setMins(v)}
      />
      <div className="ab-task-actions">
        {changed && (
          <button
            className="btn primary small"
            disabled={disabled || busy.includes(`ab-int-${task.id}`)}
            onClick={() => onInterval(accountId, task.id, mins)}
          >
            {t('abApply')}
          </button>
        )}
        <button
          className="btn ghost small"
          disabled={disabled || busy.includes(`ab-run-${task.id}`)}
          onClick={() => onRunNow(accountId, task.id)}
        >
          <Play size={15} /> {t('abRunNow')}
        </button>
        <button
          className="btn danger-ghost small"
          disabled={disabled || busy.includes(`ab-rm-${task.id}`)}
          onClick={() => {
            if (confirm(t('abRemoveConfirm'))) onRemove(accountId, task.id)
          }}
        >
          <Trash2 size={15} /> {t('abDelete')}
        </button>
      </div>
    </div>
  )
}

function SbFeatureRow(props: {
  f: LinkSbFeature
  busy: string[]
  disabled: boolean
  settings?: LinkSbSettings
  onToggle: (id: string, accountId: string | null, on: boolean) => void
  onSbFocus: (id: string | null, accountId: string | null) => void
  onSbSetting: (id: string, accountId: string, key: string, value: string | number | boolean | string[]) => void
  onSbListItem: (id: string, accountId: string, key: string, op: 'add' | 'remove', item: string) => void
}): ReactNode {
  const { f, busy, disabled, settings, onToggle, onSbFocus, onSbSetting, onSbListItem } = props
  // One account: the module toggle is all that is needed. Several: a module-wide
  // toggle, then one indented toggle per account.
  const multi = f.accounts.length > 1
  const Toggle = ({ on, busyKey, label, onClick }: { on: boolean; busyKey: string; label: string; onClick: () => void }): ReactNode => (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`switch${on ? ' on' : ''}${busy.includes(busyKey) ? ' busy' : ''}`}
      disabled={disabled || busy.includes(busyKey)}
      onClick={onClick}
    >
      <span />
    </button>
  )
  return (
    <>
      <div className="item">
        <div className="item-main">
          <div className="item-title">{moduleName(f.nameKey)}</div>
          <div className={`pill ${f.link}`}>{linkLabel(f.link)}</div>
        </div>
        <Toggle
          on={f.enabled}
          busyKey={sbKey(f.id, null)}
          label={multi ? `${moduleName(f.nameKey)} - ${t('allAccounts')}` : moduleName(f.nameKey)}
          onClick={() => onToggle(f.id, null, !f.enabled)}
        />
      </div>
      {multi &&
        f.accounts.map((a: LinkSbAccount) => (
          <div className="item sub" key={a.accountId}>
            <div className="item-main">
              <div className="item-title small">{a.tag ?? t('accountFallback')}</div>
              <div className={`pill ${a.link}`}>{linkLabel(a.link)}</div>
            </div>
            <Toggle
              on={a.enabled}
              busyKey={sbKey(f.id, a.accountId)}
              label={a.tag ?? t('accountFallback')}
              onClick={() => onToggle(f.id, a.accountId, !a.enabled)}
            />
          </div>
        ))}
      {f.hasSettings &&
        f.accounts.map((a: LinkSbAccount) => (
          <SbAccountSettings
            key={`set:${a.accountId}`}
            id={f.id}
            accountId={a.accountId}
            label={multi ? (a.tag ?? t('accountFallback')) : moduleName(f.nameKey)}
            settings={settings}
            busy={busy}
            disabled={disabled}
            onFocus={onSbFocus}
            onSet={onSbSetting}
            onListItem={onSbListItem}
          />
        ))}
    </>
  )
}

// A per-account settings expander for a selfbot module. Opening it focuses the
// (module, account) so the host attaches its settings to the snapshot; closing
// focuses null. Fields render generically from the schema.
function SbAccountSettings(props: {
  id: string
  accountId: string
  label: string
  settings?: LinkSbSettings
  busy: string[]
  disabled: boolean
  onFocus: (id: string | null, accountId: string | null) => void
  onSet: (id: string, accountId: string, key: string, value: string | number | boolean | string[]) => void
  onListItem: (id: string, accountId: string, key: string, op: 'add' | 'remove', item: string) => void
}): ReactNode {
  const { id, accountId, label, settings, busy, disabled, onFocus, onSet, onListItem } = props
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    onFocus(id, accountId)
    return () => onFocus(null, null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id, accountId])
  const mine = settings && settings.id === id && settings.accountId === accountId
  return (
    <>
      <button className={`guild sub-pick${open ? ' open' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="guild-name small">
          {t('sbSettingsLabel')}
          {label ? ` · ${label}` : ''}
        </span>
        <ChevronDown size={15} className="guild-chev" />
      </button>
      {open && !mine && <p className="muted empty">{t('pickLoading')}</p>}
      {open &&
        mine &&
        settings!.fields.map((field) => (
          <SbField
            key={field.key}
            field={field}
            value={settings!.values[field.key]}
            busy={busy.includes(sbSetKey(id, accountId, field.key))}
            disabled={disabled}
            onSet={(v) => onSet(id, accountId, field.key, v)}
            onListItem={(op, item) => onListItem(id, accountId, field.key, op, item)}
          />
        ))}
    </>
  )
}

const sbLabel = (f: { label: string; labelEn?: string }): string => (lang === 'en' && f.labelEn ? f.labelEn : f.label)

function SbField(props: {
  field: SbSettingField
  value: string | number | boolean | string[] | undefined
  busy: boolean
  disabled: boolean
  onSet: (value: string | number | boolean | string[]) => void
  onListItem: (op: 'add' | 'remove', item: string) => void
}): ReactNode {
  const { field, value, busy, disabled, onSet, onListItem } = props
  const label = sbLabel(field)
  if (field.kind === 'toggle') {
    return (
      <div className="item sub">
        <div className="item-main">
          <div className="item-title small">{label}</div>
        </div>
        <SwitchBtn on={value === true} busy={busy} disabled={disabled} label={label} onClick={() => onSet(!(value === true))} />
      </div>
    )
  }
  if (field.kind === 'number') {
    return (
      <NumberStepper
        label={label}
        value={typeof value === 'number' ? value : field.min}
        range={{ min: field.min, max: field.max, step: field.step }}
        busy={busy}
        disabled={disabled}
        onChange={(v) => onSet(v)}
      />
    )
  }
  if (field.kind === 'select') {
    return (
      <div className="item sub">
        <div className="item-main">
          <div className="item-title small">{label}</div>
        </div>
        <select className="pick" value={String(value ?? '')} disabled={disabled || busy} onChange={(e) => onSet(e.target.value)}>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {sbLabel(o)}
            </option>
          ))}
        </select>
      </div>
    )
  }
  if (field.kind === 'list') {
    const hint = lang === 'en' && field.hintEn ? field.hintEn : field.hint
    return (
      <SbListField
        label={label}
        hint={hint}
        items={Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []}
        itemMax={field.itemMax}
        placeholder={field.placeholder}
        busy={busy}
        disabled={disabled}
        onAdd={(item) => onListItem('add', item)}
        onRemove={(item) => onListItem('remove', item)}
      />
    )
  }
  return <SbTextField label={label} value={typeof value === 'string' ? value : ''} max={field.max} busy={busy} disabled={disabled} onSet={onSet} />
}

function SbListField(props: {
  label: string
  hint?: string
  items: string[]
  itemMax?: number
  placeholder?: string
  busy: boolean
  disabled: boolean
  onAdd: (item: string) => void
  onRemove: (item: string) => void
}): ReactNode {
  const { label, hint, items, itemMax, placeholder, busy, disabled, onAdd, onRemove } = props
  const [val, setVal] = useState('')
  const add = (): void => {
    const w = val.trim()
    setVal('')
    if (w && !items.includes(w)) onAdd(w)
  }
  return (
    <div className="pick-multi">
      <div className="pick-label">{label}</div>
      {hint && <div className="muted small">{hint}</div>}
      <div className="chips">
        {items.length === 0 && <span className="muted small">{t('pickEmpty')}</span>}
        {items.map((w) => (
          <button key={w} className="chip" disabled={disabled || busy} onClick={() => onRemove(w)}>
            {w} <X size={12} />
          </button>
        ))}
      </div>
      <div className="row tight">
        <input
          className="input grow"
          value={val}
          maxLength={itemMax ?? 200}
          placeholder={placeholder ?? t('sbListAdd')}
          disabled={disabled || busy}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <button className="btn small" disabled={disabled || busy || !val.trim()} onClick={add}>
          {t('sbListAddBtn')}
        </button>
      </div>
    </div>
  )
}

function SbTextField(props: {
  label: string
  value: string
  max?: number
  busy: boolean
  disabled: boolean
  onSet: (value: string) => void
}): ReactNode {
  const { label, value, max, busy, disabled, onSet } = props
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div className="pick-multi">
      <div className="pick-label">{label}</div>
      <input
        className="input"
        value={v}
        maxLength={max ?? 200}
        disabled={disabled || busy}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          if (v !== value) onSet(v)
        }}
      />
    </div>
  )
}
