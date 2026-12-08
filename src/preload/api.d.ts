import type { SuiteApi } from '@shared/ipc'

declare global {
  interface Window {
    api: SuiteApi
  }
}

export {}
