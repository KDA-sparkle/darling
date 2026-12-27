import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, Download, Palette, RotateCcw, Save, Trash2, Upload } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, Field, PageHeader, SectionTitle } from '../components/ui'
import { applyThemeVars, hexToTriplet, readCurrentVars, tripletToHex } from '../lib/theme'
import type { ThState, ThTheme, ThVars } from '@shared/themes'
import { appNotify } from '../lib/appNotify'

const FIELDS: { key: keyof ThVars; labelKey: string }[] = [
  { key: 'bg', labelKey: 'th.f.bg' },
  { key: 'surface', labelKey: 'th.f.surface' },
  { key: 'raised', labelKey: 'th.f.raised' },
  { key: 'ink', labelKey: 'th.f.ink' },
  { key: 'muted', labelKey: 'th.f.muted' },
  { key: 'faint', labelKey: 'th.f.faint' },
  { key: 'accent', labelKey: 'th.f.accent' },
  { key: 'accent2', labelKey: 'th.f.accent2' },
  { key: 'ok', labelKey: 'th.f.ok' },
  { key: 'warn', labelKey: 'th.f.warn' },
  { key: 'danger', labelKey: 'th.f.danger' }
]

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function ThemeWorkshop(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<ThState>({ themes: [], activeId: null })
  const [draft, setDraft] = useState<ThVars>(() => readCurrentVars())
  const [name, setName] = useState('')
  const [editId, setEditId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const activeRef = useRef<string | null>(null)

  useEffect(() => {
    window.themes.getState().then((s) => {
      setState(s)
      activeRef.current = s.activeId
    })
    const off = window.themes.onEvent((s) => {
      setState(s)
      activeRef.current = s.activeId
    })
    // On unmount, drop any unsaved live edits by re-applying the active theme.
    return () => {
      off()
      window.themes.getState().then((s) => {
        const active = s.themes.find((th) => th.id === s.activeId)
        applyThemeVars(active ? active.vars : null)
      })
    }
  }, [])

  // Live preview: the draft is applied to the whole app as you edit.
  useEffect(() => {
    applyThemeVars(draft)
  }, [draft])

  const setVar = (k: keyof ThVars, hex: string): void =>
    setDraft((p) => ({ ...p, [k]: hexToTriplet(hex) }))

  const loadTheme = (th: ThTheme): void => {
    setDraft(th.vars)
    setName(th.name)
    setEditId(th.id)
  }
  const newBlank = (): void => {
    setDraft(readCurrentVars())
    setName('')
    setEditId(null)
  }

  const save = async (): Promise<void> => {
    if (editId) await window.themes.update(editId, name || 'Thème', draft)
    else {
      const s = await window.themes.save(name || 'Thème', draft)
      setState(s)
      setEditId(s.themes[0]?.id ?? null)
    }
  }
  const applyActive = async (id: string, vars: ThVars): Promise<void> => {
    setDraft(vars)
    await window.themes.setActive(id)
  }
  const resetTheme = async (): Promise<void> => {
    await window.themes.setActive(null)
    applyThemeVars(null)
    setDraft(readCurrentVars())
    setEditId(null)
    setName('')
  }
  const copyJson = async (): Promise<void> => {
    if (await copyText(JSON.stringify({ name: name || 'Thème', vars: draft }, null, 2))) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    }
  }
  const importFile = async (file: File): Promise<void> => {
    try {
      const data = JSON.parse(await file.text())
      const list = Array.isArray(data) ? data : [data]
      // a missing or non-triplet var would crash the editor: fall back to the current one
      const base = readCurrentVars()
      const clean = list
        .filter((x) => x && x.vars)
        .map((x) => {
          const vars = { ...base }
          for (const { key } of FIELDS) {
            const v: unknown = x.vars[key]
            if (typeof v === 'string' && /^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/.test(v.trim())) vars[key] = v.trim()
          }
          return { name: String(x.name ?? ''), vars }
        })
      if (clean.length) await window.themes.importThemes(clean)
    } catch (e) {
      appNotify({ level: 'error', title: t('mod.themes.name'), message: (e as Error).message })
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={<Palette className="size-6" />} title={t('mod.themes.name')} subtitle={t('mod.themes.desc')} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* editor */}
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <SectionTitle title={editId ? t('th.editing') : t('th.newTheme')} />
            <button className="btn-quiet !py-1" onClick={newBlank}>
              {t('th.fromCurrent')}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {FIELDS.map(({ key, labelKey }) => (
              <label key={key} className="flex items-center gap-2.5 rounded-lg border border-line/[0.06] bg-black/20 p-2.5">
                <input
                  type="color"
                  value={tripletToHex(draft[key])}
                  onChange={(e) => setVar(key, e.target.value)}
                  className="size-8 shrink-0 cursor-pointer rounded-md border border-line/10 bg-transparent"
                />
                <span className="truncate text-[12px] text-muted">{t(labelKey)}</span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line/[0.06] pt-4">
            <input className="input !w-48" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('th.name')} />
            <button className="btn-primary" onClick={save}>
              <Save className="size-4" /> {editId ? t('th.update') : t('th.save')}
            </button>
            <button className={cx('btn-quiet', copied && '!text-ok')} onClick={copyJson}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {t('th.copy')}
            </button>
            <button className="btn-ghost ml-auto" onClick={resetTheme} title={t('th.resetHint')}>
              <RotateCcw className="size-4" /> {t('th.reset')}
            </button>
          </div>
        </Card>

        {/* saved themes */}
        <div className="space-y-4">
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('th.saved')} />
              <div className="flex gap-1.5">
                <button className="btn-ghost !px-2 !py-1.5" onClick={() => fileRef.current?.click()} title={t('th.import')}>
                  <Upload className="size-4" />
                </button>
                <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = '' }} />
              </div>
            </div>
            {state.themes.length === 0 ? (
              <p className="text-[12px] text-faint">{t('th.none')}</p>
            ) : (
              <div className="space-y-2">
                {state.themes.map((th) => (
                  <div key={th.id} className={cx('panel flex items-center gap-2.5 p-2.5', state.activeId === th.id && 'ring-1 ring-accent/60')}>
                    <div className="flex shrink-0 gap-0.5">
                      {(['bg', 'surface', 'accent', 'ink'] as (keyof ThVars)[]).map((k) => (
                        <span key={k} className="size-3.5 rounded-sm" style={{ background: `rgb(${th.vars[k]})` }} />
                      ))}
                    </div>
                    <button className="min-w-0 flex-1 truncate text-left text-[13px] text-ink hover:text-accent" onClick={() => loadTheme(th)}>
                      {th.name}
                      {state.activeId === th.id && <span className="ml-1.5 text-[10px] text-accent">● {t('th.active')}</span>}
                    </button>
                    <button className="btn-ghost !px-2 !py-1" title={t('th.apply')} onClick={() => applyActive(th.id, th.vars)}>
                      <Check className="size-3.5" />
                    </button>
                    <a
                      className="btn-ghost !px-2 !py-1"
                      title={t('th.export')}
                      href={`data:application/json,${encodeURIComponent(JSON.stringify({ name: th.name, vars: th.vars }, null, 2))}`}
                      download={`${th.name}.json`}
                    >
                      <Download className="size-3.5" />
                    </a>
                    <button className="btn-ghost !px-2 !py-1 hover:!text-danger" title={t('th.remove')} onClick={() => window.themes.remove(th.id)}>
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('th.preview')} />
            <div className="space-y-2 rounded-lg p-3" style={{ background: 'rgb(var(--surface))' }}>
              <div className="text-[14px] font-semibold text-ink">{t('th.sampleTitle')}</div>
              <div className="text-[12.5px] text-muted">{t('th.sampleBody')}</div>
              <div className="flex flex-wrap gap-2 pt-1">
                <span className="btn-primary !py-1.5">{t('th.sampleBtn')}</span>
                <span className="chip">chip</span>
                <span className="text-[12px] text-ok">● ok</span>
                <span className="text-[12px] text-warn">● warn</span>
                <span className="text-[12px] text-danger">● danger</span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
