// The local French voice turns digits into noise: numbers, hours, prices and
// dates are written out in words first. Chat abbreviations are not handled here.

let verbalizer: Promise<{ process(text: string): Promise<string> | string }> | null = null

const load = async (): Promise<{ process(text: string): Promise<string> | string }> => {
  // ESM-only package: loaded on demand from the CommonJS main bundle.
  const [{ Verbalizer }, { language }] = await Promise.all([import('verbalis/core'), import('verbalis/fr')])
  return new Verbalizer(language())
}

/** `text` as the voice should be given it; unchanged if it cannot be prepared. */
export async function sayFrench(text: string): Promise<string> {
  try {
    verbalizer ??= load()
    return await (await verbalizer).process(text.replace(/\bFPS\b/gi, 'èf pé èss'))
  } catch {
    return text
  }
}
