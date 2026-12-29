import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Download, Trash2, Volume2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { Card, SectionTitle } from './ui'
import type { TtsProfile } from '@shared/ttsbot'
import type { TtsLocalState } from '@shared/ttsLocal'

const mb = (bytes: number): number => Math.round(bytes / 1_000_000)

/** The voices downloaded onto this computer: get them, try them, pick one for the server. */
export function TtsLocalVoice({ p, save }: { p: TtsProfile; save: (patch: Partial<TtsProfile>) => void }): ReactNode {
  const { t } = useApp()
  const [engines, setEngines] = useState<TtsLocalState[]>([])
  const [trying, setTrying] = useState('')
  const [trouble, setTrouble] = useState('')
  const audio = useRef<AudioContext | null>(null)

  useEffect(() => {
    void window.ttsvoice.state().then(setEngines)
    const off = window.ttsvoice.onEvent(setEngines)
    return () => {
      off()
      void audio.current?.close()
    }
  }, [])

  const listen = async (voice: string): Promise<void> => {
    setTrying(voice)
    setTrouble('')
    try {
      // Never online here: what is heard is the local voice, or the reason it failed.
      const r = await window.ttsbot.preview({ voice, speed: p.speed, volume: p.volume, online: false, text: t('tts.local.sample') })
      if (r.reason || !r.ok || !r.wav) return setTrouble(t(r.reason === 'local-slow' ? 'tts.local.slow' : 'tts.local.failed'))
      void audio.current?.close()
      const ctx = (audio.current = new AudioContext())
      const source = ctx.createBufferSource()
      source.buffer = await ctx.decodeAudioData(new Uint8Array(r.wav).buffer)
      source.connect(ctx.destination)
      source.start()
    } finally {
      setTrying('')
    }
  }

  return (
    <Card className="space-y-3">
      <SectionTitle title={t('tts.local.title')} hint={t('tts.local.hint')} />
      {engines.map((e) => {
        const percent = e.total ? Math.min(100, Math.floor((e.received / e.total) * 100)) : 0
        return (
          <div key={e.id} className="space-y-3">
            <ul className="space-y-2">
              {e.voices.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line/15 bg-base/40 px-3.5 py-2.5">
                  <div className="min-w-[160px] flex-1">
                    <div className="text-[13px] font-semibold text-ink">{v.label.split(' ')[0]}</div>
                    <div className="text-[11.5px] leading-relaxed text-muted">{t(`tts.local.about.${v.id.slice(2)}`)}</div>
                  </div>
                  {e.supported && e.status === 'installed' && (
                    <>
                      <button className="btn-quiet" disabled={!!trying} onClick={() => void listen(v.id)}>
                        <Volume2 className="size-4" /> {t(trying === v.id ? 'tts.loading' : 'tts.local.try')}
                      </button>
                      {p.voice === v.id ? (
                        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ok">
                          <Check className="size-4" /> {t('tts.local.chosen')}
                        </span>
                      ) : (
                        <button className="btn-ghost" onClick={() => save({ voice: v.id })}>
                          {t('tts.local.choose')}
                        </button>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>

            {!e.supported && <p className="text-[12px] text-warn">{t(e.broken ? 'tts.local.broken' : 'tts.local.unsupported')}</p>}
            {e.status === 'removing' && <p className="text-[12px] text-muted">{t('tts.local.removing')}</p>}
            {e.supported && e.status === 'downloading' && (
              <div className="space-y-2">
                <div className="h-2 overflow-hidden rounded-full bg-line/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                  <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] tabular-nums text-muted">
                    {t(percent === 100 ? 'tts.local.checking' : 'tts.local.progress', { done: mb(e.received), total: mb(e.total), percent })}
                  </span>
                  <button className="btn-quiet" onClick={() => void window.ttsvoice.cancel(e.id).then(setEngines)}>
                    <X className="size-4" /> {t('tts.local.cancel')}
                  </button>
                </div>
              </div>
            )}
            {e.supported && (e.status === 'absent' || e.status === 'partial') && (
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn-primary" onClick={() => void window.ttsvoice.download(e.id).then(setEngines)}>
                  <Download className="size-4" />
                  {e.status === 'partial'
                    ? t('tts.local.resume', { n: mb(e.total - e.received) })
                    : t('tts.local.download', { n: mb(e.total) })}
                </button>
                {e.status === 'partial' && (
                  <button className="btn-quiet" onClick={() => void window.ttsvoice.remove(e.id).then(setEngines)}>
                    <Trash2 className="size-4" /> {t('tts.local.discard')}
                  </button>
                )}
              </div>
            )}
            {e.error && <p className="text-[12px] text-danger">{t(`tts.local.error.${e.error}`, { n: mb(e.needed) })}</p>}
            {e.status === 'installed' && (
              <button className="btn-quiet hover:!text-danger" onClick={() => void window.ttsvoice.remove(e.id).then(setEngines)}>
                <Trash2 className="size-4" /> {t('tts.local.remove', { n: mb(e.total) })}
              </button>
            )}
            {e.status !== 'installed' && e.voices.some((v) => v.id === p.voice) && (
              <p className="text-[12px] text-warn">{t('tts.local.chosenMissing')}</p>
            )}
          </div>
        )
      })}
      {trouble && <p className="text-[12px] text-danger">{trouble}</p>}
      <p className="text-[11px] text-faint">{t('tts.local.credit')}</p>
    </Card>
  )
}
