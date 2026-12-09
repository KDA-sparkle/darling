import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Check,
  Copy,
  LayoutTemplate,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, Field, PageHeader, SectionTitle, Toggle } from '../components/ui'
import {
  emptyEmbed,
  hexToInt,
  intToHex,
  toDiscordPayload,
  type EmbedData,
  type EmbedField,
  type EmbedTemplate
} from '@shared/embed'

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

const uid = (): string => Math.random().toString(36).slice(2, 10)

// --------------------------------------------------------------- live preview
function Preview({ d }: { d: EmbedData }): ReactNode {
  const { t } = useApp()
  const hex = intToHex(d.color)
  const hasEmbed =
    d.title || d.description || d.author || d.fields.some((f) => f.name || f.value) ||
    d.imageUrl || d.thumbUrl || d.footer
  const inlineRows: EmbedField[][] = []
  for (const f of d.fields) {
    if (f.inline && inlineRows.length && inlineRows[inlineRows.length - 1].length < 3 &&
        inlineRows[inlineRows.length - 1][0].inline) {
      inlineRows[inlineRows.length - 1].push(f)
    } else {
      inlineRows.push([f])
    }
  }

  return (
    <div className="rounded-xl bg-[#313338] p-4 text-[#dbdee1]">
      <div className="mb-2 flex items-center gap-2">
        <div className="grid size-10 place-items-center rounded-full bg-[#5865f2] text-white">
          <Sparkles className="size-5" />
        </div>
        <div>
          <span className="text-[14px] font-medium text-white">Darling</span>
          <span className="ml-1.5 rounded bg-[#5865f2] px-1 py-0.5 text-[9px] font-bold uppercase text-white">
            bot
          </span>
        </div>
      </div>

      {d.content && (
        <p className="mb-1.5 whitespace-pre-wrap break-words text-[14px] leading-[1.4] text-[#dbdee1]">
          {d.content}
        </p>
      )}

      {hasEmbed && (
        <div
          className="max-w-[440px] overflow-hidden rounded-[4px] bg-[#2b2d31]"
          style={{ borderLeft: `4px solid ${hex}` }}
        >
          <div className="flex gap-3 p-3.5">
            <div className="min-w-0 flex-1">
              {d.author && (
                <div className="mb-1.5 flex items-center gap-2">
                  {d.authorIcon && (
                    <img src={d.authorIcon} alt="" className="size-6 rounded-full object-cover" />
                  )}
                  <span className="text-[13px] font-semibold text-white">{d.author}</span>
                </div>
              )}
              {d.title && (
                <div
                  className={cx(
                    'mb-1.5 text-[16px] font-semibold leading-tight',
                    d.url ? 'text-[#00a8fc]' : 'text-white'
                  )}
                >
                  {d.title}
                </div>
              )}
              {d.description && (
                <div className="whitespace-pre-wrap break-words text-[14px] leading-[1.4] text-[#dbdee1]">
                  {d.description}
                </div>
              )}

              {inlineRows.length > 0 && (
                <div className="mt-2 space-y-2">
                  {inlineRows.map((row, i) => (
                    <div key={i} className={cx('grid gap-2', row.length > 1 && 'grid-cols-3')}>
                      {row.map((f) => (
                        <div key={f.id} className="min-w-0">
                          {f.name && (
                            <div className="text-[13px] font-semibold text-white">{f.name}</div>
                          )}
                          {f.value && (
                            <div className="whitespace-pre-wrap break-words text-[13px] text-[#dbdee1]">
                              {f.value}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
            {d.thumbUrl && (
              <img
                src={d.thumbUrl}
                alt=""
                className="size-20 shrink-0 rounded-[4px] object-cover"
              />
            )}
          </div>

          {d.imageUrl && (
            <div className="px-3.5 pb-3.5">
              <img src={d.imageUrl} alt="" className="max-h-[300px] w-full rounded-[4px] object-cover" />
            </div>
          )}

          {(d.footer || d.timestamp) && (
            <div className="flex items-center gap-2 px-3.5 pb-3.5 text-[12px] text-[#949ba4]">
              {d.footerIcon && (
                <img src={d.footerIcon} alt="" className="size-5 rounded-full object-cover" />
              )}
              <span>{d.footer}</span>
              {d.footer && d.timestamp && <span>•</span>}
              {d.timestamp && <span>{t('es.now')}</span>}
            </div>
          )}
        </div>
      )}

      {!hasEmbed && !d.content && (
        <p className="text-[13px] italic text-[#949ba4]">{t('es.empty')}</p>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ page
export function EmbedStudio(): ReactNode {
  const { t } = useApp()
  const [d, setD] = useState<EmbedData>(emptyEmbed())
  const [templates, setTemplates] = useState<EmbedTemplate[]>([])
  const [tplName, setTplName] = useState('')
  const [webhook, setWebhook] = useState('')
  const [copied, setCopied] = useState(false)
  const [sendMsg, setSendMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.embed.getTemplates().then(setTemplates)
    const off = window.embed.onEvent(setTemplates)
    return off
  }, [])

  const upd = (patch: Partial<EmbedData>): void => setD((p) => ({ ...p, ...patch }))
  const json = useMemo(() => JSON.stringify(toDiscordPayload(d), null, 2), [d])

  const addField = (): void =>
    upd({ fields: [...d.fields, { id: uid(), name: '', value: '', inline: false }] })
  const updField = (id: string, patch: Partial<EmbedField>): void =>
    upd({ fields: d.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) })
  const delField = (id: string): void => upd({ fields: d.fields.filter((f) => f.id !== id) })

  const copyJson = async (): Promise<void> => {
    if (await copyText(json)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    }
  }
  const saveTpl = async (): Promise<void> => {
    if (!tplName.trim()) return
    await window.embed.saveTemplate(tplName, d)
    setTplName('')
  }
  const send = async (): Promise<void> => {
    setBusy(true)
    setSendMsg(null)
    try {
      const r = await window.embed.send(webhook, d)
      setSendMsg(r.ok ? t('es.sent') : r.error === 'invalid-webhook' ? t('es.badWebhook') : r.error ?? 'error')
    } finally {
      setBusy(false)
      setTimeout(() => setSendMsg(null), 6000)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<LayoutTemplate className="size-6" />}
        title={t('mod.embed.name')}
        subtitle={t('mod.embed.desc')}
      />

      {templates.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12px] text-faint">{t('es.templates')} :</span>
          {templates.map((tpl) => (
            <span key={tpl.id} className="group inline-flex items-center">
              <button
                className="rounded-l-md bg-raised/60 px-2.5 py-1 text-[12px] text-muted hover:text-ink"
                onClick={() => setD(tpl.data)}
              >
                {tpl.name}
              </button>
              <button
                className="rounded-r-md bg-raised/60 px-1.5 py-1 text-faint hover:text-danger"
                onClick={() => window.embed.deleteTemplate(tpl.id)}
                title={t('es.delTemplate')}
              >
                <Trash2 className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* editor */}
        <div className="space-y-4">
          <Card className="space-y-4">
            <SectionTitle title={t('es.content')} />
            <Field label={t('es.message')} hint={t('es.messageHint')}>
              <textarea className="input min-h-[60px] resize-y text-[13px]" value={d.content} onChange={(e) => upd({ content: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <Field label={t('es.title')}>
                <input className="input" value={d.title} onChange={(e) => upd({ title: e.target.value })} />
              </Field>
              <Field label={t('es.color')}>
                <input
                  type="color"
                  className="h-[38px] w-16 cursor-pointer rounded-lg border border-line/[0.08] bg-transparent"
                  value={intToHex(d.color)}
                  onChange={(e) => upd({ color: hexToInt(e.target.value) })}
                />
              </Field>
            </div>
            <Field label={t('es.titleUrl')}>
              <input className="input" value={d.url} onChange={(e) => upd({ url: e.target.value })} placeholder="https://" />
            </Field>
            <Field label={t('es.description')}>
              <textarea className="input min-h-[110px] resize-y text-[13px]" value={d.description} onChange={(e) => upd({ description: e.target.value })} />
            </Field>
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('es.author')} />
            <Field label={t('es.authorName')}>
              <input className="input" value={d.author} onChange={(e) => upd({ author: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('es.authorIcon')}>
                <input className="input" value={d.authorIcon} onChange={(e) => upd({ authorIcon: e.target.value })} placeholder="https://" />
              </Field>
              <Field label={t('es.authorUrl')}>
                <input className="input" value={d.authorUrl} onChange={(e) => upd({ authorUrl: e.target.value })} placeholder="https://" />
              </Field>
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('es.fields')} />
              <button className="btn-quiet" onClick={addField}>
                <Plus className="size-4" /> {t('es.addField')}
              </button>
            </div>
            {d.fields.length === 0 ? (
              <p className="text-[12px] text-faint">{t('es.noFields')}</p>
            ) : (
              <div className="space-y-3">
                {d.fields.map((f) => (
                  <div key={f.id} className="rounded-lg border border-line/[0.06] bg-black/20 p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <input className="input !py-1.5 flex-1" value={f.name} onChange={(e) => updField(f.id, { name: e.target.value })} placeholder={t('es.fieldName')} />
                      <label className="flex items-center gap-1.5 text-[11.5px] text-muted">
                        {t('es.inline')}
                        <Toggle on={f.inline} onChange={(v) => updField(f.id, { inline: v })} />
                      </label>
                      <button className="btn-ghost !px-2 !py-1.5 hover:!text-danger" onClick={() => delField(f.id)}>
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    <textarea className="input min-h-[48px] resize-y text-[12.5px]" value={f.value} onChange={(e) => updField(f.id, { value: e.target.value })} placeholder={t('es.fieldValue')} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('es.media')} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('es.image')}>
                <input className="input" value={d.imageUrl} onChange={(e) => upd({ imageUrl: e.target.value })} placeholder="https://" />
              </Field>
              <Field label={t('es.thumb')}>
                <input className="input" value={d.thumbUrl} onChange={(e) => upd({ thumbUrl: e.target.value })} placeholder="https://" />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('es.footer')}>
                <input className="input" value={d.footer} onChange={(e) => upd({ footer: e.target.value })} />
              </Field>
              <Field label={t('es.footerIcon')}>
                <input className="input" value={d.footerIcon} onChange={(e) => upd({ footerIcon: e.target.value })} placeholder="https://" />
              </Field>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] text-ink">{t('es.timestamp')}</span>
              <Toggle on={d.timestamp} onChange={(v) => upd({ timestamp: v })} />
            </div>
          </Card>
        </div>

        {/* preview + actions */}
        <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <Card className="space-y-3">
            <SectionTitle title={t('es.preview')} />
            <Preview d={d} />
          </Card>

          <Card className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button className={cx('btn-primary', copied && '!bg-ok/85')} onClick={copyJson}>
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? t('es.copied') : t('es.copyJson')}
              </button>
              <button className="btn-ghost" onClick={() => setD(emptyEmbed())}>
                {t('es.reset')}
              </button>
            </div>
            <div className="flex gap-2">
              <input className="input flex-1" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder={t('es.tplName')} />
              <button className="btn-quiet" disabled={!tplName.trim()} onClick={saveTpl}>
                <Save className="size-4" /> {t('es.saveTemplate')}
              </button>
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('es.webhook')} hint={t('es.webhookHint')} />
            <input className="input" type="password" value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder="https://discord.com/api/webhooks/…" />
            <div className="flex items-center justify-between gap-3">
              {sendMsg && <span className="text-[11.5px] text-muted">{sendMsg}</span>}
              <button className="btn-primary ml-auto" disabled={busy || !webhook.trim()} onClick={send}>
                <Send className="size-4" /> {t('es.send')}
              </button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
