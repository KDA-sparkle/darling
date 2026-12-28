import { useEffect, useState } from 'react'
import { activeDecor, type Decor, type FestiveMode } from '@shared/festive'

/** Last known admin status; null until the main process has answered. */
export function useOwner(): boolean | null {
  const [owner, setOwner] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    let heard = false
    const off = window.identity?.onEvent((s) => {
      heard = true
      setOwner(s.ownerKnown === true)
    })
    void window.identity
      ?.getState()
      .then((s) => {
        // an event received meanwhile is newer than this answer
        if (alive && !heard) setOwner(s.ownerKnown === true)
      })
      .catch(() => {})
    return () => {
      alive = false
      off?.()
    }
  }, [])
  return owner
}

/**
 * The decor to show now. Re-read every second, so an app left open follows
 * midnight, a wake from sleep or a change of the PC clock.
 */
export function useDecor(mode: FestiveMode, picked: Decor): Decor | null {
  const owner = useOwner() === true
  const [, tick] = useState<Decor | null>(null)
  useEffect(() => {
    const check = (): void => tick(activeDecor(mode, picked, owner))
    check()
    const id = window.setInterval(check, 1000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', check)
    }
  }, [mode, picked, owner])
  return activeDecor(mode, picked, owner)
}
