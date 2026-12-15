import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Smartphone, Power, Link2, Link2Off, Copy, Check } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, Row, EmptyState } from '../components/ui'
import type { LinkUiState } from '@shared/link'
import type { BhBotRef } from '@shared/bots'

const EMPTY: LinkUiState = {
  enabled: false,
  paired: false,
  encryptionAvailable: true,
  botId: null,
  channelId: null,
  botCount: 0,
  link: 'offline'
}

const LINK_STYLE: Record<string, string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  live: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function LinkPage(): ReactNode {
  const { t } = useApp()
  const [ui, setUi] = useState<LinkUiState>(EMPTY)
  const [bots, setBots] = useState<BhBotRef[]>([])
  const [botId, setBotId] = useState('')
  const [channel, setChannel] = useState('')
  const [payload, setPayload] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void window.link.getState().then(setUi)
    return window.link.onEvent(setUi)
  }, [])
  useEffect(() => {
    void window.bothub.getState().then((s) => setBots(s.bots))
    return window.bothub.onEvent((s) => setBots(s.bots))
  }, [])
  // Render the pairing code as a QR the phone can scan: raw base64, no prefix,
  // error-correction level M (the phone strips whitespace before decoding).
  useEffect(() => {
    if (!payload) {
      setQr(null)
      return
    }
    let alive = true
    void QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width: 232 })
      .then((url) => {
        if (alive) setQr(url)
      })
      .catch(() => {
        if (alive) setQr(null)
      })
    return () => {
      alive = false
    }
  }, [payload])

  const toggle = (on: boolean): void => void window.link.setEnabled(on).then(setUi)

  const pair = async (): Promise<void> => {
    if (!botId || !channel.trim()) {
      setMsg(t('link.needBotChannel'))
      return
    }
    setBusy(true)
    setMsg(null)
    setPayload(null)
    try {
      const r = await window.link.beginPair(botId, channel.trim())
      setPayload(r.payload)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t('link.pairFail'))
    } finally {
      setBusy(false)
    }
  }

  const unpair = (): void => {
    setPayload(null)
    void window.link.unpair().then(setUi)
  }

  const copy = (): void => {
    if (!payload) return
    void navigator.clipboard.writeText(payload).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Smartphone className="size-6 text-accent" />
          <div>
            <h1 className="text-[22px] font-bold text-ink">{t('mod.link.name')}</h1>
            <p className="text-[12.5px] text-muted">{t('mod.link.desc')}</p>
          </div>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[11.5px] font-medium ring-1', LINK_STYLE[ui.link] ?? LINK_STYLE.offline)}>
          {t(`link.status.${ui.link}`)}
        </span>
      </div>

      <Card>
        <Row label={t('link.enable')} hint={t('link.enableHint')}>
          <div className="flex items-center gap-2">
            <Power className={cx('size-4', ui.enabled ? 'text-emerald-400' : 'text-faint')} />
            <Toggle on={ui.enabled} onChange={toggle} label={t('link.enable')} />
          </div>
        </Row>
      </Card>

      {!ui.encryptionAvailable && (
        <Card className="ring-1 ring-amber-400/30">
          <p className="text-[12.5px] text-amber-300">{t('link.encWarn')}</p>
        </Card>
      )}

      <Card>
        <SectionTitle title={t('link.pairTitle')} hint={t('link.pairHint')} />
        {ui.paired ? (
          <div className="space-y-4">
            <Row label={t('link.paired')} hint={ui.channelId ? `#${ui.channelId}` : undefined}>
              <button type="button" className="btn btn-quiet" onClick={unpair}>
                <Link2Off className="size-4" />
                {t('link.unpair')}
              </button>
            </Row>
            <p className="text-[11.5px] text-faint">{t('link.repairHint')}</p>
          </div>
        ) : null}

        {!ui.paired && bots.length === 0 && <EmptyState icon={<Smartphone className="size-6" />} text={t('link.noBots')} />}

        {!ui.paired && bots.length > 0 && (
          <div className="space-y-4">
            <Field label={t('link.bot')} hint={t('link.botHint')}>
              <select className="input" value={botId} onChange={(e) => setBotId(e.target.value)}>
                <option value="">{t('link.pickBot')}</option>
                {bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('link.channel')} hint={t('link.channelHint')}>
              <input className="input" value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="123456789012345678" />
            </Field>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void pair()}>
              <Link2 className="size-4" />
              {busy ? t('link.pairing') : t('link.pair')}
            </button>
          </div>
        )}

        {msg && <p className="mt-3 text-[12px] text-rose-300">{msg}</p>}

        {payload && (
          <div className="mt-5 space-y-2">
            <p className="text-[12.5px] font-medium text-ink">{t('link.payloadTitle')}</p>
            <p className="text-[11.5px] text-faint">{t('link.payloadHint')}</p>
            {qr && (
              <div className="flex justify-center py-1">
                <img src={qr} alt="" width={232} height={232} className="rounded-lg bg-white p-3 shadow-sm ring-1 ring-black/5" />
              </div>
            )}
            <textarea className="input h-28 font-mono text-[11px]" readOnly value={payload} />
            <button type="button" className="btn btn-quiet" onClick={copy}>
              {copied ? <Check className="size-4 text-emerald-400" /> : <Copy className="size-4" />}
              {copied ? t('link.copied') : t('link.copy')}
            </button>
          </div>
        )}
      </Card>
    </div>
  )
}
