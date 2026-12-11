import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PAY, type PayConfig, type PayState } from '@shared/payments'
import { moduleLog } from '../../logging'

const flog = moduleLog('payments')

const DEFAULT_CONFIG: PayConfig = { paypal: '', cashapp: '', litecoin: '', venmo: '' }

export function setupPayments(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'payments')
  const file = join(dir, 'config.json')

  let config: PayConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw === 'object') config = { ...DEFAULT_CONFIG, ...raw }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify(config, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const state = (): PayState => ({ config })
  const push = (): void => {
    getWindow()?.webContents.send(PAY.event, state())
  }

  ipcMain.handle(PAY.getState, (): PayState => state())
  ipcMain.handle(PAY.setConfig, (_e, patch: Partial<PayConfig>): PayState => {
    config = { ...config, ...(patch || {}) }
    save()
    push()
    return state()
  })

  flog.info('module Payment Info prêt')

  return () => {
    ipcMain.removeHandler(PAY.getState)
    ipcMain.removeHandler(PAY.setConfig)
  }
}
