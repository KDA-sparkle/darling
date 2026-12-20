import { Capacitor, CapacitorHttp } from '@capacitor/core'

export interface HttpRes {
  status: number
  text: string
}

/**
 * A plain GET/POST that bypasses CORS on the phone (native CapacitorHttp), and
 * falls back to the WebView fetch in a desktop browser (dev). Used by the
 * self-updater to read the release manifest on GitHub, which does not send CORS
 * headers. The link transport no longer uses this (ntfy sets CORS, so it uses
 * the WebView fetch directly).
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
  const r = await CapacitorHttp.request({
    method,
    url,
    headers: { 'Cache-Control': 'no-cache', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    data: body,
    responseType: 'text',
    connectTimeout: 10000,
    readTimeout: 10000
  })
  return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '') }
}
