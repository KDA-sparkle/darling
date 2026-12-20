// ntfy pub/sub transport, phone side. No Discord, no webhook: PUBLISH with a
// POST, and SUBSCRIBE with ONE long-lived streaming GET (`/json`). ntfy sets
// permissive CORS, so the WebView's own fetch can reach it directly (no native
// HTTP plugin, and streaming works in the Chromium WebView).
import type { LinkPairing } from '@shared/link'
import type { Subscription, Transport } from './client'

interface NtfyRecord {
  event?: string
  message?: string
}

/** Build the transport for a pairing: publishes/subscribes against its relay URL. */
export function makeTransport(pairing: LinkPairing): Transport {
  const base = pairing.relay.replace(/\/+$/, '')
  return {
    async publish(topic, body) {
      const res = await fetch(`${base}/${topic}`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body
      })
      if (!res.ok) throw new Error(`publish ${res.status}`)
    },
    subscribe(topic, onMessage, onStatus) {
      return stream(base, topic, onMessage, onStatus)
    }
  }
}

function stream(
  base: string,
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
        const res = await fetch(`${base}/${topic}/json?since=15s`, {
          headers: { Accept: 'application/x-ndjson' },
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
              /* partial or keepalive line */
            }
          }
        }
      } catch {
        /* dropped / aborted / relay hiccup: back off and retry */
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
