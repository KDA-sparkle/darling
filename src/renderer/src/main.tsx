import type { ReactNode } from 'react'
import './styles.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AppProvider } from './lib/store'
import { YanLifeProvider } from './lib/yanlife'
import { Shell } from './components/Shell'
import type { AppInfo, VaultEntryMeta } from '@shared/ipc'
import type { Settings } from '@shared/settings'

function Boot(): ReactNode {
  const [data, setData] = useState<{ info: AppInfo; settings: Settings; vault: VaultEntryMeta[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([window.api.getAppInfo(), window.api.getSettings(), window.api.vault.list()])
      .then(([info, settings, vault]) => setData({ info, settings, vault }))
      .catch((e) => setError(String(e?.message ?? e)))
  }, [])

  if (error)
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-[13px] text-danger">
        {error}
      </div>
    )
  if (!data)
    return (
      <div className="flex h-full items-center justify-center">
        <span className="size-7 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
      </div>
    )

  return (
    <AppProvider info={data.info} initialSettings={data.settings} initialVault={data.vault}>
      <YanLifeProvider>
        <Shell />
      </YanLifeProvider>
    </AppProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boot />
  </StrictMode>
)
