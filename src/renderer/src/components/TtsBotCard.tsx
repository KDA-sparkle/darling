import { useState, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { useApp } from '../lib/store'
import { setFocusBot } from '../lib/focusBot'
import { AddServer, ProfileTabs, TtsProfilePanel, TtsRequirements, keyOf, useTts } from './TtsSettings'

/** Every TTS setting of one bot, on its Bot Hub card. */
export function TtsBotCard({ botId, on }: { botId: string; on: boolean }): ReactNode {
  const { t, navigate } = useApp()
  const { s, setS, voices } = useTts()
  const [selected, setSelected] = useState('')
  const [adding, setAdding] = useState(false)

  if (!s) return null

  const profiles = s.profiles.filter((x) => x.botId === botId)
  const p = profiles.find((x) => keyOf(x) === selected) ?? profiles[0]
  const pick = (key: string): void => {
    setSelected(key)
    setAdding(false)
  }

  return (
    <div className="space-y-4">
      {!on && !!profiles.length && <p className="text-[12.5px] text-warn">{t('bh.tts.off')}</p>}
      <TtsRequirements />
      {p && <ProfileTabs s={s} profiles={profiles} p={p} onPick={pick} onAdd={() => setAdding(true)} />}
      {(adding || !p) && <AddServer s={s} onlyBot={botId} onCancel={p ? () => setAdding(false) : undefined} onAdded={pick} />}
      {p && !adding && <TtsProfilePanel key={keyOf(p)} s={s} p={p} voices={voices} onState={setS} />}
      <button
        className="btn-ghost"
        onClick={() => {
          setFocusBot(botId)
          navigate('ttsbot')
        }}
      >
        {t('bh.page')} <ArrowRight className="size-4" />
      </button>
    </div>
  )
}
