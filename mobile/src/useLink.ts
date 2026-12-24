import { App as CapApp } from '@capacitor/app'
import type {
  LinkPairing,
  LinkSchedDraft,
  LinkSvmChannel,
  LinkSvmChannelList,
  LinkSvmNumber,
  LinkSvmRole,
  LinkSvmRoleList,
  LinkSvmText,
  LinkSvmToggle,
  LinkSvmVoice,
  LinkTwActivity,
  LinkTwStatus
} from '@shared/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { LinkClient, type CmdResult, type Counters, type LinkView } from './link/client'
import { makeTransport } from './link/relay'
import { forgetPairing, loadPairing, saveCounters, savePairing } from './link/store'

export type Phase = { kind: 'loading' } | { kind: 'unpaired' } | { kind: 'paired'; view: LinkView }

export function useLink(): {
  phase: Phase
  pair: (p: LinkPairing) => Promise<void>
  forget: () => Promise<void>
  setFeature: (id: string, on: boolean) => Promise<CmdResult>
  setSbFeature: (id: string, accountId: string | null, on: boolean) => Promise<CmdResult>
  setBotEnabled: (botId: string, on: boolean) => Promise<CmdResult>
  setSvmToggle: (botId: string, guildId: string, key: LinkSvmToggle, on: boolean) => Promise<CmdResult>
  setSvmNumber: (botId: string, guildId: string, key: LinkSvmNumber, value: number) => Promise<CmdResult>
  setSvmMode: (botId: string, guildId: string, value: 'invite' | 'all') => Promise<CmdResult>
  setSvmPrefix: (botId: string, guildId: string, value: string) => Promise<CmdResult>
  setSvmFocus: (botId: string | null, guildId: string | null) => Promise<CmdResult>
  setSvmChannel: (botId: string, guildId: string, key: LinkSvmChannel | LinkSvmVoice, value: string | null) => Promise<CmdResult>
  setSvmChannelList: (botId: string, guildId: string, key: LinkSvmChannelList, channelId: string, on: boolean) => Promise<CmdResult>
  setSvmRole: (botId: string, guildId: string, key: LinkSvmRole, value: string | null) => Promise<CmdResult>
  setSvmRoleList: (botId: string, guildId: string, key: LinkSvmRoleList, roleId: string, on: boolean) => Promise<CmdResult>
  setSvmBadwords: (botId: string, guildId: string, words: string[]) => Promise<CmdResult>
  setSvmText: (botId: string, guildId: string, key: LinkSvmText, value: string) => Promise<CmdResult>
  svmRunCommand: (botId: string, guildId: string, channelId: string, text: string) => Promise<CmdResult>
  setTwPresence: (
    botId: string,
    p: { status: LinkTwStatus; activityType: LinkTwActivity; activityText: string; activityUrl: string }
  ) => Promise<CmdResult>
  setTwUsername: (botId: string, name: string) => Promise<CmdResult>
  setTwKeepOnline: (on: boolean) => Promise<CmdResult>
  setSbFocus: (id: string | null, accountId: string | null) => Promise<CmdResult>
  setSbSetting: (id: string, accountId: string, key: string, value: string | number | boolean | string[]) => Promise<CmdResult>
  setSbListItem: (id: string, accountId: string, key: string, op: 'add' | 'remove', item: string) => Promise<CmdResult>
  schSave: (job: LinkSchedDraft) => Promise<CmdResult>
  schToggle: (id: string, on: boolean) => Promise<CmdResult>
  schRemove: (id: string) => Promise<CmdResult>
  schRunNow: (id: string) => Promise<CmdResult>
  abInterval: (accountId: string, taskId: string, minutes: number) => Promise<CmdResult>
  abToggle: (accountId: string, taskId: string, on: boolean) => Promise<CmdResult>
  abRunNow: (accountId: string, taskId: string) => Promise<CmdResult>
  abRemove: (accountId: string, taskId: string) => Promise<CmdResult>
  refresh: () => Promise<void>
} {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const client = useRef<LinkClient | null>(null)

  const start = useCallback((pairing: LinkPairing, counters: Counters) => {
    client.current?.pause()
    const c = new LinkClient(pairing, {
      transport: makeTransport(pairing),
      counters,
      saveCounters: (x) => saveCounters(pairing, x),
      onView: (view) => {
        if (client.current === c) setPhase({ kind: 'paired', view })
      }
    })
    client.current = c
    void c.resume()
  }, [])

  useEffect(() => {
    void loadPairing()
      .then((s) => (s ? start(s.pairing, s.counters) : setPhase({ kind: 'unpaired' })))
      .catch(() => setPhase({ kind: 'unpaired' }))
    // Polling stops in the background: Discord is only asked while the app is open.
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void client.current?.resume()
      else client.current?.pause()
    })
    return () => {
      void sub.then((h) => h.remove())
      client.current?.pause()
    }
  }, [start])

  return {
    phase,
    pair: async (p) => start(p, await savePairing(p)),
    forget: async () => {
      client.current?.pause()
      client.current = null
      await forgetPairing()
      setPhase({ kind: 'unpaired' })
    },
    setFeature: (id, on) => client.current?.setFeature(id, on) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSbFeature: (id, accountId, on) =>
      client.current?.setSbFeature(id, accountId, on) ?? Promise.resolve({ ok: false, error: 'network' }),
    setBotEnabled: (botId, on) =>
      client.current?.setBotEnabled(botId, on) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmToggle: (botId, guildId, key, on) =>
      client.current?.setSvmToggle(botId, guildId, key, on) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmNumber: (botId, guildId, key, value) =>
      client.current?.setSvmNumber(botId, guildId, key, value) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmMode: (botId, guildId, value) =>
      client.current?.setSvmMode(botId, guildId, value) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmPrefix: (botId, guildId, value) =>
      client.current?.setSvmPrefix(botId, guildId, value) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmFocus: (botId, guildId) =>
      client.current?.setSvmFocus(botId, guildId) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmChannel: (botId, guildId, key, value) =>
      client.current?.setSvmChannel(botId, guildId, key, value) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmChannelList: (botId, guildId, key, channelId, on) =>
      client.current?.setSvmChannelList(botId, guildId, key, channelId, on) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmRole: (botId, guildId, key, value) =>
      client.current?.setSvmRole(botId, guildId, key, value) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmRoleList: (botId, guildId, key, roleId, on) =>
      client.current?.setSvmRoleList(botId, guildId, key, roleId, on) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmBadwords: (botId, guildId, words) =>
      client.current?.setSvmBadwords(botId, guildId, words) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSvmText: (botId, guildId, key, value) =>
      client.current?.setSvmText(botId, guildId, key, value) ?? Promise.resolve({ ok: false, error: 'network' }),
    svmRunCommand: (botId, guildId, channelId, text) =>
      client.current?.svmRunCommand(botId, guildId, channelId, text) ?? Promise.resolve({ ok: false, error: 'network' }),
    setTwPresence: (botId, p) => client.current?.setTwPresence(botId, p) ?? Promise.resolve({ ok: false, error: 'network' }),
    setTwUsername: (botId, name) => client.current?.setTwUsername(botId, name) ?? Promise.resolve({ ok: false, error: 'network' }),
    setTwKeepOnline: (on) => client.current?.setTwKeepOnline(on) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSbFocus: (id, accountId) => client.current?.setSbFocus(id, accountId) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSbSetting: (id, accountId, key, value) =>
      client.current?.setSbSetting(id, accountId, key, value) ?? Promise.resolve({ ok: false, error: 'network' }),
    setSbListItem: (id, accountId, key, op, item) =>
      client.current?.setSbListItem(id, accountId, key, op, item) ?? Promise.resolve({ ok: false, error: 'network' }),
    schSave: (job) => client.current?.schSave(job) ?? Promise.resolve({ ok: false, error: 'network' }),
    schToggle: (id, on) => client.current?.schToggle(id, on) ?? Promise.resolve({ ok: false, error: 'network' }),
    schRemove: (id) => client.current?.schRemove(id) ?? Promise.resolve({ ok: false, error: 'network' }),
    schRunNow: (id) => client.current?.schRunNow(id) ?? Promise.resolve({ ok: false, error: 'network' }),
    abInterval: (accountId, taskId, minutes) =>
      client.current?.abInterval(accountId, taskId, minutes) ?? Promise.resolve({ ok: false, error: 'network' }),
    abToggle: (accountId, taskId, on) =>
      client.current?.abToggle(accountId, taskId, on) ?? Promise.resolve({ ok: false, error: 'network' }),
    abRunNow: (accountId, taskId) =>
      client.current?.abRunNow(accountId, taskId) ?? Promise.resolve({ ok: false, error: 'network' }),
    abRemove: (accountId, taskId) =>
      client.current?.abRemove(accountId, taskId) ?? Promise.resolve({ ok: false, error: 'network' }),
    refresh: () => client.current?.refresh() ?? Promise.resolve()
  }
}
