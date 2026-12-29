// The local French voice turns digits into noise: numbers, hours, prices and
// dates are written out in words first. Chat abbreviations are not handled here.

let verbalizer: Promise<{ process(text: string): Promise<string> | string }> | null = null

const load = async (): Promise<{ process(text: string): Promise<string> | string }> => {
  // ESM-only package: loaded on demand from the CommonJS main bundle.
  const [{ Verbalizer }, { language }] = await Promise.all([import('verbalis/core'), import('verbalis/fr')])
  return new Verbalizer(language())
}

/** What the library misreads: dashed phone numbers come out as dates, "7j/7" keeps its slash. */
const before = (text: string): string =>
  text
    .replace(/(?<![\w+])(?:\+33[-. ]?[1-9]|0[1-9])(?:[-.]\d{2}){4}(?![\w-])/g, (n) => n.replace(/[-.]/g, ' '))
    .replace(/\b(\d{1,2}) ?j ?\/ ?(\d{1,2})\b/gi, '$1 jours sur $2')
    .replace(/\b(\d{1,2}) ?h ?\/ ?(\d{1,2})\b/gi, '$1 heures sur $2')
    .replace(/\bFPS\b/gi, 'èf pé èss')

/** `text` as the voice should be given it; unchanged if it cannot be prepared. */
export async function sayFrench(text: string): Promise<string> {
  try {
    verbalizer ??= load()
    return await (await verbalizer).process(before(text))
  } catch {
    return text
  }
}
