// Builds the part of the link snapshot that comes from the Bot Hub feature
// registry, and routes a feature toggle back to it. This is the one clean
// control surface shared by every migrated bot script (id + on/off + status),
// so it maps one-to-one onto LinkFeature / the setFeature command.
//
// The bot LIST (live gateway status, per-bot enable) is sourced by the runtime
// in index.ts, which has the vault and servermod to hand; this file stays
// self-contained on the registry.

import type {
  LinkFeature,
  LinkSbFeature,
  LinkSvmBot,
  LinkSvmDetail,
  LinkTwBot,
  LinkSchedJob,
  LinkSchedAccount,
  LinkSchedDraft,
  LinkAbAccount
} from '@shared/link'
import { botRegistry } from '../../bots/registry'
import { registry as sbRegistry } from '../../selfbot/registry'
import { servermodLink, type ServermodLinkFields } from '../servermod'
import { twitchLink } from '../twitch'
import { schedulerLink } from '../scheduler'
import { autobumpLink } from '../autobump'
import { sbSettings } from '../../selfbot/settings'
import type { SbSettingValue, SbSettingsSnapshot } from '@shared/selfbot'

/** Map the Bot Hub feature registry onto the snapshot's feature list (no secrets). */
export function buildFeatures(): LinkFeature[] {
  return botRegistry.list().map((f) => ({
    id: f.id,
    nameKey: f.nameKey,
    enabled: f.enabled,
    link: f.link
  }))
}

/** Flip one Bot Hub feature on/off (the setFeature command). Unknown ids are a no-op in the registry. */
export async function setFeature(id: string, on: boolean): Promise<void> {
  await botRegistry.setEnabled(id, on)
}

/** Subscribe to registry changes so the host can re-publish state promptly. Returns an unsubscribe. */
export function onFeatureChange(fn: () => void): () => void {
  botRegistry.on('change', fn)
  return () => botRegistry.off('change', fn)
}

/**
 * Map the selfbot registry onto the snapshot (no secrets). Each module carries
 * its per-account on/off and live status; the account `tag` is the label. For a
 * legacy single-account module (no `accounts`), we synthesize one entry.
 */
export function buildSbFeatures(): LinkSbFeature[] {
  return sbRegistry.list().map((f) => {
    const accounts =
      f.accounts && f.accounts.length > 0
        ? f.accounts.map((a) => ({ accountId: a.accountId, enabled: a.enabled, link: a.link, tag: a.tag }))
        : f.accountId
          ? [{ accountId: f.accountId, enabled: f.enabled, link: f.link, tag: f.tag }]
          : []
    return { id: f.id, nameKey: f.nameKey, enabled: f.enabled, link: f.link, accounts, hasSettings: sbSettings.has(f.id) }
  })
}

/** The focused selfbot module's settings for one account (null if none). */
export function buildSbSettings(id: string, accountId: string): SbSettingsSnapshot | null {
  return sbSettings.snapshot(id, accountId)
}

/** Set one scalar setting of a selfbot module for one account (the setSbSetting command). */
export function setSbSetting(id: string, accountId: string, key: string, value: SbSettingValue): Promise<boolean> {
  return sbSettings.set(id, accountId, key, value)
}

/** Add/remove one item of a 'list' setting for one account (the setSbListItem command). */
export function setSbListItem(id: string, accountId: string, key: string, op: 'add' | 'remove', item: string): Promise<boolean> {
  return sbSettings.setListItem(id, accountId, key, op, item)
}

/** Flip a selfbot module on/off, optionally for one account (the setSbFeature command). */
export async function setSbFeature(id: string, accountId: string | null | undefined, on: boolean): Promise<void> {
  if (accountId === undefined || accountId === null) await sbRegistry.setEnabled(id, on)
  else await sbRegistry.setEnabledFor(id, accountId, on)
}

/** Subscribe to selfbot registry changes. Returns an unsubscribe. */
export function onSbFeatureChange(fn: () => void): () => void {
  sbRegistry.on('change', fn)
  return () => sbRegistry.off('change', fn)
}

/** Server Manager: the managed servers and their main switches, per bot (no secret). */
export function buildSvm(): LinkSvmBot[] {
  return servermodLink.list()
}

/** Flip one Server Manager switch for one managed server (the setSvmToggle command). */
export function setSvmToggle(botId: string, guildId: string, key: string, on: boolean): boolean {
  return servermodLink.setToggle(botId, guildId, key, on)
}

/** Tune one Server Manager sensitivity for one managed server (setSvmNumber). */
export function setSvmNumber(botId: string, guildId: string, key: string, value: number): boolean {
  return servermodLink.setNumber(botId, guildId, key, value)
}

/** Set the antilink scope for one managed server (setSvmMode). */
export function setSvmMode(botId: string, guildId: string, value: string): boolean {
  return servermodLink.setMode(botId, guildId, value)
}

/** Set the command prefix for one managed server (setSvmPrefix). */
export function setSvmPrefix(botId: string, guildId: string, value: string): boolean {
  return servermodLink.setPrefix(botId, guildId, value)
}

/** Fetch the full editable detail of one server (channel + role pick lists). */
export function svmDetail(botId: string, guildId: string): Promise<LinkSvmDetail | null> {
  return servermodLink.detail(botId, guildId)
}

/** Rebuild just the editable fields of one server from config (no network). */
export function svmFields(botId: string, guildId: string): ServermodLinkFields | null {
  return servermodLink.fields(botId, guildId)
}

export const setSvmChannel = (botId: string, guildId: string, key: string, value: string | null): boolean =>
  servermodLink.setChannel(botId, guildId, key, value)
export const setSvmChannelList = (botId: string, guildId: string, key: string, channelId: string, on: boolean): boolean =>
  servermodLink.setChannelList(botId, guildId, key, channelId, on)
export const setSvmRole = (botId: string, guildId: string, key: string, value: string | null): boolean =>
  servermodLink.setRole(botId, guildId, key, value)
export const setSvmRoleList = (botId: string, guildId: string, key: string, roleId: string, on: boolean): boolean =>
  servermodLink.setRoleList(botId, guildId, key, roleId, on)
export const setSvmBadwords = (botId: string, guildId: string, words: string[]): boolean =>
  servermodLink.setBadwords(botId, guildId, words)
export const setSvmText = (botId: string, guildId: string, key: string, value: string): boolean =>
  servermodLink.setText(botId, guildId, key, value)
/** Run any Server Manager command from the phone console (svmRunCommand). */
export async function svmRunCommand(
  botId: string,
  guildId: string,
  channelId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const r = await servermodLink.runCommand(botId, guildId, channelId, text)
  return { ok: r.ok, error: r.error }
}

/** The shared bots' presence + name, and the keep-online switch (Twitch Notif). */
export function buildTw(): { bots: LinkTwBot[]; keepOnline: boolean } {
  const { keepOnline, bots } = twitchLink.list()
  return { bots, keepOnline }
}
export const setTwPresence = (
  botId: string,
  presence: { status: string; activityType: string; activityText: string; activityUrl: string }
): boolean => twitchLink.setPresence(botId, presence)
export const setTwUsername = (botId: string, name: string): Promise<{ ok: boolean; error?: string }> =>
  twitchLink.setUsername(botId, name)
export const setTwKeepOnline = (on: boolean): void => twitchLink.setKeepOnline(on)

/** The Message Scheduler jobs + the accounts a message job may use (no secrets). */
export function buildSched(): { jobs: LinkSchedJob[]; accounts: LinkSchedAccount[] } {
  return schedulerLink.list()
}
export const schedSave = (draft: LinkSchedDraft): boolean => schedulerLink.save(draft) != null
export const schedToggle = (id: string, on: boolean): boolean => schedulerLink.toggle(id, on) != null
export const schedRemove = (id: string): boolean => schedulerLink.remove(id) != null
export const schedRunNow = (id: string): Promise<{ ok: boolean; error?: string }> => schedulerLink.runNow(id)

/** Auto-Bump tasks per account (no secret); and the per-task edits from the phone. */
export function buildAb(): LinkAbAccount[] {
  return autobumpLink.list()
}
export const abInterval = (accountId: string, taskId: string, minutes: number): boolean =>
  autobumpLink.setInterval(accountId, taskId, minutes)
export const abToggle = (accountId: string, taskId: string, on: boolean): boolean =>
  autobumpLink.toggle(accountId, taskId, on)
export const abRunNow = (accountId: string, taskId: string): boolean => autobumpLink.runNow(accountId, taskId)
export const abRemove = (accountId: string, taskId: string): boolean => autobumpLink.remove(accountId, taskId)
