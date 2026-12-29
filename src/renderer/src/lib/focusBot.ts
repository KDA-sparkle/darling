import { useEffect, useState } from 'react'

// The bot a module page is opened for, set by its Bot Hub card.
let pending: string | null = null

export const setFocusBot = (botId: string): void => {
  pending = botId
}

/** Read once by the page that opens: the next visit starts as usual. */
export function useFocusBot(): string | null {
  const [botId] = useState(() => pending)
  useEffect(() => {
    pending = null
  }, [])
  return botId
}

/** The entries of this bot first. */
export const botFirst = <T extends { botId: string }>(list: T[], botId: string | null): T[] =>
  botId ? [...list].sort((a, b) => Number(b.botId === botId) - Number(a.botId === botId)) : list
