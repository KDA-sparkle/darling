import type { Api as TrackerApi } from '@tracker-shared/ipc'

declare global {
  interface Window {
    dqm: TrackerApi
  }
}

export {}
