// Dev only: a tiny in-memory ntfy relay bridged to a FakeHost (fake PC), so the
// app can be tried in a desktop browser without a real PC or ntfy.sh.
//   POST /:topic           publish (text body)
//   GET  /:topic/json      stream newline-delimited JSON messages
//   GET  /dev/payload      pairing code whose relay points back at this server
//   GET  /dev/pc           toggle the fake PC on/off
import type { Plugin, ViteDevServer } from 'vite'
import type { FakeHost } from './fakeHost'
import type { ServerResponse } from 'node:http'

// Topic derivation, inlined to avoid a runtime '@shared/link' import at config load.
const linkTopics = (p: { topic: string }): { toPhone: string; toHost: string } => ({ toPhone: `${p.topic}h`, toHost: `${p.topic}r` })

interface Topic {
  log: string[]
  subs: Set<ServerResponse>
}

export function fakeRelay(): Plugin {
  const topics = new Map<string, Topic>()
  let host: FakeHost | null = null

  const topic = (name: string): Topic => {
    let t = topics.get(name)
    if (!t) {
      t = { log: [], subs: new Set() }
      topics.set(name, t)
    }
    return t
  }
  const push = (name: string, body: string): void => {
    const t = topic(name)
    const line = JSON.stringify({ id: String(t.log.length + 1), time: Math.floor(Date.now() / 1000), event: 'message', message: body }) + '\n'
    t.log.push(line)
    for (const res of t.subs) res.write(line)
  }

  const get = async (server: ViteDevServer): Promise<FakeHost> => {
    if (!host) {
      const mod = (await server.ssrLoadModule('/dev/fakeHost.ts')) as typeof import('./fakeHost')
      host = new mod.FakeHost()
      const ts = linkTopics(host.pairing)
      // Forward the PC's host->phone messages into the relay bus.
      host.transport.subscribe(ts.toPhone, (body) => push(ts.toPhone, body), () => {})
      host.publish()
    }
    return host
  }

  return {
    name: 'fake-relay',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? ''
        const h = await get(server)
        const ts = linkTopics(h.pairing)
        if (url === '/dev/payload') {
          const relay = `http://${req.headers.host}`
          return void res.end(Buffer.from(JSON.stringify({ ...h.pairing, relay })).toString('base64'))
        }
        if (url === '/dev/pc') {
          h.on = !h.on
          if (h.on) h.publish()
          return void res.end(h.on ? 'on' : 'off')
        }
        const m = /^\/([A-Za-z0-9_-]{16,48})(\/json)?(\?.*)?$/.exec(url)
        if (!m) return next()
        const name = m[1]
        if (req.method === 'POST') {
          let raw = ''
          for await (const chunk of req) raw += chunk
          if (name === ts.toHost && h.on) h.transport.publish(ts.toHost, raw).catch(() => {})
          return void res.end('{}')
        }
        if (m[2] === '/json') {
          res.setHeader('content-type', 'application/x-ndjson')
          const t = topic(name)
          t.subs.add(res)
          req.on('close', () => t.subs.delete(res))
          return // held open
        }
        next()
      })
    }
  }
}
