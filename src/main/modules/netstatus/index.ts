import { BrowserWindow, ipcMain } from 'electron'
import { execFile } from 'node:child_process'
import { NS, type NsResult, type NsState } from '@shared/netstatus'
import { moduleLog } from '../../logging'

const flog = moduleLog('netstatus')
const MAX_LOGS = 60

// Only a hostname / domain / IPv4-6: letters, digits, dot, colon, hyphen.
const HOST_RE = /^[a-zA-Z0-9.:-]{1,255}$/

function parseAvg(output: string): number | null {
  // Windows (EN "Average = 12ms", FR "Moyenne = 12ms") and unix ("= 1.2/3.4/5.6/0.1 ms").
  const win = output.match(/(?:Average|Moyenne)\s*=\s*([\d.]+)\s*ms/i)
  if (win) return Math.round(parseFloat(win[1]))
  const nix = output.match(/=\s*[\d.]+\/([\d.]+)\//)
  if (nix) return Math.round(parseFloat(nix[1]))
  return null
}

export function setupNetStatus(getWindow: () => BrowserWindow | null): () => void {
  let pinging = false
  let result: NsResult | null = null
  let logs: NsState['logs'] = []

  const state = (): NsState => ({ pinging, result, logs })
  const push = (): void => {
    getWindow()?.webContents.send(NS.event, state())
  }
  const log = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    push()
  }

  const ping = (raw: string): Promise<{ ok: boolean; error?: string }> => {
    let target = String(raw || '').trim().replace(/^https?:\/\//i, '')
    target = target.split('/')[0].split('?')[0]
    if (!HOST_RE.test(target)) {
      return Promise.resolve({ ok: false, error: 'Cible invalide' })
    }

    const isWin = process.platform === 'win32'
    const args = isWin ? ['-n', '1', '-w', '4000', target] : ['-c', '1', '-W', '4', target]

    pinging = true
    push()
    return new Promise((resolve) => {
      execFile('ping', args, { timeout: 8000, windowsHide: true }, (err, stdout, stderr) => {
        pinging = false
        const output = (stdout || '') + (stderr || '')
        const alive = !err
        result = { target, alive, avgMs: parseAvg(output), output: output.trim() || (alive ? 'OK' : 'Aucune réponse') }
        log(alive ? 'love' : 'error', alive ? `${target} répond ♥` : `${target} ne répond pas`)
        push()
        resolve({ ok: true })
      })
    })
  }

  ipcMain.handle(NS.getState, (): NsState => state())
  ipcMain.handle(NS.ping, async (_e, target: string) => ping(String(target)))
  ipcMain.handle(NS.clearLog, (): NsState => {
    logs = []
    return state()
  })

  flog.info('module Internet Status Checker prêt')

  return () => {
    ipcMain.removeHandler(NS.getState)
    ipcMain.removeHandler(NS.ping)
    ipcMain.removeHandler(NS.clearLog)
  }
}
