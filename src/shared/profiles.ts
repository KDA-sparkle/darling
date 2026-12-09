// Contract for the Multi-Profile Workspace module — save several named
// configurations of the app (theme, accent, language, density…) and switch
// between them in one click (gaming, work, moderation…). Fully local.

import type { Accent, Lang, Theme } from './settings'

// The subset of Settings a workspace profile captures (launchCount excluded).
export interface WsSettings {
  lang: Lang
  theme: Theme
  accent: Accent
  compact: boolean
  reduceMotion: boolean
  sidebarCollapsed: boolean
  minimizeToTray: boolean
}

export interface WsProfile {
  id: string
  name: string
  emoji: string
  settings: WsSettings
  createdAt: number
}

export const WS = {
  getProfiles: 'ws:getProfiles',
  saveProfile: 'ws:saveProfile',
  updateProfile: 'ws:updateProfile',
  deleteProfile: 'ws:deleteProfile',
  event: 'ws:event'
} as const

export interface WsApi {
  getProfiles(): Promise<WsProfile[]>
  saveProfile(name: string, emoji: string, settings: WsSettings): Promise<WsProfile[]>
  updateProfile(id: string, settings: WsSettings): Promise<WsProfile[]>
  deleteProfile(id: string): Promise<WsProfile[]>
  onEvent(cb: (list: WsProfile[]) => void): () => void
}

export const WS_SEED: Omit<WsProfile, 'id' | 'createdAt'>[] = [
  {
    name: 'Travail',
    emoji: '💼',
    settings: {
      lang: 'fr',
      theme: 'sober',
      accent: 'indigo',
      compact: true,
      reduceMotion: true,
      sidebarCollapsed: false,
      minimizeToTray: true
    }
  },
  {
    name: 'Gaming',
    emoji: '🎮',
    settings: {
      lang: 'fr',
      theme: 'yandere',
      accent: 'blood',
      compact: false,
      reduceMotion: false,
      sidebarCollapsed: false,
      minimizeToTray: true
    }
  },
  {
    name: 'Modération',
    emoji: '🛡️',
    settings: {
      lang: 'fr',
      theme: 'sober',
      accent: 'rose',
      compact: true,
      reduceMotion: false,
      sidebarCollapsed: true,
      minimizeToTray: true
    }
  }
]
