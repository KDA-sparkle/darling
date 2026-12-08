import { useState } from 'react'
import { newId } from '@tracker-shared/defaults'
import type { SettingsPatch } from '@tracker-shared/ipc'
import type { Settings } from '@tracker-shared/schemas'
import { Icon } from '../components/Icons'
import { Confirm, Field, PageHeader, Panel, Select, Toggle, cx } from '../components/ui'
import { useApp } from '../lib/store'
import { NotificationSettings } from './Notifications'

const ACCENTS: Settings['accent'][] = ['yandere', 'violet', 'magenta', 'cyan', 'emerald']
const SWATCH: Record<Settings['accent'], string> = {
  yandere: 'rgb(255 92 162)',
  violet: 'rgb(168 112 255)',
  magenta: 'rgb(236 102 214)',
  cyan: 'rgb(72 214 240)',
  emerald: 'rgb(80 224 160)'
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3">
      <span>
        <span className="block font-medium">{title}</span>
        {hint && <span className="block text-[12px] text-faint">{hint}</span>}
      </span>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

export function SettingsPage() {
  const { state, t, call, toast } = useApp()
  const s = state.settings
  const update = (patch: SettingsPatch) => call('settings:update', patch)
  const [confirm, setConfirm] = useState<null | 'reset' | 'clear' | 'replace'>(null)
  const [scName, setScName] = useState('')
  const customTemplates = state.templates.filter((x) => !x.builtIn)

  const doImport = async (mode: 'merge' | 'replace') => {
    const r = await call('data:import', { mode })
    if (r?.ok) toast('ok', t('settings.imported', { v: r.summary ?? '' }))
    else if (r && r.reason !== 'cancelled') toast('error', r.message ?? t('common.invalidFile'))
  }

  return (
    <>
      <PageHeader title={t('nav.settings')} subtitle={t('settings.subtitle')} />
      <div className="grid grid-cols-2 gap-5 max-[1150px]:grid-cols-1">
        <Panel title={t('settings.appearance')} icon="Sparkle">
          <div className="divide-y divide-line/[0.05]">
            <Row title={t('settings.language')}>
              <Select
                className="!w-40"
                label={t('settings.language')}
                value={s.language}
                onChange={(v) => update({ language: v })}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'fr', label: 'Français' }
                ]}
              />
            </Row>
            <Row title={t('settings.theme')} hint="Suite → Settings">
              <span className="text-[12px] text-faint">★</span>
            </Row>
          </div>
        </Panel>

        <Panel title={t('settings.planning')} icon="Route">
          <div className="divide-y divide-line/[0.05]">
            <Row title={t('settings.defaultEstimate')} hint={t('settings.defaultEstimateHint')}>
              <input
                type="number"
                min={0}
                max={10000}
                className="input !w-28"
                aria-label={t('settings.defaultEstimate')}
                value={s.defaultEstimateMinutes}
                onChange={(e) => update({ defaultEstimateMinutes: Math.max(0, Math.min(10000, Math.round(Number(e.target.value) || 0))) })}
              />
            </Row>
            <Row title={t('settings.soonThreshold')} hint={t('settings.soonThresholdHint')}>
              <input
                type="number"
                min={1}
                max={72}
                className="input !w-28"
                aria-label={t('settings.soonThreshold')}
                value={s.soonThresholdHours}
                onChange={(e) => update({ soonThresholdHours: Math.max(1, Math.min(72, Math.round(Number(e.target.value) || 1))) })}
              />
            </Row>
            <Row title={t('settings.startup')} hint={t('settings.startupHint')}>
              <Toggle label={t('settings.startup')} checked={s.launchAtStartup} onChange={(v) => update({ launchAtStartup: v })} />
            </Row>
            <Row title={t('settings.tray')} hint={t('settings.trayHint')}>
              <Toggle label={t('settings.tray')} checked={s.minimizeToTray} onChange={(v) => update({ minimizeToTray: v })} />
            </Row>
          </div>
        </Panel>

        <Panel title={t('notif.settings')} icon="Bell">
          <NotificationSettings />
        </Panel>

        <Panel title={t('settings.shortcuts')} icon="Rocket">
          <p className="mb-3 text-[12px] text-faint">{t('settings.shortcutsHint')}</p>
          <ul className="mb-3 space-y-1.5">
            {s.launchShortcuts.map((sc) => (
              <li key={sc.id} className="flex items-center gap-3 rounded-lg border border-line/[0.06] bg-bg/40 px-3 py-2">
                <Icon.Rocket size={15} className="text-accent" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px]">{sc.name}</span>
                  <span className="block truncate font-mono text-[11px] text-faint">{sc.path}</span>
                </span>
                <button className="btn-quiet !p-1.5 hover:!text-danger" aria-label={t('common.remove')} onClick={() => update({ launchShortcuts: s.launchShortcuts.filter((x) => x.id !== sc.id) })}>
                  <Icon.Trash size={14} />
                </button>
              </li>
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault()
              const name = scName.trim()
              if (!name) return toast('error', t('settings.shortcutNameRequired'))
              const r = await call('shortcut:pick')
              if (!r) return
              if (r.error) return toast('error', r.error)
              if (!r.path) return
              if (await update({ launchShortcuts: [...s.launchShortcuts, { id: newId(), name: name.slice(0, 80), path: r.path }] })) {
                setScName('')
                toast('ok', t('settings.shortcutAdded'))
              }
            }}
          >
            <input className="input" value={scName} maxLength={80} placeholder={t('settings.shortcutName')} aria-label={t('settings.shortcutName')} onChange={(e) => setScName(e.target.value)} />
            <button className="btn-ghost" type="submit">
              <Icon.Plus size={14} />
              {t('settings.chooseFile')}
            </button>
          </form>
        </Panel>

        <Panel title={t('settings.data')} icon="Download">
          <div className="divide-y divide-line/[0.05]">
            <Row title={t('settings.export')} hint={t('settings.exportHint')}>
              <button
                className="btn-ghost"
                onClick={async () => {
                  const r = await call('data:export')
                  if (r?.ok) toast('ok', t('common.exported'))
                }}
              >
                <Icon.Download size={14} />
                {t('settings.exportBtn')}
              </button>
            </Row>
            <Row title={t('settings.import')} hint={t('settings.importHint')}>
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={() => doImport('merge')}>
                  <Icon.Upload size={14} />
                  {t('settings.importMerge')}
                </button>
                <button className="btn-ghost" onClick={() => setConfirm('replace')}>
                  {t('settings.importReplace')}
                </button>
              </div>
            </Row>
            <Row title={t('settings.resetSettings')} hint={t('settings.resetSettingsHint')}>
              <button className="btn-ghost" onClick={() => setConfirm('reset')}>
                {t('settings.resetBtn')}
              </button>
            </Row>
            <Row title={t('settings.clearData')} hint={t('settings.clearDataHint')}>
              <button className="btn-danger" onClick={() => setConfirm('clear')}>
                <Icon.Trash size={14} />
                {t('settings.clearBtn')}
              </button>
            </Row>
          </div>
          {customTemplates.length > 0 && (
            <div className="mt-4">
              <span className="label mb-2 block">{t('settings.templates')}</span>
              <ul className="space-y-1">
                {customTemplates.map((tpl) => (
                  <li key={tpl.id} className="flex items-center justify-between text-[12.5px]">
                    <span>{tpl.name}</span>
                    <button className="btn-quiet !p-1 hover:!text-danger" aria-label={t('common.remove')} onClick={() => call('template:delete', tpl.id)}>
                      <Icon.X size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel title={t('settings.integration')} icon="Shield">
          <div className="space-y-3 text-[12.5px] text-muted">
            <p className="flex items-center gap-2">
              <span className="chip border-info/30 bg-info/10 text-info">{t('settings.integrationMode')}</span>
            </p>
            <p>{t('settings.integrationBody')}</p>
            <Field label={t('settings.integrationStatus')}>
              <p className="rounded-lg border border-dashed border-line/15 px-3 py-2 text-faint">{t('settings.integrationNone')}</p>
            </Field>
          </div>
        </Panel>

        <Panel title={t('settings.privacy')} icon="Lock" className="col-span-full">
          <ul className="grid grid-cols-2 gap-x-8 gap-y-2 text-[12.5px] text-muted max-[900px]:grid-cols-1">
            {(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] as const).map((k) => (
              <li key={k} className="flex gap-2">
                <Icon.Check size={14} className="mt-0.5 shrink-0 text-ok" />
                {t(`privacy.${k}`)}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {confirm === 'reset' && (
        <Confirm title={t('settings.resetSettings')} body={t('settings.resetConfirm')} confirmLabel={t('settings.resetBtn')} onClose={() => setConfirm(null)} onConfirm={() => call('settings:reset')} />
      )}
      {confirm === 'clear' && (
        <Confirm
          danger
          title={t('settings.clearData')}
          body={t('settings.clearConfirm')}
          confirmLabel={t('settings.clearBtn')}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            if (await call('quests:clear')) toast('ok', t('settings.cleared'))
          }}
        />
      )}
      {confirm === 'replace' && (
        <Confirm danger title={t('settings.importReplace')} body={t('settings.replaceConfirm')} confirmLabel={t('settings.importReplace')} onClose={() => setConfirm(null)} onConfirm={() => doImport('replace')} />
      )}
    </>
  )
}
