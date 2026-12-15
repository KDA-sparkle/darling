import { Capacitor, CapacitorHttp } from '@capacitor/core'
import type { Http } from './relay'

/** Native HTTP on the phone (no CORS); plain fetch in the browser against the dev host. */
export const http: Http = async (method, url, body) => {
  if (!Capacitor.isNativePlatform()) {
    const local = url.replace('https://discord.com', '').replace('https://cdn.discordapp.com', '/cdn')
    const r = await fetch(import.meta.env.DEV ? local : url, {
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
  // The native side parses JSON bodies on its own, whatever the response type.
  return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '') }
}
