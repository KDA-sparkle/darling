import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PF, type PfAccountRef, type PfConfig, type PfLink, type PfResult, type PfState } from '@shared/getprofile'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import GetProfileDriver from './profile.js'

const flog = moduleLog('getprofile')
const MAX_LOGS = 60
const CARD_WIDTH = 600

const DEFAULT_CONFIG: PfConfig = {
  showBanner: true,
  showBadges: true,
  showBio: true,
  showDates: true
}

interface StatusEvent {
  link: PfLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface ProfileData {
  userId: string
  username: string | null
  displayName: string | null
  avatarUrl: string | null
  bannerUrl: string | null
  accentColor: string | null
  themeColors: string[] | null
  pronouns: string | null
  bio: string | null
  createdAt: number | null
  badges: { url: string; description: string }[]
  bot: boolean
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  fetchProfile(userId: string): Promise<{ ok: boolean; error?: string; profile?: ProfileData }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildHtml(p: ProfileData, config: PfConfig): string {
  const accent = p.accentColor || (p.themeColors && p.themeColors[0]) || '#8b5cf6'
  const theme2 = (p.themeColors && p.themeColors[1]) || accent
  const banner =
    config.showBanner && p.bannerUrl
      ? `<div class="banner" style="background-image:url('${p.bannerUrl}')"></div>`
      : `<div class="banner" style="background:linear-gradient(135deg, ${accent}, ${theme2})"></div>`
  const avatar = p.avatarUrl
    ? `<img class="avatar" src="${p.avatarUrl}" crossorigin="anonymous" />`
    : `<div class="avatar"></div>`
  const name = escapeHtml(p.displayName || p.username || p.userId)
  const sub = p.displayName && p.username ? escapeHtml(p.username) : ''
  const pronouns = p.pronouns ? `<span class="pronouns">${escapeHtml(p.pronouns)}</span>` : ''
  const botTag = p.bot ? `<span class="bot">BOT</span>` : ''

  const badges =
    config.showBadges && p.badges.length
      ? `<div class="badges">${p.badges
          .filter((b) => b.url)
          .map((b) => `<img src="${b.url}" title="${escapeHtml(b.description)}" crossorigin="anonymous" />`)
          .join('')}</div>`
      : ''

  const bio =
    config.showBio && p.bio ? `<div class="bio">${escapeHtml(p.bio).replace(/\n/g, '<br/>')}</div>` : ''

  const created =
    config.showDates && p.createdAt
      ? `<div class="dates"><span class="k">Compte créé</span><span class="v">${new Date(
          p.createdAt
        ).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}</span></div>`
      : ''

  return `<!doctype html><html><head><meta charset="utf-8"/><style>
*{margin:0;padding:0;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}
body{width:${CARD_WIDTH}px;background:#1b1420;color:#f4ecf5}
.card{width:${CARD_WIDTH}px;background:#241a2b;overflow:hidden}
.banner{height:160px;background-size:cover;background-position:center}
.body{padding:0 22px 22px}
.avatar{width:104px;height:104px;border-radius:50%;border:6px solid #241a2b;margin-top:-56px;background:#3a2b44;object-fit:cover;display:block}
.name{font-size:24px;font-weight:700;margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.bot{font-size:11px;font-weight:700;background:#8b5cf6;color:#fff;border-radius:5px;padding:2px 6px;letter-spacing:.5px}
.sub{color:#b89cc7;font-size:15px;margin-top:2px}
.pronouns{color:#b89cc7;font-size:13px}
.badges{display:flex;gap:6px;margin-top:12px;flex-wrap:wrap}
.badges img{width:24px;height:24px}
.bio{margin-top:14px;background:#1b1420;border-radius:10px;padding:12px 14px;font-size:14px;line-height:1.5;color:#e7d9ef;white-space:pre-wrap}
.dates{margin-top:14px;border-top:1px solid #3a2b44;padding-top:12px;font-size:13px}
.dates .k{display:block;color:#b89cc7;text-transform:uppercase;letter-spacing:.5px;font-size:11px;font-weight:700}
.dates .v{display:block;margin-top:2px}
.accent{height:4px;background:linear-gradient(90deg, ${accent}, ${theme2})}
</style></head><body>
<div class="card">
  <div class="accent"></div>
  ${banner}
  <div class="body">
    ${avatar}
    <div class="name">${name} ${botTag}</div>
    ${sub ? `<div class="sub">${sub}</div>` : ''}
    ${pronouns ? `<div class="sub">${pronouns}</div>` : ''}
    ${badges}
    ${bio}
    ${created}
  </div>
</div>
</body></html>`
}

export function setupGetProfile(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'getprofile')
  const file = join(dir, 'config.json')
  const outDir = join(dir, 'cards')

  let accountId: string | null = null
  let config: PfConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') config = { ...DEFAULT_CONFIG, ...raw.config }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, config }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (GetProfileDriver as unknown as { new (): DriverLike })()

  let link: PfLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let result: PfResult | null = null
  let rendering = false
  let logs: PfState['logs'] = []

  const accounts = (): PfAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PfState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    config,
    result,
    rendering,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(PF.event, state())
  }

  const pushLog = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    push()
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })

  const renderCard = async (p: ProfileData): Promise<{ ok: boolean; error?: string }> => {
    let win: BrowserWindow | null = null
    try {
      win = new BrowserWindow({
        width: CARD_WIDTH,
        height: 500,
        show: false,
        webPreferences: { offscreen: true }
      })
      const html = buildHtml(p, config)
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
      await new Promise((r) => setTimeout(r, 1100))
      const height = (await win.webContents.executeJavaScript(
        'Math.ceil(document.querySelector(".card").getBoundingClientRect().height)'
      )) as number
      const h = Math.max(200, Math.min(2000, Number(height) || 500))
      win.setContentSize(CARD_WIDTH, h)
      await new Promise((r) => setTimeout(r, 350))
      const image = await win.webContents.capturePage()
      const png = image.toPNG()
      if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
      const filePath = join(outDir, `${p.userId}.png`)
      writeFileSync(filePath, png)
      result = {
        userId: p.userId,
        username: p.username,
        dataUrl: `data:image/png;base64,${png.toString('base64')}`,
        filePath,
        width: CARD_WIDTH,
        height: h
      }
      pushLog('love', `carte rendue : ${p.username || p.userId} ♥`)
      return { ok: true }
    } catch (err) {
      const msg = (err as Error).message || String(err)
      pushLog('error', `rendu : ${msg}`)
      return { ok: false, error: msg }
    } finally {
      if (win && !win.isDestroyed()) win.destroy()
    }
  }

  const consumer = makeConsumer({
    id: 'getprofile',
    nameKey: 'mod.getprofile.name',
    driver,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      save()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(PF.getState, (): PfState => state())
  ipcMain.handle(PF.setAccount, (_e, id: string | null): PfState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(PF.setConfig, (_e, patch: Partial<PfConfig>): PfState => {
    config = { ...config, ...(patch || {}) }
    save()
    return state()
  })
  ipcMain.handle(PF.connect, async (): Promise<PfState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(PF.disconnect, (): PfState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(PF.render, async (_e, userId: string) => {
    if (rendering) return { ok: false, error: 'Rendu déjà en cours' }
    rendering = true
    push()
    const fetched = await driver.fetchProfile(String(userId))
    if (!fetched.ok || !fetched.profile) {
      rendering = false
      pushLog('error', `profil : ${fetched.error ?? 'inconnu'}`)
      return { ok: false, error: fetched.error }
    }
    const r = await renderCard(fetched.profile)
    rendering = false
    push()
    return r
  })
  ipcMain.handle(PF.reveal, (): { ok: boolean } => {
    if (result && existsSync(result.filePath)) {
      shell.showItemInFolder(result.filePath)
      return { ok: true }
    }
    return { ok: false }
  })
  ipcMain.handle(PF.clearLog, (): PfState => {
    logs = []
    return state()
  })

  flog.info('module Get Profile prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(PF.getState)
    ipcMain.removeHandler(PF.setAccount)
    ipcMain.removeHandler(PF.setConfig)
    ipcMain.removeHandler(PF.connect)
    ipcMain.removeHandler(PF.disconnect)
    ipcMain.removeHandler(PF.render)
    ipcMain.removeHandler(PF.reveal)
    ipcMain.removeHandler(PF.clearLog)
  }
}
