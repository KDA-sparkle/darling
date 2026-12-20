// ntfy pub/sub transport for the PC <-> phone link (HOST side).
//
// No Discord, no bot, no webhook: the host PUBLISHES to a topic with an HTTP
// POST, and SUBSCRIBES to another topic with ONE long-lived streaming GET
// (`/json`), reading newline-delimited JSON as messages arrive. An open
// subscription is free on a public relay; only POSTs (publishes) are metered,
// so the host publishes only on real events, never on a timer.
//
// Everything on the wire is an already-encrypted LinkEnvelope (JSON string); no
// token or cleartext state ever reaches the relay.

/** One decoded ntfy stream record we care about. */
interface NtfyRecord {
  event?: string
  message?: string
}

/** Publish one envelope (a JSON string) to a relay topic. Throws on a non-2xx. */
export async function publish(relay: string, topic: string, body: string): Promise<void> {
  const res = await fetch(`${relay}/${topic}`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain', 'x-cache': 'yes' },
    body
  })
  if (!res.ok) throw new Error(`link: publish ${res.status}`)
}

export interface Subscription {
  /** Stop the stream for good (on unpair / module off). */
  stop(): void
}

/**
 * Keep a streaming subscription to `topic` open, reconnecting with backoff until
 * stopped. `onMessage` gets each ntfy message body (an envelope JSON string);
 * `onStatus('live')` fires on connect, `onStatus('connecting')` while retrying.
 */
export function subscribe(
  relay: string,
  topic: string,
  onMessage: (body: string) => void,
  onStatus: (s: 'live' | 'connecting') => void
): Subscription {
  let stopped = false
  let ctrl: AbortController | null = null
  let backoff = 1000

  const run = async (): Promise<void> => {
    while (!stopped) {
      ctrl = new AbortController()
      onStatus('connecting')
      try {
        // `since=15s` bridges a brief reconnect gap; the replay guard dedups.
        const res = await fetch(`${relay}/${topic}/json?since=15s`, {
          headers: { accept: 'application/x-ndjson' },
          signal: ctrl.signal
        })
        if (!res.ok || !res.body) throw new Error(`subscribe ${res.status}`)
        onStatus('live')
        backoff = 1000
        const reader = res.body.getReader()
        const dec = new TextDecoder()
        let buf = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let nl: number
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim()
            buf = buf.slice(nl + 1)
            if (!line) continue
            try {
              const rec = JSON.parse(line) as NtfyRecord
              if (rec.event === 'message' && typeof rec.message === 'string') onMessage(rec.message)
            } catch {
              /* a partial or non-JSON keepalive line: ignore */
            }
          }
        }
      } catch {
        /* network drop, abort, or relay hiccup: fall through to backoff */
      }
      if (stopped) break
      await new Promise((r) => setTimeout(r, backoff))
      backoff = Math.min(backoff * 2, 30000)
    }
  }
  void run()

  return {
    stop(): void {
      stopped = true
      ctrl?.abort()
    }
  }
}
