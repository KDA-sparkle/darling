// Contrôle de ce que le renderer envoie au coffre par IPC. Une valeur refusée
// lève une erreur `invalid-<champ>`, que le renderer reçoit telle quelle.

// Input checks for what the renderer hands the vault. Lengths are far above any
// real value; the token check is loose on purpose (printable, no spaces) so a
// future token shape is not refused.
export const PRINTABLE = /^[\x21-\x7e]+$/
export function text(v: unknown, max: number, what: string): string {
  if (typeof v !== 'string' || v.length > max) throw new Error(`invalid-${what}`)
  return v
}
export function optText(v: unknown, max: number, what: string): string | null {
  return v === null || v === undefined || v === '' ? null : text(v, max, what)
}
export function tokenArg(v: unknown): string {
  const t = text(v, 300, 'token').trim()
  if (t.length < 20 || !PRINTABLE.test(t)) throw new Error('invalid-token')
  return t
}
export const idArg = (v: unknown): string => text(v, 64, 'id')
export function partitionArg(v: unknown): string | null {
  const p = optText(v, 80, 'partition')
  if (p !== null && !/^persist:acct-[0-9a-f-]{36}$/.test(p)) throw new Error('invalid-partition')
  return p
}
