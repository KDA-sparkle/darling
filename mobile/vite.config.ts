import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { translate } from '../src/shared/i18n'
import { fakeRelay } from './dev/devServer'
import pkg from './package.json'

const root = fileURLToPath(new URL('..', import.meta.url))
const i18nFile = fileURLToPath(new URL('../src/shared/i18n.ts', import.meta.url))

/**
 * Only the module names of the desktop dictionary, in both languages, instead
 * of the whole 300 KB dictionary.
 */
function moduleNames(): Plugin {
  const id = 'virtual:module-names'
  return {
    name: 'module-names',
    resolveId: (s) => (s === id ? '\0' + id : null),
    load(s) {
      if (s !== '\0' + id) return null
      this.addWatchFile(i18nFile)
      const keys = [...new Set(readFileSync(i18nFile, 'utf8').match(/'mod\.[\w-]+\.name'/g) ?? [])].map((k) => k.slice(1, -1))
      const table = Object.fromEntries((['fr', 'en'] as const).map((l) => [l, Object.fromEntries(keys.map((k) => [k, translate(l, k)]))]))
      return `export default ${JSON.stringify(table)}`
    }
  }
}

export default defineConfig({
  // Relative asset URLs, so the same build runs from the native app's localhost
  // root AND as a PWA hosted under any sub-path (e.g. GitHub Pages /darling/).
  base: './',
  plugins: [react(), moduleNames(), fakeRelay()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: { alias: { '@shared': fileURLToPath(new URL('../src/shared', import.meta.url)) } },
  // The project has its own (Tailwind) PostCSS setup one level up: do not inherit it.
  css: { postcss: { plugins: [] } },
  server: { port: 5199, fs: { allow: [root] } },
  // the web QR fallback (html5-qrcode) is big; on the phone it all loads from disk
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 700 }
})
