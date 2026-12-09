import type { ReactNode } from 'react'
import { useMemo, useState } from 'react'
import { Sparkles, LayoutGrid, KeyRound, RefreshCw, FileText, Braces, Search, Info, CheckCircle2, AlertTriangle, ShieldAlert, ChevronRight } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { DOCS, type DocBlock, type DocSection } from '@shared/docs'
import { MODULES, GROUP_ORDER, GROUP_LABEL } from '@shared/modules'
import { ModuleIcon } from '../components/ModuleIcon'

const SECTION_ICON: Record<string, typeof Sparkles> = {
  Sparkles,
  LayoutGrid,
  KeyRound,
  RefreshCw,
  FileText,
  Braces
}

const NOTE_STYLE: Record<string, { cls: string; icon: typeof Info }> = {
  info: { cls: 'border-info/25 bg-info/[0.07] text-info', icon: Info },
  ok: { cls: 'border-ok/25 bg-ok/[0.07] text-ok', icon: CheckCircle2 },
  warn: { cls: 'border-warn/25 bg-warn/[0.07] text-warn', icon: AlertTriangle },
  danger: { cls: 'border-danger/25 bg-danger/[0.07] text-danger', icon: ShieldAlert }
}

export function Documentation(): ReactNode {
  const { t, settings, navigate } = useApp()
  const en = settings.lang === 'en'
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<string>(DOCS[0]?.id ?? '')

  const q = query.trim().toLowerCase()
  const sections = useMemo(() => {
    if (!q) return DOCS
    return DOCS.filter((s) => sectionText(s, en).includes(q))
  }, [q, en])

  const go = (id: string): void => {
    setActive(id)
    document.getElementById(`doc-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-ink">{t('docs.title')}</h1>
        <p className="mt-1 text-[13px] text-muted">{t('docs.subtitle')}</p>
      </div>

      <div className="flex gap-6">
        {/* TOC */}
        <aside className="sticky top-4 hidden h-fit w-[210px] shrink-0 lg:block">
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-line/15 bg-raised/40 px-2.5 py-1.5">
            <Search className="size-3.5 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('docs.search')}
              className="w-full bg-transparent text-[12.5px] text-ink outline-none placeholder:text-faint"
            />
          </div>
          <nav className="space-y-0.5">
            {DOCS.map((s) => {
              const Icon = SECTION_ICON[s.icon] ?? Info
              return (
                <button
                  key={s.id}
                  onClick={() => go(s.id)}
                  className={cx(
                    'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors',
                    active === s.id ? 'bg-accent/[0.14] text-ink' : 'text-muted hover:bg-white/[0.04] hover:text-ink'
                  )}
                >
                  <Icon className={cx('size-4 shrink-0', active === s.id ? 'text-accent' : 'text-faint')} />
                  <span className="truncate">{en ? s.titleEn : s.titleFr}</span>
                </button>
              )
            })}
          </nav>
        </aside>

        {/* Content */}
        <div className="min-w-0 flex-1 space-y-8">
          {sections.length === 0 && (
            <div className="rounded-xl border border-line/15 bg-raised/30 p-6 text-center text-[13px] text-faint">
              {t('docs.empty')}
            </div>
          )}
          {sections.map((s) => {
            const Icon = SECTION_ICON[s.icon] ?? Info
            return (
              <section key={s.id} id={`doc-${s.id}`} className="scroll-mt-4">
                <div className="mb-3 flex items-center gap-2.5">
                  <span className="grid size-8 place-items-center rounded-lg bg-accent/15 text-accent">
                    <Icon className="size-[18px]" />
                  </span>
                  <h2 className="text-[17px] font-semibold text-ink">{en ? s.titleEn : s.titleFr}</h2>
                </div>
                <div className="space-y-3 border-l border-line/10 pl-4">
                  {s.blocks.map((b, i) => (
                    <Block key={i} block={b} en={en} onOpenModule={(id) => navigate(id as never)} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function Block({
  block,
  en,
  onOpenModule
}: {
  block: DocBlock
  en: boolean
  onOpenModule: (id: string) => void
}): ReactNode {
  switch (block.kind) {
    case 'p':
      return <p className="text-[13.5px] leading-relaxed text-muted">{en ? block.en : block.fr}</p>
    case 'h':
      return <h3 className="pt-1 text-[14px] font-semibold text-ink">{en ? block.en : block.fr}</h3>
    case 'list':
      return (
        <ul className="space-y-1.5">
          {block.items.map((it, i) => (
            <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-muted">
              <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-accent/70" />
              <span>{en ? it.en : it.fr}</span>
            </li>
          ))}
        </ul>
      )
    case 'steps':
      return (
        <ol className="space-y-2">
          {block.items.map((it, i) => (
            <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed text-muted">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
                {i + 1}
              </span>
              <span className="pt-px">{en ? it.en : it.fr}</span>
            </li>
          ))}
        </ol>
      )
    case 'note': {
      const st = NOTE_STYLE[block.tone]
      const NoteIcon = st.icon
      return (
        <div className={cx('flex gap-2.5 rounded-lg border px-3 py-2.5 text-[12.5px] leading-relaxed', st.cls)}>
          <NoteIcon className="mt-0.5 size-4 shrink-0" />
          <span>{en ? block.en : block.fr}</span>
        </div>
      )
    }
    case 'code':
      return (
        <div className="overflow-hidden rounded-lg border border-line/15 bg-black/30">
          {block.title && (
            <div className="border-b border-line/10 px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-wide text-faint">
              {block.title}
            </div>
          )}
          <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-ink/90">
            <code>{block.code}</code>
          </pre>
        </div>
      )
    case 'modules':
      return <ModuleList onOpen={onOpenModule} />
    default:
      return null
  }
}

function ModuleList({ onOpen }: { onOpen: (id: string) => void }): ReactNode {
  const { t } = useApp()
  return (
    <div className="space-y-4">
      {GROUP_ORDER.map((g) => {
        const items = MODULES.filter((m) => m.group === g)
        if (!items.length) return null
        return (
          <div key={g}>
            <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-faint">
              {t(GROUP_LABEL[g])}
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {items.map((m) => (
                <button
                  key={m.id}
                  onClick={() => onOpen(m.id)}
                  className="group flex items-start gap-2.5 rounded-lg border border-line/12 bg-raised/30 px-2.5 py-2 text-left transition-colors hover:border-accent/30 hover:bg-raised/60"
                >
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-white/[0.04] text-faint group-hover:text-accent">
                    <ModuleIcon name={m.icon} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium text-ink">{t(m.nameKey)}</span>
                      {m.needsToken && (
                        <span className="chip border-danger/30 bg-danger/10 text-danger">{t('badge.token')}</span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">{t(m.descKey)}</span>
                  </span>
                  <ChevronRight className="mt-1 size-3.5 shrink-0 text-faint opacity-0 transition group-hover:opacity-100" />
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function sectionText(s: DocSection, en: boolean): string {
  const parts: string[] = [en ? s.titleEn : s.titleFr]
  for (const b of s.blocks) {
    if (b.kind === 'p' || b.kind === 'h' || b.kind === 'note') parts.push(en ? b.en : b.fr)
    else if (b.kind === 'list' || b.kind === 'steps') for (const it of b.items) parts.push(en ? it.en : it.fr)
    else if (b.kind === 'code') parts.push(b.code)
  }
  return parts.join(' ').toLowerCase()
}
