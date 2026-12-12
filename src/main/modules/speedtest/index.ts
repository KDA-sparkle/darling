import { BrowserWindow, ipcMain } from 'electron'
import { SPD, type SpdPhase, type SpdResult, type SpdState } from '@shared/speedtest'
import { moduleLog } from '../../logging'

const flog = moduleLog('speedtest')
const MAX_LOGS = 60

const DOWN_URL = 'https://speed.cloudflare.com/__down?bytes='
const UP_URL = 'https://speed.cloudflare.com/__up'
const TRACE_URL = 'https://speed.cloudflare.com/cdn-cgi/trace'

// Download sizes (bytes) tried in order; stop once ~3s of data is measured.
const DOWN_BYTES = [10_000_000, 25_000_000, 50_000_000]
const UP_BYTES = 8_000_000
const PING_SAMPLES = 6

function mbps(bytes: number, ms: number): number {
  if (ms <= 0) return 0
  return Math.round(((bytes * 8) / (ms / 1000) / 1_000_000) * 100) / 100
}

export function setupSpeedtest(getWindow: () => BrowserWindow | null): () => void {
  let testing = false
  let phase: SpdPhase = 'idle'
  let result: SpdResult | null = null
  let logs: SpdState['logs'] = []
  let controller: AbortController | null = null

  const state = (): SpdState => ({ testing, phase, result, logs })
  const push = (): void => {
    getWindow()?.webContents.send(SPD.event, state())
  }
  const log = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    push()
  }

  const measurePing = async (signal: AbortSignal): Promise<{ ping: number | null; jitter: number | null }> => {
    const samples: number[] = []
    for (let i = 0; i < PING_SAMPLES; i++) {
      if (signal.aborted) break
      const t0 = performance.now()
      try {
        const res = await fetch(`${DOWN_URL}0`, { signal })
        await res.arrayBuffer()
        samples.push(performance.now() - t0)
      } catch {
        /* skip a failed sample */
      }
    }
    if (samples.length === 0) return { ping: null, jitter: null }
    const avg = samples.reduce((a, b) => a + b, 0) / samples.length
    let jitter = 0
    for (let i = 1; i < samples.length; i++) jitter += Math.abs(samples[i] - samples[i - 1])
    jitter = samples.length > 1 ? jitter / (samples.length - 1) : 0
    return { ping: Math.round(avg), jitter: Math.round(jitter) }
  }

  const measureDownload = async (signal: AbortSignal): Promise<number | null> => {
    for (const bytes of DOWN_BYTES) {
      if (signal.aborted) return null
      const t0 = performance.now()
      try {
        const res = await fetch(`${DOWN_URL}${bytes}`, { signal })
        if (!res.body) {
          await res.arrayBuffer()
        } else {
          const reader = res.body.getReader()
          let received = 0
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            received += value?.length ?? 0
          }
          void received
        }
        const ms = performance.now() - t0
        const speed = mbps(bytes, ms)
        // If this chunk took long enough to be representative, trust it.
        if (ms >= 2500 || bytes === DOWN_BYTES[DOWN_BYTES.length - 1]) return speed
      } catch (err) {
        if (signal.aborted) return null
        flog.warn(`download ${bytes} : ${(err as Error).message}`)
      }
    }
    return null
  }

  const measureUpload = async (signal: AbortSignal): Promise<number | null> => {
    const body = new Uint8Array(UP_BYTES)
    const t0 = performance.now()
    try {
      const res = await fetch(UP_URL, { method: 'POST', body, signal })
      await res.arrayBuffer()
      const ms = performance.now() - t0
      return mbps(UP_BYTES, ms)
    } catch (err) {
      if (signal.aborted) return null
      flog.warn(`upload : ${(err as Error).message}`)
      return null
    }
  }

  const fetchServer = async (signal: AbortSignal): Promise<string | null> => {
    try {
      const res = await fetch(TRACE_URL, { signal })
      const text = await res.text()
      const colo = text.match(/colo=([A-Z]{2,5})/)
      const loc = text.match(/loc=([A-Z]{2})/)
      if (colo) return loc ? `${colo[1]} (${loc[1]})` : colo[1]
    } catch {
      /* optional */
    }
    return null
  }

  const run = async (): Promise<{ ok: boolean; error?: string }> => {
    if (testing) return { ok: false, error: 'Test déjà en cours' }
    testing = true
    result = null
    controller = new AbortController()
    const signal = controller.signal
    log('love', 'test de vitesse lancé ♥')

    try {
      phase = 'ping'
      push()
      const server = await fetchServer(signal)
      const { ping, jitter } = await measurePing(signal)
      if (signal.aborted) throw new Error('annulé')
      log('ok', `ping ${ping ?? '?'} ms · jitter ${jitter ?? '?'} ms${server ? ` · ${server}` : ''}`)

      phase = 'download'
      push()
      const downMbps = await measureDownload(signal)
      if (signal.aborted) throw new Error('annulé')
      log('ok', `download ${downMbps ?? '?'} Mbps`)

      phase = 'upload'
      push()
      const upMbps = await measureUpload(signal)
      if (signal.aborted) throw new Error('annulé')
      log('ok', `upload ${upMbps ?? '?'} Mbps`)

      result = { pingMs: ping, jitterMs: jitter, downMbps, upMbps, server, at: Date.now() }
      phase = 'done'
      testing = false
      controller = null
      push()
      return { ok: true }
    } catch (err) {
      const msg = (err as Error).message || String(err)
      testing = false
      phase = 'idle'
      controller = null
      log(msg === 'annulé' ? 'warn' : 'error', msg === 'annulé' ? 'test annulé' : `erreur : ${msg}`)
      return { ok: false, error: msg }
    }
  }

  ipcMain.handle(SPD.getState, (): SpdState => state())
  ipcMain.handle(SPD.run, async () => run())
  ipcMain.handle(SPD.cancel, (): SpdState => {
    if (controller) controller.abort()
    return state()
  })
  ipcMain.handle(SPD.clearLog, (): SpdState => {
    logs = []
    return state()
  })

  flog.info('module Speedtest prêt')

  return () => {
    if (controller) {
      try {
        controller.abort()
      } catch {
        /* noop */
      }
    }
    ipcMain.removeHandler(SPD.getState)
    ipcMain.removeHandler(SPD.run)
    ipcMain.removeHandler(SPD.cancel)
    ipcMain.removeHandler(SPD.clearLog)
  }
}
