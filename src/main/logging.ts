import { app } from 'electron'
import { join } from 'node:path'
import log from 'electron-log/main'

/**
 * Centralised, crash-proof logging. Call setupLogging() as the very first thing
 * in the main process (before app is ready), so even an early failure leaves a
 * trail in the file.
 *
 * What it captures:
 *  - main-process uncaught exceptions + unhandled promise rejections
 *  - renderer-process console output (spyRendererConsole) and uncaught errors
 *    (the renderer forwards window.onerror / unhandledrejection to console.error)
 *  - renderer / child / GPU process crashes (render-process-gone, etc.) WITH the
 *    OS reason + exit code — this is what empty logs were missing before
 *  - a lifecycle trail (logStep) so the LAST line tells you where it died
 *
 * File: %APPDATA%/Darling/logs/main.log (Windows). Rotates at 5 MB to main.old.log.
 */
export function setupLogging(): void {
  // enable renderer → file logging + capture renderer console into the file
  log.initialize({ spyRendererConsole: true })

  log.transports.file.level = 'info'
  log.transports.file.maxSize = 5 * 1024 * 1024 // 5 MB then rotate
  log.transports.console.level = app.isPackaged ? 'warn' : 'debug'
  log.transports.file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}'

  // main-process uncaught errors / rejections → file (do not show a dialog)
  try {
    log.errorHandler.startCatching({ showDialog: false })
  } catch {
    /* older electron-log — ignore */
  }

  // ---- process-crash hooks: THE missing piece behind "empty logs after crash"
  app.on('render-process-gone', (_e, _wc, details) => {
    log.error(
      `[crash] render-process-gone reason=${details.reason} exitCode=${details.exitCode}`
    )
  })
  app.on('child-process-gone', (_e, details) => {
    log.error(
      `[crash] child-process-gone type=${details.type} reason=${details.reason} ` +
        `exitCode=${details.exitCode}${details.name ? ` name=${details.name}` : ''}`
    )
  })

  // session header so each run is easy to find in the file
  let logFile = '(inconnu)'
  try {
    logFile = log.transports.file.getFile().path
  } catch {
    /* ignore */
  }
  log.info('────────────────────────────────────────────────────────')
  log.info(
    `[boot] Darling ${app.getVersion()} | electron ${process.versions.electron} | ` +
      `node ${process.versions.node} | ${process.platform} ${process.arch} | packaged=${app.isPackaged}`
  )
  log.info(`[boot] log file: ${logFile}`)
}

/** Log one lifecycle milestone. The last one printed shows where a crash hit. */
export function logStep(step: string): void {
  log.info(`[step] ${step}`)
}

/** A per-module logger: writes to its own file AND to the global main.log. */
export interface ModuleLog {
  info(msg: string, ...extra: unknown[]): void
  warn(msg: string, ...extra: unknown[]): void
  error(msg: string, ...extra: unknown[]): void
  /** Mirror a UI-console line (level may be 'ok'/'info'/'warn'/'error'/'debug'). */
  write(level: string, msg: string): void
}

const moduleLoggers = new Map<string, ModuleLog>()

/**
 * One log file per "type of software" (module), at %APPDATA%/Darling/logs/<name>.log,
 * so a bug in e.g. Quest Farm can be sent as questfarm.log alone. Every line is
 * ALSO mirrored into the global main.log (prefixed [name]) for the full picture.
 */
export function moduleLog(name: string): ModuleLog {
  const existing = moduleLoggers.get(name)
  if (existing) return existing

  const inst = log.create({ logId: `darling-${name}` })
  inst.transports.console.level = false // the global console already covers it
  inst.transports.file.level = 'debug' // per-module files keep the finest detail
  inst.transports.file.maxSize = 2 * 1024 * 1024 // 2 MB per module then rotate
  inst.transports.file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}'
  inst.transports.file.resolvePathFn = () => join(app.getPath('logs'), `${name}.log`)

  const scoped = log.scope(name) // → main.log with a [name] label

  const api: ModuleLog = {
    info: (m, ...a) => {
      inst.info(m, ...a)
      scoped.info(m, ...a)
    },
    warn: (m, ...a) => {
      inst.warn(m, ...a)
      scoped.warn(m, ...a)
    },
    error: (m, ...a) => {
      inst.error(m, ...a)
      scoped.error(m, ...a)
    },
    write: (level, m) => {
      const lvl =
        level === 'ok' ? 'info' : ['info', 'warn', 'error', 'debug'].includes(level) ? level : 'info'
      ;(inst as unknown as Record<string, (x: string) => void>)[lvl](m)
      ;(scoped as unknown as Record<string, (x: string) => void>)[lvl](m)
    }
  }
  moduleLoggers.set(name, api)
  return api
}

/**
 * Run a module's setup under a try/catch so one failing module logs a clear
 * error and the rest of the app still boots, instead of a silent hard crash.
 * Returns the module's stop() fn, or null if setup threw.
 */
export function guard<T>(name: string, fn: () => T): T | null {
  try {
    const r = fn()
    log.info(`[setup] ${name} ✓`)
    return r
  } catch (e) {
    log.error(`[setup] ${name} ✗`, e)
    return null
  }
}

export { log }
