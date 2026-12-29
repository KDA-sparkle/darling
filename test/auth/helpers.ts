import type { AuthEvent } from '../../src/main/auth/diagnostics'

/** Un token de forme valide pour le compte `id`, sans aucune valeur réelle. */
export function tok(id = '123456789012345678', tail = 'A'): string {
  const first = Buffer.from(id, 'utf8').toString('base64').replace(/=+$/, '')
  return `${first}.Gabcde.${tail.repeat(1)}${'x'.repeat(30)}`
}

export const events = (): AuthEvent[] => (globalThis as unknown as { authEvents: AuthEvent[] }).authEvents
export const lines = (): string[] => (globalThis as unknown as { authLines: string[] }).authLines
export const resetEvents = (): void => {
  events().length = 0
  lines().length = 0
}

/** Aucun secret dans le journal : ni token, ni cookie, ni en-tête. */
export function expectNoSecret(secrets: string[]): void {
  for (const l of lines()) {
    for (const s of secrets) expect(l).not.toContain(s)
    expect(l.toLowerCase()).not.toMatch(/authorization["']?\s*[:=]\s*["']?[^*\s]/)
  }
}

type Init = { status: number; body?: unknown; headers?: Record<string, string>; text?: string }
export function response({ status, body, headers = {}, text }: Init): Response {
  const raw = text ?? (body === undefined ? '' : JSON.stringify(body))
  return new Response(raw, { status, headers })
}
