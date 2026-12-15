// Dev only: serves a FakeHost behind the Vite dev server, so the app can be
// tried in a desktop browser. /dev/payload gives the pairing code, /dev/pc
// switches the fake PC on and off.
import type { Plugin, ViteDevServer } from 'vite'
import type { FakeHost } from './fakeHost'

export function fakeRelay(): Plugin {
  let host: FakeHost | null = null
  let beat: ReturnType<typeof setInterval> | null = null
  const get = async (server: ViteDevServer): Promise<FakeHost> => {
    if (!host) {
      const mod = (await server.ssrLoadModule('/dev/fakeHost.ts')) as typeof import('./fakeHost')
      const h = new mod.FakeHost()
      host = h
      h.publish()
      beat = setInterval(() => h.publish(), 15000)
    }
    return host
  }
  return {
    name: 'fake-relay',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.on('close', () => beat && clearInterval(beat))
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? ''
        if (!url.startsWith('/api/') && !url.startsWith('/cdn/') && !url.startsWith('/dev/')) return next()
        const h = await get(server)
        if (url === '/dev/payload') return void res.end(h.payload)
        if (url === '/dev/pc') {
          h.on = !h.on
          if (h.on) h.publish()
          return void res.end(h.on ? 'on' : 'off')
        }
        let raw = ''
        for await (const chunk of req) raw += chunk
        const real = url.startsWith('/cdn/') ? `https://cdn.discordapp.com${url.slice(4)}` : `https://discord.com${url}`
        const r = await h.http(req.method as 'GET', real, raw ? JSON.parse(raw) : undefined)
        res.statusCode = r.status
        res.setHeader('content-type', 'application/json')
        res.end(r.text)
      })
    }
  }
}
