import { existsSync } from 'node:fs'
import path from 'node:path'
import { translate, type Language, type TKey, type TVars } from '@tracker-shared/i18n'
import type { DiagnosticCheck, DiagnosticsReport } from '@tracker-shared/ipc'
import { redact } from '@tracker-shared/redact'
import { isValidTimeZone, localDateKey, systemTimeZone, zonedWallTimeToUtc } from '@tracker-shared/time'
import { probeStorage } from './store'

export interface DiagnosticsContext {
  version: string
  dataDir: string
  notificationsSupported: boolean
  notificationsEnabledInSettings: boolean
  scheduler: { running: boolean; lastTick: Date | null; lastError: string | null; deferredByQuietHours: boolean }
  storeWarnings: string[]
  localAppData: string | undefined
  platform: NodeJS.Platform
  language?: Language
}

/**
 * Discord desktop detection: checks only whether the standard Squirrel installer
 * stub exists. Nothing inside Discord's folder is read.
 */
export function detectDiscordInstall(localAppData: string | undefined, platform: NodeJS.Platform): string[] {
  if (platform !== 'win32' || !localAppData) return []
  return ['Discord', 'DiscordPTB', 'DiscordCanary'].filter((d) => existsSync(path.join(localAppData, d, 'Update.exe')))
}

export function runDiagnostics(ctx: DiagnosticsContext, now = new Date()): DiagnosticsReport {
  const checks: DiagnosticCheck[] = []
  const tr = (key: TKey, vars?: TVars) => translate(ctx.language ?? 'en', key, vars)
  const add = (id: string, status: DiagnosticCheck['status'], detail: string) =>
    checks.push({ id, status, label: `diag.check.${id}`, detail })

  add('version', 'passed', `v${ctx.version} (${ctx.platform}, ${process.arch})`)

  const probe = probeStorage(ctx.dataDir)
  if (!probe.ok) add('storage', 'failed', probe.detail)
  else if (ctx.storeWarnings.length) add('storage', 'warning', ctx.storeWarnings.join(' '))
  else add('storage', 'passed', tr('diag.d.storageOk', { dir: ctx.dataDir }))

  if (!ctx.notificationsSupported) add('notifications', 'unsupported', tr('diag.d.notifUnsupported'))
  else if (!ctx.notificationsEnabledInSettings) add('notifications', 'warning', tr('diag.d.notifDisabled'))
  else add('notifications', 'passed', tr('diag.d.notifOk'))

  const sch = ctx.scheduler
  if (!sch.running) add('scheduler', 'failed', tr('diag.d.schedulerStopped'))
  else if (sch.lastError) add('scheduler', 'warning', tr('diag.d.schedulerError', { e: sch.lastError }))
  else if (!sch.lastTick) add('scheduler', 'unknown', tr('diag.d.schedulerWaiting'))
  else {
    const s = Math.round((now.getTime() - sch.lastTick.getTime()) / 1000)
    add('scheduler', s > 120 ? 'warning' : 'passed', tr(sch.deferredByQuietHours ? 'diag.d.schedulerQuiet' : 'diag.d.schedulerOk', { s }))
  }

  const tz = systemTimeZone()
  try {
    // Round-trip a wall time through the zone conversion.
    const back = localDateKey(zonedWallTimeToUtc('2026-07-15T12:00', tz), tz)
    const offsetMin = -now.getTimezoneOffset()
    const sign = offsetMin >= 0 ? '+' : '-'
    const off = `UTC${sign}${String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, '0')}:${String(Math.abs(offsetMin) % 60).padStart(2, '0')}`
    if (isValidTimeZone(tz) && back === '2026-07-15') add('timezone', 'passed', tr('diag.d.tzOk', { tz, off, date: localDateKey(now, tz) }))
    else add('timezone', 'warning', tr('diag.d.tzBad', { tz }))
  } catch (err) {
    add('timezone', 'failed', (err as Error).message)
  }

  if (ctx.platform !== 'win32') add('discordInstall', 'unsupported', tr('diag.d.discordWindowsOnly'))
  else {
    const found = detectDiscordInstall(ctx.localAppData, ctx.platform)
    if (found.length) add('discordInstall', 'passed', tr('diag.d.discordFound', { list: found.join(', ') }))
    else add('discordInstall', 'warning', tr('diag.d.discordMissing'))
  }

  add('questSource', 'unsupported', tr('diag.d.questSource'))
  add('integration', 'not-tested', tr('diag.d.integration'))
  add('lastSync', 'unsupported', tr('diag.d.lastSync'))

  return { generatedAt: now.toISOString(), checks }
}

/** Report for export: credentials, tokens, e-mails and user names are removed. */
export function sanitizedReport(report: DiagnosticsReport, extraSecrets: string[] = []): string {
  const body = {
    app: 'Discord Quest Manager',
    note: 'Sanitized diagnostic report. Contains no quest content, credentials, tokens or cookies.',
    ...report
  }
  return JSON.stringify(redact(body, extraSecrets), null, 2)
}
