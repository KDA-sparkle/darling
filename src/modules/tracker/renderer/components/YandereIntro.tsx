import { useEffect, useRef, useState } from 'react'

/**
 * Yandere intro: she has been waiting for you in the dark. A pair of glowing
 * eyes, a typed obsessive greeting over a heartbeat, then it fades into the app.
 * Shows once per launch; click or any key skips it. Reduced-motion shows the
 * final line and dismisses quickly.
 */
const LINES_FR = ['Te voilà enfin.', 'Je t’attendais…', 'Reste avec moi, cette fois ♡']
const LINES_EN = ['There you are.', 'I’ve been waiting…', 'Stay with me this time ♡']

export function YandereIntro({ lang, onDone }: { lang: 'fr' | 'en'; onDone: () => void }) {
  const lines = lang === 'fr' ? LINES_FR : LINES_EN
  const [text, setText] = useState('')
  const [gone, setGone] = useState(false)
  const doneRef = useRef(false)
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

  const dismiss = () => {
    if (doneRef.current) return
    doneRef.current = true
    setGone(true)
    setTimeout(onDone, 1000)
  }

  useEffect(() => {
    if (reduce) {
      setText(lines[lines.length - 1]!)
      const t = setTimeout(dismiss, 1400)
      return () => clearTimeout(t)
    }
    let li = 0
    let ci = 0
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      const line = lines[li]!
      if (ci <= line.length) {
        setText(line.slice(0, ci))
        ci++
        timer = setTimeout(tick, 55 + Math.random() * 45)
      } else if (li < lines.length - 1) {
        li++
        ci = 0
        timer = setTimeout(tick, 700)
      } else {
        timer = setTimeout(dismiss, 1500)
      }
    }
    timer = setTimeout(tick, 600)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = () => dismiss()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className={`yintro${gone ? ' gone' : ''}`} onClick={dismiss} role="presentation">
      <div className="yintro-inner">
        <svg className="yintro-eyes" width="200" height="78" viewBox="0 0 200 78" fill="none" aria-hidden="true">
          {[42, 158].map((cx) => (
            <g key={cx}>
              <ellipse cx={cx} cy="39" rx="30" ry="19" fill="rgb(8 1 5)" stroke="rgb(var(--accent) / 0.55)" strokeWidth="1.4" />
              <circle cx={cx} cy="39" r="11.5" fill="rgb(var(--accent))" />
              <circle cx={cx} cy="39" r="4.4" fill="rgb(10 0 6)" />
              <circle cx={cx + 4} cy="34.5" r="2.4" fill="rgb(255 255 255 / 0.9)" />
            </g>
          ))}
        </svg>
        <p className="yintro-line">
          {text}
          <span className="caret" />
        </p>
        <p className="yintro-sub">{lang === 'fr' ? 'clique pour entrer' : 'click to enter'}</p>
      </div>
    </div>
  )
}
