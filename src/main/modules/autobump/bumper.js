import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { Client, SnowflakeUtil } from 'discord.js-selfbot-v13';

const TEXT_TYPES = ['GUILD_TEXT', 'GUILD_NEWS'];
const WAIT_PATTERN = /(wait|attend|patient|cooldown|again in|encore)/i;
const MINUTES_PATTERN = /(\d+)\s*(minutes?|mins?)\b/i;
const TICK_MS = 5000;
const RETRY_MS = 5 * 60000;
const REPLY_WAIT_MS = 20000;

const TASK_DEFAULTS = {
    name: '',
    guildId: '',
    guildName: '',
    guildIcon: null,
    channelId: '',
    channelName: '',
    botId: '302050872383242240',
    botName: 'DISBOARD',
    command: 'bump',
    intervalMinutes: 120,
    jitterMinutes: 10,
    activeFrom: '',
    activeTo: '',
    activeDays: [],
    enabled: false,
    nextAt: null,
    lastAt: null,
    count: 0,
    lastResult: '',
};

class Bumper extends EventEmitter {
    constructor() {
        super();
        this.client = null;
        this.user = null;
        this.tasks = new Map();
        this.busy = false;
        this.ticker = setInterval(() => this.tick(), TICK_MS);
    }

    log(level, text, task = null) {
        this.emit('log', { level, text, task: task ? displayName(task) : null, at: Date.now() });
    }

    changed() {
        this.emit('tasks', this.list());
    }

    list() {
        return [...this.tasks.values()].map(task => ({ ...task }));
    }

    loadTasks(tasks = []) {
        this.tasks.clear();
        for (const task of tasks) this.tasks.set(task.id, { ...TASK_DEFAULTS, ...task });
    }

    // ---- Discord account ----

    async login(token) {
        await this.logout();
        const client = new Client();

        await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Discord ne répond pas (timeout).')), 30000);
            client.once('ready', () => {
                clearTimeout(timeout);
                resolve();
            });
            client.login(token).catch(err => {
                clearTimeout(timeout);
                reject(new Error(err.code === 'TOKEN_INVALID' ? 'Token invalide.' : err.message));
            });
        });

        this.client = client;
        this.user = {
            tag: client.user.tag,
            avatar: client.user.displayAvatarURL({ size: 128, format: 'png' }),
        };
        client.on('error', err => this.log('error', `Erreur Discord : ${err.message}`));
        this.log('love', `Connectée en tant que ${this.user.tag} ♥`);
        this.resume();
        return this.user;
    }

    async logout() {
        if (!this.client) return;
        this.client.destroy();
        this.client = null;
        this.user = null;
        this.changed();
    }

    requireClient() {
        if (!this.client) throw new Error('Pas connectée.');
        return this.client;
    }

    getGuilds() {
        return [...this.requireClient().guilds.cache.values()]
            .map(guild => ({
                id: guild.id,
                name: guild.name,
                icon: guild.iconURL({ size: 64, format: 'png' }),
            }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    getChannels(guildId) {
        const client = this.requireClient();
        const guild = client.guilds.cache.get(guildId);
        if (!guild) throw new Error('Serveur introuvable.');

        return [...guild.channels.cache.values()]
            .filter(channel => TEXT_TYPES.includes(channel.type))
            .filter(channel => {
                // The member cache can be incomplete for user accounts, so keep the channel when unsure.
                try {
                    const perms = channel.permissionsFor(client.user);
                    return !perms || perms.has('VIEW_CHANNEL');
                } catch {
                    return true;
                }
            })
            .sort((a, b) => (a.parent?.position ?? -1) - (b.parent?.position ?? -1) || a.position - b.position)
            .map(channel => ({
                id: channel.id,
                name: channel.name,
                category: channel.parent?.name ?? null,
            }));
    }

    async getCommands(channelId) {
        const channel = await this.requireClient().channels.fetch(channelId);
        const data = await channel.searchInteraction();
        const apps = new Map(data.applications.map(app => [app.id, app]));

        return data.application_commands
            .filter(cmd => cmd.type === 1 && !cmd.options?.some(opt => opt.required || opt.type <= 2))
            .map(cmd => {
                const app = apps.get(cmd.application_id);
                return {
                    botId: app?.bot_id ?? app?.bot?.id ?? cmd.application_id,
                    botName: app?.name ?? app?.bot?.username ?? 'Bot inconnu',
                    command: cmd.name,
                    description: cmd.description || '',
                };
            })
            .sort((a, b) => a.botName.localeCompare(b.botName) || a.command.localeCompare(b.command));
    }

    // ---- Tasks ----

    saveTask(data) {
        const existing = data.id ? this.tasks.get(data.id) : null;
        const task = {
            ...TASK_DEFAULTS,
            ...existing,
            ...pickEditable(data),
            id: existing?.id ?? crypto.randomUUID(),
        };
        if (!existing) {
            // A freshly created bump starts on its own — no need to press play.
            task.enabled = true;
            task.nextAt = fitWindow(Date.now(), task.activeFrom, task.activeTo, task.activeDays);
        } else if (existing.enabled && existing.nextAt && timingChanged(existing, task)) {
            // Changing the target or the timing restarts the countdown from now.
            task.nextAt = this.nextTime(task, task.lastAt ?? Date.now());
        }
        this.tasks.set(task.id, task);
        this.changed();
        if (task.enabled) this.tick();
        return { ...task };
    }

    removeTask(id) {
        this.tasks.delete(id);
        this.changed();
    }

    startTask(id) {
        const task = this.getTask(id);
        task.enabled = true;
        task.nextAt = fitWindow(Date.now(), task.activeFrom, task.activeTo, task.activeDays);
        this.log('love', 'Activée... je ne te lâcherai plus ♥', task);
        this.changed();
        this.tick();
    }

    stopTask(id) {
        const task = this.getTask(id);
        task.enabled = false;
        task.nextAt = null;
        this.log('info', 'Mise en pause. Pour l\'instant...', task);
        this.changed();
    }

    bumpNow(id) {
        const task = this.getTask(id);
        task.nextAt = Date.now();
        if (!task.enabled) {
            task.enabled = true;
            this.log('love', 'Activée ♥', task);
        }
        this.changed();
        this.tick();
    }

    getTask(id) {
        const task = this.tasks.get(id);
        if (!task) throw new Error('Bump introuvable.');
        return task;
    }

    // After a restart, overdue tasks are spread out a little instead of all firing at once.
    resume() {
        let offset = 3000;
        for (const task of this.tasks.values()) {
            if (!task.enabled) continue;
            if (!task.nextAt || task.nextAt < Date.now()) {
                task.nextAt = Date.now() + offset;
                offset += 8000 + Math.random() * 7000;
            }
        }
        const active = [...this.tasks.values()].filter(task => task.enabled).length;
        if (active) this.log('love', `Je reprends ${active} bump${active > 1 ? 's' : ''} là où on s'était arrêtées ♥`);
        this.changed();
    }

    nextTime(task, from) {
        const jitter = Math.random() * Math.max(0, task.jitterMinutes) * 60000;
        const next = from + Math.max(1, task.intervalMinutes) * 60000 + jitter;
        return fitWindow(Math.round(next), task.activeFrom, task.activeTo, task.activeDays);
    }

    async tick() {
        if (this.busy || !this.client) return;
        const due = [...this.tasks.values()]
            .filter(task => task.enabled && task.nextAt && task.nextAt <= Date.now())
            .sort((a, b) => a.nextAt - b.nextAt)[0];
        if (!due) return;

        this.busy = true;
        try {
            await this.bump(due);
        } finally {
            this.busy = false;
            this.changed();
        }
    }

    // Same request as the library's sendSlash, but awaited: sendSlash fires the POST without
    // waiting, so a refusal from Discord is swallowed and only shows up as "No responsed from Application".
    async sendCommand(channel, botId, commandName) {
        const data = await channel.searchInteraction();
        const app = data.applications.find(a => a.id === botId || a.bot_id === botId || a.bot?.id === botId);
        if (!app) throw new Error(`le bot ${botId} n'a aucune commande dans ce salon (pas sur le serveur, ou salon interdit)`);

        const command = data.application_commands.find(cmd =>
            cmd.application_id === app.id && cmd.type === 1 && [cmd.name, cmd.name_default].includes(commandName));
        if (!command) throw new Error(`/${commandName} introuvable pour ${app.name ?? botId}`);

        const body = {
            type: 2,
            application_id: app.id,
            guild_id: channel.guild?.id,
            channel_id: channel.id,
            session_id: this.client.sessionId,
            data: {
                version: command.version,
                id: command.id,
                name: command.name_default || command.name,
                type: command.type,
                options: [],
                attachments: [],
            },
            nonce: SnowflakeUtil.generate(),
        };
        if (command.guild_id) body.data.guild_id = channel.guild?.id;

        try {
            await this.client.api.interactions.post({ data: body, usePayloadJSON: true });
        } catch (err) {
            if (/captcha/i.test(`${err.code} ${err.message}`)) {
                throw new Error('Discord demande un captcha pour ce compte. Lance la commande une fois à la main dans Discord, puis réessaie.');
            }
            throw new Error(`Discord a refusé la commande : ${err.message}${err.code ? ` (code ${err.code})` : ''}`);
        }
    }

    // Resolves with the bot's answer in the channel, or null if it never shows up.
    // Bots like DISBOARD often reply after the library's own 5 s wait, sometimes by editing a "thinking..." message.
    waitForReply(channelId, botId, sentAt) {
        const client = this.client;
        return new Promise(resolve => {
            const check = (_old, msg = _old) => {
                if (msg.channelId !== channelId || msg.author?.id !== botId) return;
                if (msg.createdTimestamp < sentAt - 2000) return;
                const userId = msg.interaction?.user?.id ?? msg.interactionMetadata?.user?.id;
                if (userId && userId !== client.user.id) return;
                if (!replyText(msg)) return;
                done(msg);
            };
            const done = msg => {
                clearTimeout(timer);
                client.off('messageCreate', check);
                client.off('messageUpdate', check);
                resolve(msg);
            };
            const timer = setTimeout(() => done(null), REPLY_WAIT_MS);
            client.on('messageCreate', check);
            client.on('messageUpdate', check);
        });
    }

    async bump(task) {
        let reply = null;
        try {
            const channel = await this.client.channels.fetch(task.channelId);
            if (!channel?.sendSlash) throw new Error('ce salon ne peut pas recevoir de commandes');
            const replyPromise = this.waitForReply(channel.id, task.botId, Date.now());
            await this.sendCommand(channel, task.botId, task.command);
            reply = await replyPromise;
        } catch (err) {
            task.lastResult = `Erreur : ${err.message}`;
            task.nextAt = Date.now() + RETRY_MS;
            this.log('error', `/${task.command} a échoué (${err.message}). Je réessaie dans 5 min.`, task);
            return;
        }
        if (!this.tasks.has(task.id) || !task.enabled) return;

        const text = replyText(reply);
        const minutes = text.match(MINUTES_PATTERN);
        if (minutes && WAIT_PATTERN.test(text)) {
            task.lastResult = `Attente demandée : ${minutes[1]} min`;
            task.nextAt = fitWindow(Date.now() + (Number(minutes[1]) + 1) * 60000, task.activeFrom, task.activeTo, task.activeDays);
            this.log('warn', `Le bot veut que j'attende ${minutes[1]} min... d'accord, j'attendrai ♥`, task);
            return;
        }

        task.count++;
        task.lastAt = Date.now();
        task.lastResult = text ? truncate(text, 120) : 'Envoyé (le bot n\'a rien répondu que je puisse voir)';
        task.nextAt = this.nextTime(task, task.lastAt);
        this.log('love', text
            ? `/${task.command} envoyé ! Personne ne passera devant toi ♥`
            : `/${task.command} envoyé, mais le bot ne m'a pas répondu... je reviendrai quand même ♥`, task);
    }
}

function pickEditable(data) {
    const out = {};
    for (const key of ['name', 'guildId', 'guildName', 'guildIcon', 'channelId', 'channelName', 'botId', 'botName',
        'command', 'activeFrom', 'activeTo']) {
        if (data[key] !== undefined) out[key] = typeof data[key] === 'string' ? data[key].trim() : data[key];
    }
    if (data.intervalMinutes !== undefined) out.intervalMinutes = Math.max(1, Number(data.intervalMinutes) || 120);
    if (data.jitterMinutes !== undefined) out.jitterMinutes = Math.max(0, Number(data.jitterMinutes) || 0);
    if (data.activeDays !== undefined) {
        const days = Array.isArray(data.activeDays) ? data.activeDays : [];
        out.activeDays = [...new Set(days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    }
    if (out.command) out.command = out.command.replace(/^\//, '');
    return out;
}

function timingChanged(a, b) {
    if (['channelId', 'botId', 'command', 'intervalMinutes', 'jitterMinutes', 'activeFrom', 'activeTo']
        .some(key => a[key] !== b[key])) return true;
    return (a.activeDays ?? []).join(',') !== (b.activeDays ?? []).join(',');
}

function toMinutes(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + (m || 0);
}

// Moves a timestamp to the next moment inside the allowed daily window (if one is
// set) AND on an allowed weekday (activeDays: 0=Sun..6=Sat; empty = every day).
function fitWindow(ts, from, to, days) {
    const allowed = Array.isArray(days) && days.length ? days : null;
    const hasWindow = from && to && from !== to;
    if (!hasWindow && !allowed) return ts;

    const start = hasWindow ? toMinutes(from) : 0;
    const end = hasWindow ? toMinutes(to) : 24 * 60;
    const dayOk = (d) => !allowed || allowed.includes(d);

    const date = new Date(ts);
    const now = date.getHours() * 60 + date.getMinutes();
    const insideWindow = !hasWindow || (start < end ? now >= start && now < end : now >= start || now < end);
    if (insideWindow && dayOk(date.getDay())) return ts;

    // Walk forward to the next allowed window start on an allowed day (max ~8 days).
    const next = new Date(date);
    next.setHours(Math.floor(start / 60), start % 60, 0, 0);
    if (next.getTime() <= ts) next.setDate(next.getDate() + 1);
    for (let i = 0; i < 8 && !dayOk(next.getDay()); i++) next.setDate(next.getDate() + 1);
    return next.getTime() + Math.round(Math.random() * 3 * 60000);
}

function displayName(task) {
    return task.name || `${task.guildName || 'Serveur'} · #${task.channelName || '?'}`;
}

function replyText(reply) {
    if (!reply || typeof reply !== 'object') return '';
    const parts = [reply.content];
    for (const embed of reply.embeds ?? []) parts.push(embed.title, embed.description);
    return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export default Bumper;
