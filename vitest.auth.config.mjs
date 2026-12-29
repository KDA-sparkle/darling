// Tests de l'authentification (src/main/auth et ses appelants), sans Electron
// ni token réel : electron, le log et discord.js-selfbot-v13 sont simulés.
// Lancer : npm run test:auth
import { fileURLToPath } from 'node:url'

const r = (p) => fileURLToPath(new URL(p, import.meta.url))

export default {
  resolve: {
    alias: {
      '@shared': r('./src/shared'),
      electron: r('./test/auth/mocks/electron.ts'),
      'discord.js-selfbot-v13': r('./test/auth/mocks/selfbot.ts')
    }
  },
  test: {
    globals: true,
    include: ['test/auth/**/*.test.ts'],
    environment: 'node',
    setupFiles: [r('./test/auth/mocks/setup.ts')]
  }
}
