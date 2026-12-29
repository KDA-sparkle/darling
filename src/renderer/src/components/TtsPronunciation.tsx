// The pronunciation list of one bot: "word" and how to say it. Its own component,
// so that any page can show it next to a bot's voice settings.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Plus, Trash2, Volume2 } from 'lucide-react'
import {
  TTS_MAX_SAY_CHARS,
  TTS_MAX_WORD_CHARS,
  TTS_MAX_WORDS,
  TTS_SAYABLE,
  TTS_WORD,
  wordKey,
  type TtsProfile,
  type TtsState,
  type TtsWord
} from '@shared/ttsbot'
import { useApp } from '../lib/store'
import { Card, SectionTitle } from './ui'

export function TtsPronunciation({ p, words, onState }: { p: TtsProfile; words: TtsWord[]; onState: (s: TtsState) => void }): ReactNode {
  const { t } = useApp()
  const [rows, setRows] = useState<TtsWord[]>(words)
  const [word, setWord] = useState('')
  const [say, setSay] = useState('')
  const [failed, setFailed] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  // The saved list wins whenever it changes, or when another bot is shown.
  const saved = JSON.stringify(words)
  useEffect(() => setRows(words), [p.botId, saved])
  useEffect(() => () => void audio.current?.close(), [])

  const save = (next: TtsWord[]): void => void window.ttsbot.saveWords(p.botId, next).then(onState)

  const listen = async (text: string): Promise<void> => {
    setFailed(false)
    const r = await window.ttsbot.preview({ voice: p.voice, speed: p.speed, volume: p.volume, online: p.online, text })
    if (!r.ok || !r.wav) return setFailed(true)
    void audio.current?.close()
    const ctx = (audio.current = new AudioContext())
    const source = ctx.createBufferSource()
    source.buffer = await ctx.decodeAudioData(new Uint8Array(r.wav).buffer)
    source.connect(ctx.destination)
    source.start()
  }

  const edit = (i: number, patch: Partial<TtsWord>): void => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  /** A change is kept when the field is left; an unusable one gives the saved value back. */
  const commit = (): void => {
    if (JSON.stringify(rows) === saved) return
    if (rows.some((r) => !TTS_WORD.test(r.word.trim()) || !TTS_SAYABLE.test(r.say))) setRows(words)
    else save(rows)
  }

  const known = words.some((w) => wordKey(w.word) === wordKey(word.trim()))
  const full = words.length >= TTS_MAX_WORDS && !known
  const usable = TTS_WORD.test(word.trim()) && TTS_SAYABLE.test(say)
  const add = (): void => {
    if (!usable || full) return
    save([...words, { word: word.trim(), say: say.trim() }])
    setWord('')
    setSay('')
  }

  const listenButton = (text: string): ReactNode => (
    <button className="btn-ghost shrink-0" disabled={!text.trim()} onClick={() => void listen(text)} title={t('tts.listen')} aria-label={t('tts.listen')}>
      <Volume2 className="size-4" />
    </button>
  )
  const field = (value: string, max: number, label: string, change: (v: string) => void, enter: () => void): ReactNode => (
    <input
      className="input min-w-0 flex-1"
      value={value}
      maxLength={max}
      placeholder={label}
      aria-label={label}
      onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && enter()}
      onBlur={commit}
    />
  )

  return (
    <Card className="space-y-3">
      <SectionTitle title={t('tts.pron.title')} hint={t('tts.pron.hint')} />
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          {field(r.word, TTS_MAX_WORD_CHARS, t('tts.pron.word'), (v) => edit(i, { word: v }), commit)}
          {field(r.say, TTS_MAX_SAY_CHARS, t('tts.pron.say'), (v) => edit(i, { say: v }), commit)}
          {listenButton(r.say)}
          <button className="btn-ghost shrink-0 hover:!text-danger" onClick={() => save(words.filter((_w, k) => k !== i))} title={t('tts.pron.remove')} aria-label={t('tts.pron.remove')}>
            <Trash2 className="size-4" />
          </button>
        </div>
      ))}
      {!rows.length && <p className="text-[12px] text-faint">{t('tts.pron.empty')}</p>}
      <div className="flex items-center gap-2 border-t border-line/[0.06] pt-3">
        {field(word, TTS_MAX_WORD_CHARS, t('tts.pron.word'), setWord, add)}
        {field(say, TTS_MAX_SAY_CHARS, t('tts.pron.say'), setSay, add)}
        {listenButton(say)}
        <button className="btn-quiet shrink-0" disabled={!usable || full} onClick={add}>
          <Plus className="size-4" /> {t('tts.pron.add')}
        </button>
      </div>
      {!!word.trim() && !TTS_WORD.test(word.trim()) && <p className="text-[12px] text-warn">{t('tts.pron.oneWord')}</p>}
      {full && <p className="text-[12px] text-warn">{t('tts.pron.full')}</p>}
      {failed && <p className="text-[12px] text-danger">{t('tts.listen.failed')}</p>}
    </Card>
  )
}
