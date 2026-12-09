import { useMemo, useState, type ReactNode } from 'react'
import { Braces, Check, Copy, Minimize2, Sparkles, Trash2, TriangleAlert, Wand2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, PageHeader, SectionTitle } from '../components/ui'

interface ParseResult {
  ok: boolean
  value?: unknown
  error?: string
  line?: number
  col?: number
}

function parseJson(text: string): ParseResult {
  if (!text.trim()) return { ok: false, error: 'empty' }
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch (e) {
    const msg = (e as Error).message
    // Derive a line/col from a "position N" in the error, when present.
    const m = msg.match(/position (\d+)/)
    if (m) {
      const pos = Number(m[1])
      const upto = text.slice(0, pos)
      const line = upto.split('\n').length
      const col = pos - upto.lastIndexOf('\n')
      return { ok: false, error: msg, line, col }
    }
    return { ok: false, error: msg }
  }
}

function depthOf(v: unknown): number {
  if (Array.isArray(v)) return v.length ? 1 + Math.max(...v.map(depthOf)) : 1
  if (v && typeof v === 'object') {
    const vals = Object.values(v as Record<string, unknown>)
    return vals.length ? 1 + Math.max(...vals.map(depthOf)) : 1
  }
  return 0
}

function countNodes(v: unknown): number {
  if (Array.isArray(v)) return 1 + v.reduce<number>((a, x) => a + countNodes(x), 0)
  if (v && typeof v === 'object')
    return 1 + Object.values(v as Record<string, unknown>).reduce<number>((a, x) => a + countNodes(x), 0)
  return 1
}

function Leaf({ value }: { value: unknown }): ReactNode {
  if (value === null) return <span className="text-faint">null</span>
  switch (typeof value) {
    case 'string':
      return <span className="text-ok">&quot;{value}&quot;</span>
    case 'number':
      return <span className="text-info">{String(value)}</span>
    case 'boolean':
      return <span className="text-warn">{String(value)}</span>
    default:
      return <span>{String(value)}</span>
  }
}

function TreeNode({ k, value, depth }: { k: string | number | null; value: unknown; depth: number }): ReactNode {
  const isObj = value && typeof value === 'object'
  const [open, setOpen] = useState(depth < 2)
  const keyLabel =
    k === null ? null : <span className="text-accent">{typeof k === 'number' ? `[${k}]` : `"${k}"`}</span>

  if (!isObj) {
    return (
      <div className="flex gap-1.5 py-0.5 font-mono text-[12px]">
        {keyLabel}
        {keyLabel && <span className="text-faint">:</span>}
        <Leaf value={value} />
      </div>
    )
  }

  const entries: [string | number, unknown][] = Array.isArray(value)
    ? value.map((v, i) => [i, v])
    : Object.entries(value as Record<string, unknown>)
  const bracket = Array.isArray(value) ? ['[', ']'] : ['{', '}']

  return (
    <div className="font-mono text-[12px]">
      <button
        className="flex items-center gap-1.5 py-0.5 text-left hover:opacity-80"
        onClick={() => setOpen((o) => !o)}
      >
        <span className={cx('inline-block w-3 text-faint transition-transform', open && 'rotate-90')}>▶</span>
        {keyLabel}
        {keyLabel && <span className="text-faint">:</span>}
        <span className="text-faint">
          {bracket[0]}
          {!open && <span className="opacity-60"> {entries.length} </span>}
          {!open && bracket[1]}
        </span>
      </button>
      {open && (
        <div className="ml-4 border-l border-line/10 pl-3">
          {entries.map(([ek, ev]) => (
            <TreeNode key={String(ek)} k={ek} value={ev} depth={depth + 1} />
          ))}
          <div className="py-0.5 text-faint">{bracket[1]}</div>
        </div>
      )}
    </div>
  )
}

const SAMPLE = JSON.stringify(
  {
    content: 'Hello **world**',
    embeds: [
      { title: 'Darling', description: 'JSON Studio', color: 16711807, fields: [{ name: 'ok', value: 'true', inline: true }] }
    ]
  },
  null,
  2
)

export function JsonStudio(): ReactNode {
  const { t } = useApp()
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)

  const result = useMemo(() => parseJson(text), [text])

  const stats = useMemo(() => {
    if (!result.ok) return null
    return {
      bytes: new Blob([text]).size,
      nodes: countNodes(result.value),
      depth: depthOf(result.value),
      top: Array.isArray(result.value)
        ? (result.value as unknown[]).length
        : result.value && typeof result.value === 'object'
          ? Object.keys(result.value as object).length
          : 0
    }
  }, [result, text])

  const format = (): void => {
    if (result.ok) setText(JSON.stringify(result.value, null, 2))
  }
  const minify = (): void => {
    if (result.ok) setText(JSON.stringify(result.value))
  }
  const copy = (): void => {
    void navigator.clipboard.writeText(text)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const empty = !text.trim()

  return (
    <div className="space-y-5">
      <PageHeader icon={<Braces className="size-5" />} title={t('mod.jsonstudio.name')} subtitle={t('mod.jsonstudio.desc')} />

      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={!result.ok} onClick={format}>
          <Wand2 className="size-4" /> {t('js.format')}
        </button>
        <button className="btn-quiet" disabled={!result.ok} onClick={minify}>
          <Minimize2 className="size-4" /> {t('js.minify')}
        </button>
        <button className="btn-quiet" disabled={empty} onClick={copy}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? t('js.copied') : t('js.copy')}
        </button>
        <button className="btn-ghost" onClick={() => setText(SAMPLE)}>
          <Sparkles className="size-4" /> {t('js.sample')}
        </button>
        <button className="btn-ghost ml-auto hover:!text-danger" disabled={empty} onClick={() => setText('')}>
          <Trash2 className="size-4" /> {t('js.clear')}
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-3">
          <SectionTitle title={t('js.input')} />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            placeholder='{ "hello": "world" }'
            className="input h-[360px] w-full resize-none font-mono text-[12px] leading-relaxed"
          />
          {empty ? (
            <p className="text-[12px] text-faint">{t('js.hint')}</p>
          ) : result.ok ? (
            <div className="flex items-center gap-2 text-[12.5px] text-ok">
              <Check className="size-4" /> {t('js.valid')}
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-[12px] text-danger">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span>
                {result.line ? `${t('js.lineCol', { l: result.line, c: result.col ?? 0 })} — ` : ''}
                {result.error}
              </span>
            </div>
          )}
          {stats && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-faint">
              <span>{t('js.stat.size', { n: stats.bytes })}</span>
              <span>{t('js.stat.nodes', { n: stats.nodes })}</span>
              <span>{t('js.stat.depth', { n: stats.depth })}</span>
              <span>{t('js.stat.top', { n: stats.top })}</span>
            </div>
          )}
        </Card>

        <Card className="space-y-3">
          <SectionTitle title={t('js.tree')} />
          <div className="h-[360px] overflow-auto rounded-lg border border-line/10 bg-base/40 p-3">
            {result.ok ? (
              <TreeNode k={null} value={result.value} depth={0} />
            ) : (
              <p className="pt-8 text-center text-[12.5px] text-faint">{t('js.treeEmpty')}</p>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
