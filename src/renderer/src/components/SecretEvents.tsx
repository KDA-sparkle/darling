import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../lib/store'
import { useYanLife } from '../lib/yanlife'

// Rare hidden moments under the yandere theme. Some are triggered by deliberate
// combos (the Konami code, typing her name), some by the clock (3:33), some by
// devotion (100% affection), and a faint few fire at random. Each shows a brief
// full-screen whisper; the deliberate ones are recorded in life.secrets.

const KONAMI = [
  'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'
]
const RARE_KEYS = ['yan.secret.rare1', 'yan.secret.rare2', 'yan.secret.rare3']

export function SecretEvents(): ReactNode {
  const { t, yandere, settings } = useApp()
  const { unlockSecret, life } = useYanLife()
  const [active, setActive] = useState<{ line: string; secret: boolean } | null>(null)
  const busy = useRef(false)
  const konamiPos = useRef(0)
  const typed = useRef('')
  const timer = useRef<number | null>(null)

  const dismiss = useCallback((): void => {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    setActive(null)
    busy.current = false
  }, [])

  const fire = useCallback(
    (line: string, secretId?: string): void => {
      if (busy.current) return
      busy.current = true
      if (secretId) unlockSecret(secretId)
      setActive({ line, secret: !!secretId })
      // Still auto-fades on its own, but a single click/keypress closes it now.
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(dismiss, 5000)
    },
    [unlockSecret, dismiss]
  )

  // Dismiss on the first click or keypress anywhere. Armed after a short beat so
  // the very interaction that triggered it (a click, a typed letter) can't close
  // it on the same tick.
  useEffect(() => {
    if (!active) return
    let armed = false
    const arm = window.setTimeout(() => {
      armed = true
    }, 180)
    const onInteract = (): void => {
      if (armed) dismiss()
    }
    window.addEventListener('pointerdown', onInteract)
    window.addEventListener('keydown', onInteract)
    return () => {
      window.clearTimeout(arm)
      window.removeEventListener('pointerdown', onInteract)
      window.removeEventListener('keydown', onInteract)
    }
  }, [active, dismiss])

  // keyboard combos: Konami code + typing her name
  useEffect(() => {
    if (!yandere) return
    const onKey = (e: KeyboardEvent): void => {
      // Konami
      const want = KONAMI[konamiPos.current]
      if (e.key === want || e.key.toLowerCase() === want) {
        konamiPos.current++
        if (konamiPos.current >= KONAMI.length) {
          konamiPos.current = 0
          fire(t('yan.secret.konami'), 'konami')
        }
      } else {
        konamiPos.current = e.key === KONAMI[0] ? 1 : 0
      }
      // "darling" typed anywhere (ignore when in a text field is not needed, it
      // only reacts to the exact word landing in the rolling buffer)
      if (/^[a-zA-Z]$/.test(e.key)) {
        typed.current = (typed.current + e.key.toLowerCase()).slice(-12)
        if (typed.current.endsWith('darling')) {
          typed.current = ''
          fire(t('yan.secret.whisperer'), 'whisperer')
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [yandere, t, fire])

  // the witching hour (03:33) + faint random whispers
  useEffect(() => {
    if (!yandere) return
    const check = (): void => {
      const d = new Date()
      if (d.getHours() === 3 && d.getMinutes() === 33) {
        fire(t('yan.secret.witching'), 'witching')
        return
      }
      // ~6% chance each tick for an ambient rare line (no unlock)
      if (Math.random() < 0.06) {
        fire(t(RARE_KEYS[Math.floor(Math.random() * RARE_KEYS.length)]))
      }
    }
    const iv = window.setInterval(check, 95_000)
    return () => window.clearInterval(iv)
  }, [yandere, t, fire])

  // total devotion
  useEffect(() => {
    if (!yandere) return
    if (life.affection >= 100 && !life.secrets.includes('devotion')) {
      fire(t('yan.secret.devotion'), 'devotion')
    }
  }, [yandere, life.affection, life.secrets, t, fire])

  if (!yandere || !active) return null

  return (
    <div className="yan-secret" aria-hidden>
      <div className={`yan-secret-card font-love${settings.reduceMotion ? ' no-anim' : ''}`}>
        <div className="yan-secret-tag">♡ {t('yan.secret.title')} ♡</div>
        <p className="yan-secret-line">{active.line}</p>
        {active.secret && <div className="yan-secret-found">{t('yan.secret.found')}</div>}
        <div className="yan-secret-hint">{t('yan.secret.dismiss')}</div>
      </div>
    </div>
  )
}
