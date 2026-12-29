import { useState, type ReactNode } from 'react'
import { Pause, Play, Volume2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { useFocusBot } from '../lib/focusBot'
import { HeldBots } from '../components/HeldBots'
import { PageHeader } from '../components/ui'
import { AddServer, ProfileTabs, TtsProfilePanel, TtsRequirements, keyOf, useTts } from '../components/TtsSettings'

export function TtsBot(): ReactNode {
  const { t } = useApp()
  const { s, setS, voices } = useTts()
  const [selected, setSelected] = useState('')
  const [adding, setAdding] = useState(false)
  const focusBot = useFocusBot()

  if (!s) return null

  const p = s.profiles.find((x) => keyOf(x) === selected) ?? s.profiles.find((x) => x.botId === focusBot) ?? s.profiles[0]
  const needsContent = s.problems.some((x) => p && x.botId === p.botId && x.code === 'intents' && (x.guildId === p.guildId || !x.guildId))

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<Volume2 className="size-6" />}
        title={t('mod.ttsbot.name')}
        subtitle={t('mod.ttsbot.desc')}
        actions={
          <button className={s.running ? 'btn-ghost' : 'btn-primary'} onClick={() => void window.ttsbot.setRunning(!s.running).then(setS)}>
            {s.running ? <Pause className="size-4" /> : <Play className="size-4" />} {t(s.running ? 'tts.stopModule' : 'tts.startModule')}
          </button>
        }
      />

      <TtsRequirements />
      <HeldBots module="ttsbot" />
      {needsContent && <div className="panel border border-danger/40 p-4 text-[12.5px] text-danger">{t('tts.problem.intents')}</div>}
      {!s.running && !!s.profiles.length && <div className="panel border border-warn/30 p-3 text-[12.5px] text-warn">{t('tts.off')}</div>}

      {!!s.profiles.length && (
        <ProfileTabs
          s={s}
          profiles={s.profiles}
          p={p}
          onPick={(key) => {
            setSelected(key)
            setAdding(false)
          }}
          onAdd={() => setAdding(true)}
        />
      )}

      {(adding || !p) && (
        <AddServer
          s={s}
          onCancel={p ? () => setAdding(false) : undefined}
          onAdded={(key) => {
            setSelected(key)
            setAdding(false)
          }}
        />
      )}

      {p && !adding && <TtsProfilePanel key={keyOf(p)} s={s} p={p} voices={voices} onState={setS} split />}
    </div>
  )
}
