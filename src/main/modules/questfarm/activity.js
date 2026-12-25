'use strict';

// Deux tâches que le heartbeat "desktop" classique ne sait pas valider :
//   PLAY_ACTIVITY          -> heartbeat avec une stream_key forgée
//   ACHIEVEMENT_IN_ACTIVITY -> OAuth2 + proxy-ticket + POST vers discordsays.com
// Porté depuis le projet d'origine, réadapté au QuestManager de Darling
// (journalisation par clés i18n, helpers progressOf/isCompleted, events).

import { USER_AGENT } from '../../discord/clientIdentity';

const BEAT_MS = 20000;
const MAX_SILENT_BEATS = 5;
const NUMERIC = /^\d+$/;

/* ---------------------------------------------------------- stream_key */

async function findStreamKey(api, userId) {
  // 1) un MP suffit : call:<channelId>:<ownerId>
  const dms = await api.get('/users/@me/channels');
  if (Array.isArray(dms)) {
    const dm = dms.find((c) => c.type === 1 || c.type === 3);
    if (dm) return `call:${dm.id}:${userId}`;
  }
  // 2) fallback salon vocal : guild:<guildId>:<channelId>:<ownerId>
  const guilds = await api.get('/users/@me/guilds');
  for (const g of guilds || []) {
    const chans = await api.get(`/guilds/${g.id}/channels`);
    const vc = (chans || []).find((c) => c.type === 2);
    if (vc) return `guild:${g.id}:${vc.id}:${userId}`;
  }
  return null;
}

/* ------------------------------------------------------------- ACTIVITY */

async function farmActivity(mgr, quest, taskType, task, helpers) {
  const { progressOf, isCompleted } = helpers;
  const appId = task.appId;
  if (!appId) return mgr.log('warn', 'actNoApp', { name: quest.name });
  const userId = await mgr.ensureUserId();
  if (!userId) return mgr.log('warn', 'actNoUser', { name: quest.name });

  const key = await findStreamKey(mgr.api, userId);
  if (!key) return mgr.log('warn', 'actNoStreamKey', { name: quest.name });

  const target = task.target || 900;
  let cur = task.progress || 0;
  let silent = 0;
  mgr.log('info', 'actStart', { name: quest.name, value: Math.round(cur), target });

  while (!mgr.stopped && cur < target) {
    await mgr.sleep(BEAT_MS);
    if (mgr.stopped) break;

    const terminal = target - cur <= BEAT_MS / 1000;
    const res = await mgr.api.post(`/quests/${quest.id}/heartbeat`, {
      stream_key: key,
      application_id: String(appId),
      terminal,
    });

    if (res && res.__status__ === undefined) {
      const got = progressOf(res, taskType);
      if (got > cur) {
        cur = got;
        silent = 0;
        mgr.emit('progress', { id: quest.id, type: taskType, value: Math.min(cur, target), target });
      } else if (++silent >= MAX_SILENT_BEATS) {
        mgr.log('warn', 'actNoCredit', { name: quest.name });
        return false;
      }
      if (isCompleted(res) || cur >= target) {
        mgr.emit('progress', { id: quest.id, type: taskType, value: target, target });
        mgr.log('ok', 'actDone', { name: quest.name });
        return true;
      }
    } else if (++silent >= MAX_SILENT_BEATS) {
      mgr.log('warn', 'actNoCredit', { name: quest.name });
      return false;
    }
  }
  return cur >= target;
}

/* ---------------------------------------------------------- ACHIEVEMENT */

async function discordsays(appId, path, headers, body) {
  const res = await fetch(`https://${appId}.discordsays.com/.proxy${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT, ...headers },
    body: JSON.stringify(body),
    redirect: 'error',
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

async function bypassAchievement(mgr, quest, taskType, task) {
  const appId = String(task.appId || '');
  if (!NUMERIC.test(appId)) {
    mgr.log('warn', 'achBadApp', { name: quest.name });
    return false;
  }

  const before = await mgr.api.get('/oauth2/tokens');
  const preIds = new Set((Array.isArray(before) ? before : []).map((g) => g.id));
  let forged = false;

  try {
    const auth = await mgr.api.post(
      `/oauth2/authorize?response_type=code&client_id=${appId}` +
        '&scope=' +
        encodeURIComponent('identify applications.commands applications.entitlements'),
      {
        permissions: '0',
        authorize: true,
        integration_type: 1,
        location_context: { guild_id: '10000', channel_id: '10000', channel_type: 10000 },
      }
    );

    const location = auth && auth.__status__ === undefined ? auth.location : null;
    if (!location) throw new Error('no-oauth-location');
    const code = new URL(location).searchParams.get('code');
    if (!code) throw new Error('no-oauth-code');

    const ticketRes = await mgr.api.post(`/applications/${appId}/proxy-tickets`, {});
    const ticket = ticketRes && ticketRes.__status__ === undefined ? ticketRes.ticket : null;
    if (!ticket) throw new Error('no-proxy-ticket');

    const referrer =
      `https://${appId}.discordsays.com/?instance_id=example-cl-instance` +
      `&platform=desktop&discord_proxy_ticket=${encodeURIComponent(ticket)}`;

    const dsAuth = await discordsays(
      appId,
      '/acf/authorize',
      { 'X-Auth-Token': '', 'X-Discord-Quest-ID': quest.id, Referer: referrer },
      { code }
    );

    if (!dsAuth.ok) {
      if (dsAuth.status === 403) {
        mgr.log('warn', 'achAgeGated', { name: quest.name });
        return false;
      }
      throw new Error(`acf/authorize ${dsAuth.status}`);
    }

    let token;
    try {
      token = JSON.parse(dsAuth.text).token;
    } catch {
      throw new Error('discordsays-non-json');
    }
    if (!token) throw new Error('no-discordsays-token');

    const target = task.target || 1;
    const prog = await discordsays(
      appId,
      '/acf/quest/progress',
      { 'X-Auth-Token': token, 'X-Discord-Quest-ID': quest.id, Referer: referrer },
      { progress: target, quest_id: quest.id }
    );

    if (!prog.ok) throw new Error(`acf/progress ${prog.status}`);

    mgr.log('ok', 'achForged', { name: quest.name });
    mgr.emit('progress', { id: quest.id, type: taskType, value: task.target || 1, target: task.target || 1 });
    forged = true;
  } catch (err) {
    mgr.log('error', 'achError', { name: quest.name, error: err.message });
  } finally {
    // ne révoque que les grants créés pendant ce run
    const after = await mgr.api.get('/oauth2/tokens');
    for (const g of Array.isArray(after) ? after : []) {
      if (!preIds.has(g.id) && g.application && g.application.id === appId) {
        await mgr.api.request('DELETE', `/oauth2/tokens/${g.id}`);
        mgr.log('debug', 'achRevoked', { id: g.id });
      }
    }
  }
  return forged;
}

export { farmActivity, bypassAchievement, findStreamKey };