import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { join } from 'node:path'
import { CX, type CxResult, type CxState } from '@shared/cryptotx'
import { moduleLog } from '../../logging'
import { documentFile, parseObject } from '../../vaultFile'
import { reportReenter, secretsSaved } from "../../sealedUrl";

const flog = moduleLog('cryptotx')
const MAX_LOGS = 60
interface CxFile {
  token?: string
  tokenEnc?: string
}

const BC_COINS = [
  { key: 'btc', name: 'BTC', unit: 1e8 },
  { key: 'eth', name: 'ETH', unit: 1e18 },
  { key: 'ltc', name: 'LTC', unit: 1e8 },
  { key: 'doge', name: 'DOGE', unit: 1e8 },
  { key: 'dash', name: 'DASH', unit: 1e8 },
  { key: 'bch', name: 'BCH', unit: 1e8 }
]

export function setupCryptoTx(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'cryptotx')
  const file = join(dir, 'config.json')

  // { tokenEnc } on disk. Older versions wrote { token } in clear: it is encrypted
  // at the first launch, and never copied to a .bak or a .corrupt-* file.
  const disk = documentFile<CxFile>(file, {
    name: 'cryptotx',
    parse: (text) => parseObject(text),
    empty: () => ({}),
    bakOf: (text) => (parseObject<CxFile>(text)?.token ? null : text),
    redact: (bytes) => Buffer.from(bytes.toString('utf8').replace(/("token"\s*:\s*")(?:\\.|[^"\\])*/g, '$1***'))
  })
  const encOk = (): boolean => {
    try {
      return safeStorage.isEncryptionAvailable()
    } catch {
      return false
    }
  }
  const seal = (t: string): CxFile => (t ? { tokenEnc: safeStorage.encryptString(t).toString('base64') } : {})

  // What the file holds, kept as is until the user sets another token.
  let saved = disk.load()
  let token = typeof saved.token === 'string' ? saved.token : ''
  if (!token && saved.tokenEnc) {
    try {
      token = safeStorage.decryptString(Buffer.from(saved.tokenEnc, 'base64'))
    } catch {
      flog.warn('token illisible sur ce compte Windows, gardé tel quel')
      reportReenter('cryptotx', file)
    }
  }
  if (saved.token && encOk()) {
    const next = seal(saved.token)
    if (disk.save(next, true)) saved = next
  }

  let result: CxResult | null = null
  let checking = false
  let logs: CxState['logs'] = []

  const state = (): CxState => ({ hasToken: token.trim().length > 0, result, checking, logs })
  const push = (): void => {
    getWindow()?.webContents.send(CX.event, state())
  }
  const addLog = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
  }

  const fetchBlockCypher = async (coin: { key: string; name: string; unit: number }, txid: string): Promise<CxResult | null> => {
    try {
      const url = `https://api.blockcypher.com/v1/${coin.key}/main/txs/${encodeURIComponent(txid)}?token=${encodeURIComponent(token.trim())}`
      const res = await fetch(url)
      if (!res.ok) return null
      const d = (await res.json()) as { total?: number; value?: number; confirmations?: number; addresses?: string[] }
      const value = d.total ?? d.value ?? 0
      const amount = value / coin.unit
      const conf = Number(d.confirmations ?? 0)
      const status = conf >= 6 ? `Confirmée (${conf} blocs)` : conf > 0 ? `En attente (${conf}/6)` : 'Non confirmée (mempool)'
      return { coin: coin.name, status, from: (d.addresses && d.addresses[0]) || '?', amount: amount.toFixed(8) }
    } catch {
      return null
    }
  }

  const fetchSolana = async (txid: string): Promise<CxResult | null> => {
    try {
      const res = await fetch('https://api.mainnet-beta.solana.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getTransaction',
          params: [txid, { encoding: 'jsonParsed', commitment: 'confirmed' }]
        })
      })
      if (!res.ok) return null
      const data = (await res.json()) as {
        result?: {
          slot?: number
          meta?: { err?: unknown }
          transaction?: { message?: { instructions?: Array<{ program?: string; parsed?: { type?: string; info?: { lamports?: number; source?: string } } }> } }
        }
      }
      const r = data.result
      if (!r) return null
      const failed = r.meta && r.meta.err != null
      let lamports = 0
      let sender = '?'
      const instructions = r.transaction?.message?.instructions ?? []
      for (const inst of instructions) {
        if (inst.program === 'system' && inst.parsed?.type === 'transfer') {
          lamports = inst.parsed.info?.lamports ?? 0
          sender = inst.parsed.info?.source ?? '?'
          break
        }
      }
      return {
        coin: 'SOL',
        status: `${failed ? 'Échouée' : 'Réussie'} (slot ${r.slot ?? '?'})`,
        from: sender,
        amount: (lamports / 1e9).toFixed(8)
      }
    } catch {
      return null
    }
  }

  const check = async (txidRaw: string): Promise<{ ok: boolean; error?: string; result?: CxResult }> => {
    const txid = String(txidRaw).trim()
    if (!txid) return { ok: false, error: 'Entre un hash de transaction.' }
    checking = true
    result = null
    push()
    try {
      const solanaLike = txid.length > 70
      const hasToken = token.trim().length > 0
      // Solana-looking first, otherwise BlockCypher chains first.
      if (solanaLike) {
        addLog('info', 'recherche sur Solana…')
        const sol = await fetchSolana(txid)
        if (sol) {
          result = sol
          addLog('ok', `trouvée sur ${sol.coin}`)
          return { ok: true, result: sol }
        }
      }
      if (hasToken) {
        for (const coin of BC_COINS) {
          addLog('info', `recherche sur ${coin.name}…`)
          const tx = await fetchBlockCypher(coin, txid)
          if (tx) {
            result = tx
            addLog('ok', `trouvée sur ${tx.coin}`)
            return { ok: true, result: tx }
          }
        }
      }
      if (!solanaLike) {
        addLog('info', 'recherche sur Solana…')
        const sol = await fetchSolana(txid)
        if (sol) {
          result = sol
          addLog('ok', `trouvée sur ${sol.coin}`)
          return { ok: true, result: sol }
        }
      }
      if (!hasToken) {
        addLog('warn', 'aucun token BlockCypher : seul Solana a pu être vérifié')
        return { ok: false, error: 'Transaction introuvable. Ajoute un token BlockCypher pour chercher BTC/ETH/etc.' }
      }
      addLog('warn', 'transaction introuvable')
      return { ok: false, error: 'Transaction introuvable sur les chaînes supportées.' }
    } finally {
      checking = false
      push()
    }
  }

  ipcMain.handle(CX.getState, (): CxState => state())
  ipcMain.handle(CX.setToken, (_e, t: string): CxState => {
    const next = String(t ?? '').trim()
    // Same rule as the vaults: no new secret without encryption.
    if (next && !encOk()) {
      addLog('error', 'chiffrement indisponible : token non enregistré')
      return state()
    }
    token = next
    if (disk.save(seal(next))) secretsSaved(file)
    return state()
  })
  ipcMain.handle(CX.check, (_e, txid: string) => check(String(txid)))
  ipcMain.handle(CX.clearLog, (): CxState => {
    logs = []
    return state()
  })

  flog.info('module Crypto TX Checker prêt')

  return () => {
    ipcMain.removeHandler(CX.getState)
    ipcMain.removeHandler(CX.setToken)
    ipcMain.removeHandler(CX.check)
    ipcMain.removeHandler(CX.clearLog)
  }
}
