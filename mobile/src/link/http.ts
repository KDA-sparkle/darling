import { Capacitor, CapacitorHttp } from '@capacitor/core'

export interface HttpRes {
  status: number
  text: string
}

const MAX_REDIRECTS = 6

/** Case-insensitive lookup; native headers may come back as Location or location. */
function headerOf(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined
  const want = name.toLowerCase()
  for (const k of Object.keys(headers)) if (k.toLowerCase() === want) return headers[k]
  return undefined
}

/**
 * A plain GET/POST that bypasses CORS on the phone (native CapacitorHttp), and
 * falls back to the WebView fetch in a desktop browser (dev). Used by the
 * self-updater to read the release manifest on GitHub, which does not send CORS
 * headers. The link transport no longer uses this (ntfy sets CORS, so it uses
 * the WebView fetch directly).
 *
 * Redirects are followed by hand: GitHub's releases/latest/download/ bounces
 * twice (github.com -> github.com -> objects.githubusercontent.com), and
 * CapacitorHttp on Android otherwise hands back the raw 302 (status 302, empty
 * body), which the updater read as "no manifest" so the phone never upgraded.
 */
export async function http(method: 'GET' | 'POST', url: string, body?: unknown): Promise<HttpRes> {
  if (!Capacitor.isNativePlatform()) {
    const r = await fetch(url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    })
    return { status: r.status, text: await r.text() }
  }
  let current = url
  let verb = method
  let payload = body
  for (let hop = 0; ; hop++) {
    const r = await CapacitorHttp.request({
      method: verb,
      url: current,
      headers: { 'Cache-Control': 'no-cache', ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      data: payload,
      responseType: 'text',
      disableRedirects: true,
      connectTimeout: 10000,
      readTimeout: 10000
    })
    if (r.status >= 300 && r.status < 400 && hop < MAX_REDIRECTS) {
      const loc = headerOf(r.headers, 'location')
      if (loc) {
        current = new URL(loc, current).toString()
        // 303 (and a POST through 301/302) becomes a bodyless GET, per HTTP semantics.
        if (r.status === 303 || (verb === 'POST' && r.status !== 307 && r.status !== 308)) {
          verb = 'GET'
          payload = undefined
        }
        continue
      }
    }
    return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '') }
  }
}
