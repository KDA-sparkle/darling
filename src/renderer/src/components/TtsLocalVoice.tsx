import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Download, Lock, Trash2, Volume2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { Card, SectionTitle } from './ui'
import { FREE_VOICES, LOCKED_VOICES } from '@shared/ttsCatalogue'
import type { TtsProfile } from '@shared/ttsbot'
import type { TtsLocalState } from '@shared/ttsLocal'

const mb = (bytes: number): number => Math.round(bytes / 1_000_000)
const slug = (id: string): string => id.slice(2)

const ROW = 'flex flex-col gap-2 rounded-xl border border-line/15 bg-base/40 px-3.5 py-2.5'
const LIST = 'grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]'
const GROUP = 'text-[12px] font-bold uppercase tracking-wide text-ink'
const LINK = 'text-[12px] font-semibold text-accent underline underline-offset-2'

/** The licence of an engine, to be accepted before its first download. */
function Licence({ e, onState }: { e: TtsLocalState; onState: (s: TtsLocalState[]) => void }): ReactNode {
  const { t } = useApp()
  const [agreed, setAgreed] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const needed = e.licence === 'needed'
  const left = e.status === 'partial' ? e.total - e.received : e.total

  const start = async (): Promise<void> => {
    if (needed) await window.ttsvoice.accept(e.id)
    onState(await window.ttsvoice.download(e.id))
  }
  const read = async (): Promise<void> => {
    setText(text === null ? (await window.ttsvoice.licence(e.id)) || t('tts.licence.missing') : null)
  }
  const downloadable = e.supported && (e.status === 'absent' || e.status === 'partial')

  return (
    <div className="space-y-2">
      {downloadable && needed && (
        <>
          <p className="text-[12px] leading-relaxed text-muted">{t('tts.licence.body')}</p>
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-ink">
            <input type="checkbox" className="size-4 accent-[rgb(var(--accent))]" checked={agreed} onChange={(ev) => setAgreed(ev.target.checked)} />
            {t('tts.licence.accept')}
          </label>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {downloadable && (
          <button className="btn-primary" disabled={needed && !agreed} onClick={() => void start()}>
            <Download className="size-4" />
            {t(e.status === 'partial' ? 'tts.local.resume' : 'tts.local.download', { n: mb(left) })}
          </button>
        )}
        {downloadable && e.status === 'partial' && (
          <button className="btn-quiet" onClick={() => void window.ttsvoice.remove(e.id).then(onState)}>
            <Trash2 className="size-4" /> {t('tts.local.discard')}
          </button>
        )}
        {e.licence && (
          <button className={LINK} aria-expanded={text !== null} onClick={() => void read()}>
            {t(text === null ? 'tts.licence.read' : 'tts.licence.close')}
          </button>
        )}
      </div>
      {text !== null && (
        <pre tabIndex={0} className="max-h-60 overflow-auto whitespace-pre-wrap rounded-xl border border-line/15 bg-base/60 p-3 text-[11px] leading-relaxed text-muted">
          {text}
        </pre>
      )}
    </div>
  )
}

/** One list of every natural voice: the free ones to get, try and pick, the locked ones to hear about. */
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
    <Card className="space-y-4">
      <SectionTitle title={t('tts.local.title')} hint={t('tts.local.hint')} />
      <h3 className={GROUP}>{t('tts.cat.free')}</h3>
      {engines.map((e) => {
        const percent = e.total ? Math.min(100, Math.floor((e.received / e.total) * 100)) : 0
        const usable = e.supported && e.status === 'installed'
        return (
          <div key={e.id} className="space-y-2">
            <p className="text-[12px] leading-relaxed text-muted">{t(`tts.local.engine.${e.id}`)}</p>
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
            <Licence e={e} onState={setEngines} />
            {e.error && <p className="text-[12px] text-danger">{t(`tts.local.error.${e.error}`, { n: mb(e.needed) })}</p>}
            {e.status !== 'installed' && e.voices.some((v) => v.id === p.voice) && (
              <p className="text-[12px] text-warn">{t('tts.local.chosenMissing')}</p>
            )}
            <ul className={LIST}>
              {FREE_VOICES.filter((v) => v.engine === e.id).map((v) => (
                <li key={v.id} className={ROW}>
                  <div>
                    <div className="text-[13px] font-semibold text-ink">{v.name}</div>
                    <div className="text-[11.5px] leading-relaxed text-muted">{t(`tts.local.about.${slug(v.id)}`)}</div>
                  </div>
                  {usable && (
                    <div className="mt-auto flex flex-wrap items-center gap-2">
                      <button className="btn-quiet" disabled={!!trying} aria-label={t('tts.local.try.aria', { name: v.name })} onClick={() => void listen(v.id)}>
                        <Volume2 className="size-4" /> {t(trying === v.id ? 'tts.loading' : 'tts.local.try')}
                      </button>
                      {p.voice === v.id ? (
                        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ok">
                          <Check className="size-4" /> {t('tts.local.chosen')}
                        </span>
                      ) : (
                        <button className="btn-ghost" aria-label={t('tts.local.choose.aria', { name: v.name })} onClick={() => save({ voice: v.id })}>
                          {t('tts.local.choose')}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {e.status === 'installed' && (
              <button className="btn-quiet hover:!text-danger" onClick={() => void window.ttsvoice.remove(e.id).then(setEngines)}>
                <Trash2 className="size-4" /> {t('tts.local.remove', { n: mb(e.total) })}
              </button>
            )}
          </div>
        )
      })}
      {trouble && <p className="text-[12px] text-danger">{trouble}</p>}

      <div className="space-y-2 border-t border-line/15 pt-3">
        <h3 className={GROUP}>{t('tts.cat.locked')}</h3>
        <p className="text-[12px] leading-relaxed text-muted">{t('tts.cat.locked.hint')}</p>
        <ul className={LIST}>
          {LOCKED_VOICES.map((v) => (
            <li key={v.id} className={ROW}>
              <div>
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                  <Lock className="size-3.5 shrink-0" aria-hidden />
                  <span className="sr-only">{t('tts.cat.lockedTag')}</span>
                  {v.name}
                  <span className="ml-auto rounded-full border border-line/20 px-2 py-0.5 text-[10.5px] text-muted">{t('tts.cat.soon')}</span>
                </div>
                <div className="text-[11.5px] text-muted">{v.provider}</div>
                <div className="text-[11.5px] leading-relaxed text-muted">{t(`tts.locked.about.${slug(v.id)}`)}</div>
              </div>
              <button
                className="btn-ghost mt-auto self-start"
                aria-label={t('tts.cat.listen.aria', { name: v.name, provider: v.provider })}
                onClick={() => void window.ttsvoice.listen(v.id)}
              >
                <Volume2 className="size-4" /> {t('tts.cat.listen')}
              </button>
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-faint">{t('tts.cat.marks')}</p>
      </div>
      <p className="text-[11px] text-faint">{t('tts.local.credit')}</p>
    </Card>
  )
}
