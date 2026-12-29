// Le log fichier est remplacé par un tableau : les tests lisent les événements
// émis et vérifient qu'aucun secret n'y passe.
import { setDiagnosticsSink, type AuthEvent } from '../../../src/main/auth/diagnostics'

vi.mock('../../../src/main/logging', () => {
  const noop = (): void => undefined
  const ml = { info: noop, warn: noop, error: noop, debug: noop }
  return { moduleLog: () => ml, setupLogging: noop, logStep: noop, guard: (_n: string, fn: () => unknown) => fn(), log: ml }
})

const g = globalThis as unknown as { authEvents: AuthEvent[]; authLines: string[] }
g.authEvents = []
g.authLines = []
setDiagnosticsSink((line: string) => {
  g.authLines.push(line)
  g.authEvents.push(JSON.parse(line) as AuthEvent)
})
