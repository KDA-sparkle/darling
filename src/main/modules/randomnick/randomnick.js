import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

// Themed word pools, ported from the "Random Nickname" selfbot script.
const THEMES = {
  tech: {
    prefixes: ['cracked', 'pirated', 'bootleg', 'corrupted', 'glitched', 'patched', 'overclocked', 'bricked', 'rooted', 'jailbroken', 'modded', 'hacked', 'laggy', 'buffering', 'loading', 'frozen', 'crashed', 'bloated'],
    names: ['windows', 'linux', 'android', 'ios', 'chrome', 'firefox', 'safari', 'notepad', 'discord', 'minecraft', 'steam', 'nvidia', 'intel', 'amd', 'bios', 'driver', 'kernel', 'registry', 'taskbar', 'firewall'],
    suffixes: ['xp', 'vista', '7', '10', '11', '95', '2.0', 'beta', 'alpha', 'rc1', 'sp2', '64bit', 'lite', 'pro', 'home', 'ultimate', 'starter', 'mobile']
  },
  food: {
    prefixes: ['burnt', 'raw', 'frozen', 'expired', 'microwaved', 'overcooked', 'soggy', 'crispy', 'glazed', 'marinated', 'seasoned', 'spicy', 'mild', 'stale', 'fresh', 'rotten', 'moldy', 'crusty'],
    names: ['nugget', 'waffle', 'pancake', 'burrito', 'taco', 'ramen', 'sushi', 'pizza', 'burger', 'hotdog', 'pretzel', 'croissant', 'dumpling', 'noodle', 'biscuit', 'muffin', 'donut', 'bagel', 'nacho', 'kebab'],
    suffixes: ['supreme', 'deluxe', 'xl', 'combo', 'meal', 'extra', 'with cheese', 'no sauce', 'well done', 'to go', 'family size', 'value pack', 'limited edition', 'special', 'original', 'classic', 'new recipe', 'lite']
  },
  animal: {
    prefixes: ['feral', 'rabid', 'tamed', 'wild', 'domestic', 'exotic', 'rare', 'mutant', 'radioactive', 'glowing', 'invisible', 'giant', 'mini', 'ancient', 'extinct', 'cursed', 'haunted', 'possessed', 'demonic'],
    names: ['rat', 'pigeon', 'raccoon', 'possum', 'crow', 'cockroach', 'mongoose', 'ferret', 'weasel', 'badger', 'skunk', 'armadillo', 'platypus', 'capybara', 'axolotl', 'tardigrade', 'mantis', 'gecko', 'iguana', 'vulture'],
    suffixes: ['jr', 'sr', 'iii', 'the third', 'reborn', 'evolved', 'ascended', 'unleashed', 'unchained', 'unhinged', 'on the loose', 'at large', 'escaped', 'spotted', 'detected', 'wanted', 'caught', 'released', 'retired', 'active']
  },
  job: {
    prefixes: ['unemployed', 'retired', 'licensed', 'certified', 'professional', 'amateur', 'veteran', 'rookie', 'experienced', 'trained', 'untrained', 'fired', 'hired', 'promoted', 'demoted', 'suspended', 'on leave', 'part time', 'full time'],
    names: ['janitor', 'intern', 'manager', 'ceo', 'accountant', 'lawyer', 'dentist', 'surgeon', 'plumber', 'electrician', 'mechanic', 'welder', 'carpenter', 'architect', 'scientist', 'chemist', 'biologist', 'physicist', 'astronaut', 'pilot'],
    suffixes: ['night shift', 'on call', 'overtime', 'temp', 'contract', 'freelance', 'remote', 'hybrid', 'in office', 'wfh', 'underpaid', 'overworked', 'understaffed', 'laid off', 'outsourced', 'automated', 'replaced', 'downsized']
  },
  military: {
    prefixes: ['rogue', 'active', 'retired', 'discharged', 'deployed', 'classified', 'redacted', 'declassified', 'undercover', 'covert', 'black ops', 'spec ops', 'special', 'elite', 'tier 1', 'reserve', 'volunteer', 'drafted', 'awol'],
    names: ['private', 'corporal', 'sergeant', 'lieutenant', 'captain', 'major', 'colonel', 'general', 'admiral', 'commander', 'operative', 'agent', 'asset', 'handler', 'contractor', 'mercenary', 'soldier', 'sniper', 'medic', 'engineer'],
    suffixes: ['unit 1', 'squad a', 'fireteam', 'callsign', 'codename', 'echo', 'bravo', 'delta', 'alpha', 'omega', 'ghost', 'shadow', 'phantom', 'specter', 'wraith', 'reaper', 'viper', 'cobra', 'wolf', 'hawk']
  },
  location: {
    prefixes: ['local', 'regional', 'national', 'global', 'international', 'intergalactic', 'interdimensional', 'underground', 'suburban', 'rural', 'urban', 'coastal', 'inland', 'northern', 'southern', 'eastern', 'western', 'central', 'outer', 'inner'],
    names: ['walmart', 'mcdonalds', 'wendys', 'target', 'costco', 'ikea', 'amazon', 'aliexpress', 'wish', 'shein', 'gamestop', 'bestbuy', 'homedepot', 'lowes', 'subway', 'dominos', 'pizza hut', 'starbucks', 'dunkin', '7eleven'],
    suffixes: ['employee', 'manager', 'customer', 'regular', 'shareholder', 'investor', 'ceo', 'founder', 'mascot', 'spokesperson', 'ambassador', 'critic', 'reviewer', 'shopper', 'loyalist', 'member', 'vip', 'banned', 'trespassed', 'welcomed']
  },
  status: {
    prefixes: ['currently', 'actively', 'passively', 'secretly', 'publicly', 'officially', 'unofficially', 'allegedly', 'reportedly', 'suspiciously', 'conveniently', 'ironically', 'unfortunately', 'surprisingly', 'predictably', 'obviously', 'clearly', 'apparently', 'seemingly', 'genuinely'],
    names: ['coping', 'malding', 'seething', 'glazing', 'simping', 'raging', 'trolling', 'lurking', 'vibing', 'grinding', 'sweating', 'suffering', 'winning', 'losing', 'feeding', 'inting', 'carrying', 'boosting', 'smurfing'],
    suffixes: ['no cap', 'fr fr', 'on god', 'respectfully', 'unfortunately', 'allegedly', 'ironically', 'unironically', 'genuinely', 'literally', 'actually', 'ngl', 'tbh', 'imo', 'lowkey', 'highkey', 'deadass', 'forreal', 'believe it', 'trust']
  },
  gaming: {
    prefixes: ['hardstuck', 'boosted', 'smurfing', 'grinding', 'sweating', 'tryhard', 'casual', 'retired', 'washed', 'cracked', 'unranked', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'master', 'grandmaster', 'challenger', 'top 500'],
    names: ['support', 'jungler', 'toplaner', 'midlaner', 'adc', 'tank', 'healer', 'dps', 'sniper', 'rusher', 'camper', 'fragger', 'igl', 'entry', 'lurker', 'anchor', 'baiter', 'feeder', 'carry', 'flex'],
    suffixes: ['one trick', 'otp', 'main', 'spammer', 'abuser', 'enjoyer', 'hater', 'diff', 'gap', 'check', 'any%', 'no hit', 'pacifist', 'ironman', 'hardcore', 'speedrun', 'world record']
  }
}
const THEME_KEYS = Object.keys(THEMES)

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

/**
 * Keeps ONE selfbot account connected and sets a random themed nickname on a
 * chosen server (or all of them), on demand or on a timer. Emits: 'status',
 * 'log', 'guilds', 'rolled'.
 */
class RandomNickDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.config = null
    this._timer = null
  }

  useClient(client) {
    this.dropClient()
    this.client = client
    this.emitGuilds()
    this.applyTimer()
  }

  dropClient() {
    this.stopTimer()
    this.client = null
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
    this.applyTimer()
  }

  setEnabled(on) {
    this.enabled = !!on
    this.applyTimer()
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  emitGuilds() {
    if (!this.isOnline()) return
    try {
      const guilds = [...this.client.guilds.cache.values()].map((g) => ({ id: g.id, name: g.name }))
      guilds.sort((a, b) => a.name.localeCompare(b.name))
      this.emit('guilds', guilds)
    } catch {
      /* noop */
    }
  }

  genNick() {
    const key =
      this.config && this.config.theme && this.config.theme !== 'random'
        ? this.config.theme
        : pick(THEME_KEYS)
    const theme = THEMES[key] || THEMES[THEME_KEYS[0]]
    const roll = Math.random()
    let nick
    if (roll < 0.33) nick = `${pick(theme.prefixes)} ${pick(theme.names)}`
    else if (roll < 0.66) nick = `${pick(theme.names)} ${pick(theme.suffixes)}`
    else nick = `${pick(theme.prefixes)} ${pick(theme.names)} ${pick(theme.suffixes)}`
    return nick.slice(0, 32)
  }

  async setOne(guild, nick) {
    try {
      const me = guild.members?.me || guild.me
      if (!me) return false
      await me.setNickname(nick)
      return true
    } catch (err) {
      this.log('warn', `${guild.name} : ${err && err.message ? err.message : err}`)
      return false
    }
  }

  async roll() {
    if (!this.isOnline() || !this.config) return
    const nick = this.genNick()
    const target = this.config.target || 'all'
    let applied = false
    let guildName = ''
    if (target === 'all') {
      const guilds = [...this.client.guilds.cache.values()]
      let ok = 0
      for (const g of guilds) {
        if (await this.setOne(g, nick)) ok++
        await new Promise((r) => setTimeout(r, 400 + Math.floor(Math.random() * 400)))
      }
      applied = ok > 0
      guildName = `${ok}/${guilds.length} serveurs`
    } else {
      const g = this.client.guilds.cache.get(target)
      if (g) {
        applied = await this.setOne(g, nick)
        guildName = g.name
      } else {
        guildName = target
      }
    }
    this.emit('rolled', { nick, guild: guildName, ok: applied, at: Date.now() })
    if (applied) this.log('love', `pseudo « ${nick} » → ${guildName}`)
  }

  stopTimer() {
    if (this._timer) {
      clearInterval(this._timer)
      this._timer = null
    }
  }

  applyTimer() {
    this.stopTimer()
    const mins = this.config ? Math.max(0, Number(this.config.rotateMinutes) || 0) : 0
    if (this.enabled && mins > 0 && this.isOnline()) {
      this._timer = setInterval(() => void this.roll(), mins * 60000)
    }
  }

  async connect(token) {
    this.disconnect()
    this.emit('status', { link: 'connecting', tag: null, error: null })
    const client = new Client({ checkUpdate: false })
    this.client = client
    let lastDiag = null
    const onDiag = (e) => {
      lastDiag = e && e.message ? e.message : String(e)
    }
    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error(lastDiag ? `timeout, ${lastDiag}` : 'Discord ne répond pas (timeout).')),
          CONNECT_TIMEOUT_MS
        )
        client.on('error', onDiag)
        client.on('warn', onDiag)
        client.on('shardError', onDiag)
        client.once('ready', () => {
          clearTimeout(timeout)
          resolve()
        })
        client.login(token).catch((err) => {
          clearTimeout(timeout)
          const base = err && err.code === 'TOKEN_INVALID' ? 'Token invalide.' : (err && err.message) || 'login échoué'
          reject(new Error(lastDiag && !/invalide/i.test(base) ? `${base}, ${lastDiag}` : base))
        })
      })
      const tag = client.user ? client.user.tag : null
      this.emitGuilds()
      this.applyTimer()
      this.emit('status', { link: 'online', tag, error: null })
      this.log('love', `en ligne : ${tag} ♥`)
      return { ok: true, tag }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      this.emit('status', { link: 'error', tag: null, error: msg })
      this.log('error', msg)
      try {
        client.destroy()
      } catch {
        /* noop */
      }
      this.client = null
      return { ok: false, error: msg }
    }
  }

  disconnect() {
    this.stopTimer()
    if (this.client) {
      try {
        this.client.destroy()
      } catch {
        /* noop */
      }
    }
    this.client = null
    this.emit('status', { link: 'offline', tag: null, error: null })
  }
}

export default RandomNickDriver
