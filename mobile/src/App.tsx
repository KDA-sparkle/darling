import {
  CapacitorBarcodeScanner,
  CapacitorBarcodeScannerAndroidScanningLibrary,
  CapacitorBarcodeScannerTypeHint
} from '@capacitor/barcode-scanner'
import {
  LINK_SVM_NUMBER_RANGE,
  LINK_SVM_NUMBERS,
  LINK_SVM_TOGGLES,
  type LinkBot,
  type LinkFeature,
  type LinkPairing,
  type LinkSbAccount,
  type LinkSbFeature,
  type LinkSvmBot,
  type LinkSvmNumber,
  type LinkSvmToggle
} from '@shared/link'
import { App as CapApp } from '@capacitor/app'
import {
  ArrowDownToLine,
  Bot,
  ChevronDown,
  ClipboardPaste,
  Home,
  Lock,
  LogOut,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Unplug,
  UserRound
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import {
  botKey,
  sbKey,
  svmKey,
  svmModeKey,
  svmNumKey,
  svmPrefixKey,
  type CmdResult,
  type LinkView
} from './link/client'
import { parsePairing } from './link/pairing'
import { ago, moduleName, svmNumberLabel, svmToggleLabel, t } from './text'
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
            <button className="btn primary" onClick={() => void scan()}>
              <QrCode size={18} /> {t('scan')}
            </button>
            <button className="btn ghost" onClick={() => setPasting(true)}>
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
type Tab = 'home' | 'selfbot' | 'bots'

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

      {tab === 'home' && <HomeTab snap={snap} onGo={setTab} />}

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
                <SbFeatureRow key={f.id} f={f} busy={view.busy} disabled={!online} onToggle={toggleSb} />
              ))}
            </Section>
          )}
        </>
      )}

      {tab === 'bots' && (
        <Section title={t('bots')}>
          {snap && snap.bots.length === 0 && <p className="muted empty">{t('noBots')}</p>}
          {snap?.bots.map((b) => (
            <BotBlock
              key={b.id}
              b={b}
              svm={snap.svm?.find((s) => s.botId === b.id)}
              busy={view.busy}
              disabled={!online}
              onToggle={() => void toggleBot(b)}
              onSvm={toggleSvm}
              onSvmNumber={svmNumber}
              onSvmMode={svmMode}
              onSvmPrefix={svmPrefix}
            />
          ))}
        </Section>
      )}

      {toast && <div className="toast">{toast}</div>}

      <TabBar tab={tab} onChange={setTab} />
    </main>
  )
}

// --------------------------------------------------------------------- home
function HomeTab({ snap, onGo }: { snap: LinkView['snapshot']; onGo: (t: Tab) => void }): ReactNode {
  const features = snap?.features ?? []
  const sb = snap?.sbFeatures ?? []
  const bots = snap?.bots ?? []
  const botsOn = bots.filter((b) => b.enabled).length
  const modsOn = features.filter((f) => f.enabled).length
  const sbOn = sb.filter((f) => f.enabled).length

  // Everything currently live, newest kind first, for the "Running" glance.
  const running: { key: string; name: string; kind: string; link: string }[] = [
    ...bots.filter((b) => b.enabled).map((b) => ({ key: `b:${b.id}`, name: b.label, kind: t('kindBot'), link: b.link })),
    ...sb.filter((f) => f.enabled).map((f) => ({ key: `s:${f.id}`, name: moduleName(f.nameKey), kind: t('kindSelfbot'), link: f.link })),
    ...features.filter((f) => f.enabled).map((f) => ({ key: `m:${f.id}`, name: moduleName(f.nameKey), kind: t('kindModule'), link: f.link }))
  ]

  return (
    <>
      <section className="stats">
        <StatTile icon={<UserRound size={18} />} label={t('statSelfbot')} on={sbOn} total={sb.length} onClick={() => onGo('selfbot')} />
        <StatTile icon={<Settings2 size={18} />} label={t('statModules')} on={modsOn} total={features.length} onClick={() => onGo('selfbot')} />
        <StatTile icon={<Bot size={18} />} label={t('statBots')} on={botsOn} total={bots.length} onClick={() => onGo('bots')} />
      </section>

      <section>
        <h2 className="section-title">{t('runningNow')}</h2>
        <div className="panel list">
          {running.length === 0 ? (
            <p className="muted empty">{t('nothingRunning')}</p>
          ) : (
            running.map((r) => (
              <div className="item" key={r.key}>
                <div className="item-main">
                  <div className="item-title">{r.name}</div>
                  <div className="muted small">{r.kind}</div>
                </div>
                <span className={`pill ${r.link}`}>{linkLabel(r.link)}</span>
              </div>
            ))
          )}
        </div>
      </section>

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
  onClick
}: {
  icon: ReactNode
  label: string
  on: number
  total: number
  onClick: () => void
}): ReactNode {
  return (
    <button className="stat" onClick={onClick}>
      <div className="stat-icon">{icon}</div>
      <div className="stat-num">
        {on}
        <span className="stat-total">/{total}</span>
      </div>
      <div className="stat-label">{label}</div>
      <div className="stat-sub">{t('active')}</div>
    </button>
  )
}

function TabBar({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }): ReactNode {
  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'home', label: t('tabHome'), icon: <Home size={20} /> },
    { id: 'selfbot', label: t('tabSelfbot'), icon: <UserRound size={20} /> },
    { id: 'bots', label: t('tabBots'), icon: <Bot size={20} /> }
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
}

function BotBlock(props: {
  b: LinkBot
  svm?: LinkSvmBot
  busy: string[]
  disabled: boolean
  onToggle: () => void
} & SvmHandlers): ReactNode {
  const { b, svm, busy, disabled, onToggle, ...h } = props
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
              <GuildRow key={g.guildId} botId={b.id} g={g} busy={busy} disabled={disabled} {...h} />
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
  busy: string[]
  disabled: boolean
} & SvmHandlers): ReactNode {
  const { botId, g, busy, disabled, onSvm, onSvmNumber, onSvmMode, onSvmPrefix } = props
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
        </>
      )}
    </>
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

function SbFeatureRow(props: {
  f: LinkSbFeature
  busy: string[]
  disabled: boolean
  onToggle: (id: string, accountId: string | null, on: boolean) => void
}): ReactNode {
  const { f, busy, disabled, onToggle } = props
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
    </>
  )
}
