/** Keep only valid Discord ids: unwraps pasted mentions (<@id>, <#id>), drops the rest and duplicates. */
export function cleanIdList(value: unknown): string[] {
  const out: string[] = []
  if (!Array.isArray(value)) return out
  for (const raw of value) {
    const id = String(raw ?? '').replace(/[<@!#&>]/g, '').trim()
    if (/^\d{5,25}$/.test(id) && !out.includes(id)) out.push(id)
  }
  return out
}
