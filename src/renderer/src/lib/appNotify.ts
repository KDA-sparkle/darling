// A tiny app-wide notification bus, usable from anywhere in the renderer
// (React or not). Components push transient alerts; ToastHub renders them as
// top-right toasts, and the Notification Center can also subscribe.
//
//   import { appNotify } from '../lib/appNotify'
//   appNotify({ level: 'warn', title: 'Quest Farm', message: 'compte mineur' })

export type AppNotifyLevel = 'info' | 'ok' | 'warn' | 'error'

export interface AppNotification {
  id: string
  level: AppNotifyLevel
  title: string
  message?: string
  /** Optional source module id (for grouping / routing). */
  moduleId?: string
  /** Auto-dismiss delay in ms for the toast (0 = sticky). Default 6000. */
  ttl?: number
  /** A new toast replaces the one of the same group. */
  group?: string
  /** Closes the toast of this group instead of showing one. */
  closed?: boolean
  /** When the stack is full, the lowest priority leaves first. Default 0. */
  priority?: number
  /** Called when the user closes the toast. */
  onClose?: () => void
  at: number
}

export type AppNotifyInput = Omit<AppNotification, 'id' | 'at'>

type Listener = (n: AppNotification) => void

const listeners = new Set<Listener>()

/** Push a notification onto the bus. Returns the created notification. */
export function appNotify(input: AppNotifyInput): AppNotification {
  const n: AppNotification = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: Date.now(),
    ttl: 6000,
    ...input
  }
  for (const l of listeners) {
    try {
      l(n)
    } catch {
      /* a broken listener must not break the bus */
    }
  }
  return n
}

/** Subscribe to the bus. Returns an unsubscribe function. */
export function onAppNotify(cb: Listener): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
