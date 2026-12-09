import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  Copy,
  Download,
  MessageSquareText,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, Field, PageHeader, SectionTitle } from '../components/ui'
import type { QmMessage, QmState } from '@shared/quickmsg'

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Fallback for environments where the async clipboard API is unavailable.
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
}

// ----------------------------------------------------------------- editor
function Editor({
  edit,
  categories,
  onDone
}: {
  edit: QmMessage | null
  categories: string[]
  onDone: () => void
}): ReactNode {
  const { t } = useApp()
  const [title, setTitle] = useState(edit?.title ?? '')
  const [category, setCategory] = useState(edit?.category ?? '')
  const [body, setBody] = useState(edit?.body ?? '')

  const save = async (): Promise<void> => {
    if (!body.trim()) return
    await window.quickmsg.save({ id: edit?.id, title, category, body })
    onDone()
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={edit ? t('qm.edit') : t('qm.new')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('qm.title')}>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Accueil simple" />
        </Field>
        <Field label={t('qm.category')}>
          <input
            className="input"
            list="qm-cats"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Support"
          />
          <datalist id="qm-cats">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
      </div>
      <Field label={t('qm.body')} hint={t('qm.bodyHint')}>
        <textarea
          className="input min-h-[140px] resize-y text-[13px] leading-relaxed"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onDone}>
          {t('qm.cancel')}
        </button>
        <button className="btn-primary" disabled={!body.trim()} onClick={save}>
          {t('qm.save')}
        </button>
      </div>
    </Card>
  )
}

// ----------------------------------------------------------------- card
function MsgCard({ m, onEdit }: { m: QmMessage; onEdit: () => void }): ReactNode {
  const { t } = useApp()
  const [copied, setCopied] = useState(false)

  const copy = async (): Promise<void> => {
    const ok = await copyText(m.body)
    if (ok) {
      setCopied(true)
      void window.quickmsg.bumpUse(m.id)
      setTimeout(() => setCopied(false), 1400)
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold text-ink">{m.title}</div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-faint">
            <span className="chip">{m.category}</span>
            {m.uses > 0 && <span>{t('qm.uses', { n: m.uses })}</span>}
          </div>
        </div>
        <button className="btn-ghost !px-2 !py-1.5" onClick={onEdit} title={t('qm.edit')}>
          <Pencil className="size-4" />
        </button>
        <button
          className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
          onClick={() => window.quickmsg.remove(m.id)}
          title={t('qm.remove')}
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      <p className="line-clamp-4 whitespace-pre-wrap text-[12.5px] leading-relaxed text-muted">
        {m.body}
      </p>
      <button
        className={cx('btn-primary w-full justify-center', copied && '!bg-ok/85')}
        onClick={copy}
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {copied ? t('qm.copied') : t('qm.copy')}
      </button>
    </Card>
  )
}

// ------------------------------------------------------------------ page
export function QuickMsg(): ReactNode {
  const { t } = useApp()
  const [s, setS] = useState<QmState | null>(null)
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<string>('*')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<QmMessage | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    window.quickmsg.getState().then(setS)
    const off = window.quickmsg.onEvent(setS)
    return off
  }, [])

  const categories = useMemo(
    () => Array.from(new Set((s?.messages ?? []).map((m) => m.category))).sort(),
    [s]
  )

  const filtered = useMemo(() => {
    const list = s?.messages ?? []
    const q = query.trim().toLowerCase()
    return list.filter((m) => {
      if (cat !== '*' && m.category !== cat) return false
      if (!q) return true
      return (
        m.title.toLowerCase().includes(q) ||
        m.body.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      )
    })
  }, [s, query, cat])

  const importFile = async (file: File): Promise<void> => {
    try {
      const text = await file.text()
      const data = JSON.parse(text)
      const list = Array.isArray(data) ? data : Array.isArray(data?.messages) ? data.messages : []
      if (list.length) await window.quickmsg.importMessages(list)
    } catch {
      /* ignore bad file */
    }
  }

  if (!s) return null

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<MessageSquareText className="size-6" />}
        title={t('mod.quickmsg.name')}
        subtitle={t('mod.quickmsg.desc')}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            className="input !pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('qm.search')}
          />
        </div>
        <button className="btn-quiet" onClick={() => fileRef.current?.click()}>
          <Upload className="size-4" /> {t('qm.import')}
        </button>
        <button className="btn-quiet" onClick={() => window.quickmsg.exportAll()}>
          <Download className="size-4" /> {t('qm.export')}
        </button>
        {!adding && !editing && (
          <button className="btn-primary" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> {t('qm.new')}
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void importFile(f)
            e.target.value = ''
          }}
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {['*', ...categories].map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={cx(
              'rounded-md px-2.5 py-1 text-[12px] transition',
              cat === c ? 'bg-accent/85 text-white' : 'bg-raised/60 text-muted hover:text-ink'
            )}
          >
            {c === '*' ? t('qm.all') : c}
          </button>
        ))}
      </div>

      {(adding || editing) && (
        <Editor
          edit={editing}
          categories={categories}
          onDone={() => {
            setAdding(false)
            setEditing(null)
          }}
        />
      )}

      {filtered.length === 0 ? (
        <Card>
          <p className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-faint">
            <MessageSquareText className="size-7 opacity-40" />
            {t('qm.none')}
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((m) => (
            <MsgCard key={m.id} m={m} onEdit={() => setEditing(m)} />
          ))}
        </div>
      )}
    </div>
  )
}
