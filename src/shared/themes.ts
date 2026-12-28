// Contract for the Theme Workshop module, design custom color themes (CSS
// variable overrides), preview them live, save/apply/export them. Fully local.

// Each value is a space-separated "r g b" triplet, matching the app's tokens.
export interface ThVars {
  bg: string
  surface: string
  raised: string
  ink: string
  muted: string
  faint: string
  accent: string
  accent2: string
  ok: string
  warn: string
  danger: string
}

export interface ThTheme {
  id: string
  name: string
  vars: ThVars
  createdAt: number
}

export interface ThState {
  themes: ThTheme[]
  activeId: string | null
}

export const TH = {
  getState: 'th:getState',
  save: 'th:save',
  update: 'th:update',
  remove: 'th:remove',
  setActive: 'th:setActive',
  importThemes: 'th:import',
  event: 'th:event'
} as const

export interface ThApi {
  getState(): Promise<ThState>
  save(name: string, vars: ThVars): Promise<ThState>
  update(id: string, name: string, vars: ThVars): Promise<ThState>
  remove(id: string): Promise<ThState>
  setActive(id: string | null): Promise<ThState>
  importThemes(list: { name: string; vars: ThVars }[]): Promise<ThState>
  onEvent(cb: (s: ThState) => void): () => void
}

/** English names of the seeded themes, in the same order. */
export const TH_SEED_NAMES_EN = ['Ocean night', 'Forest']

export const TH_SEED: Omit<ThTheme, 'id' | 'createdAt'>[] = [
  {
    name: 'Nuit océan',
    vars: {
      bg: '8 12 20',
      surface: '14 20 32',
      raised: '22 31 48',
      ink: '226 236 248',
      muted: '148 166 190',
      faint: '98 116 140',
      accent: '56 189 248',
      accent2: '14 165 233',
      ok: '52 211 153',
      warn: '251 191 84',
      danger: '248 113 113'
    }
  },
  {
    name: 'Forêt',
    vars: {
      bg: '10 15 12',
      surface: '16 24 19',
      raised: '24 36 28',
      ink: '230 240 232',
      muted: '150 172 158',
      faint: '100 120 106',
      accent: '52 211 153',
      accent2: '16 185 129',
      ok: '134 239 172',
      warn: '251 191 84',
      danger: '248 113 113'
    }
  }
]
