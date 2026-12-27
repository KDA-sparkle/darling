import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  Check,
  Clock,
  Compass,
  Copy,
  Download,
  FolderPlus,
  Grid3x3,
  Hash,
  Link2,
  Loader2,
  MapPin,
  Network,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Save,
  ScrollText,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  UserX,
  Volume2,
  Webhook,
  X
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, EmptyState, Field, PageHeader, Segmented, Toggle } from '../components/ui'
import {
  SK_CH,
  SK_COLORS,
  SK_PERMS,
  permHas,
  permToggle,
  type SkAuthMode,
  type SkBlueprint,
  type SkChannel,
  type SkEmoji,
  type SkEmojiSlots,
  type SkGuildSecurity,
  type SkBan,
  type SkAuditEntry,
  type SkEvent,
  type SkMember,
  type SkOnboarding,
  type SkRole,
  type SkSavedToken,
  type SkState,
  type SkWebhook,
  type SkWelcome,
  type SkWelcomeChannel
} from '@shared/serverkit'

const hex = (n: number): string => `#${(n & 0xffffff).toString(16).padStart(6, '0')}`
type Tab =
  | 'tree'
  | 'roles'
  | 'perms'
  | 'matrix'
  | 'channels'
  | 'members'
  | 'events'
  | 'webhooks'
  | 'emojis'
  | 'welcome'
  | 'onboarding'
  | 'audit'
  | 'blueprint'

function useSk(): [SkState | null, (s: SkState) => void] {
  const [s, setS] = useState<SkState | null>(null)
  useEffect(() => {
    void window.serverstudio.getState().then(setS)
    return window.serverstudio.onEvent(setS)
  }, [])
  return [s, setS]
}

// ---------------------------------------------------------------- connection
function ConnectCard({ mode: initMode, saved }: { mode: SkAuthMode; saved: SkSavedToken[] }): ReactNode {
  const [mode, setMode] = useState<SkAuthMode>(initMode)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [remember, setRemember] = useState(true)
  const [label, setLabel] = useState('')

  const connect = async (): Promise<void> => {
    setBusy(true)
    setErr(null)
    const r = await window.serverstudio.connect(mode, token)
    if (r.ok && remember) await window.serverstudio.saveToken(label.trim(), mode, token)
    setBusy(false)
    if (!r.ok) setErr(r.error ?? 'Échec')
  }

  const connectSaved = async (id: string): Promise<void> => {
    setBusyId(id)
    setErr(null)
    const r = await window.serverstudio.connectSaved(id)
    setBusyId(null)
    if (!r.ok) setErr(r.error ?? 'Échec')
  }

  return (
    <Card className="mx-auto max-w-lg">
      <div className="mb-4 flex items-center gap-2 text-[13px] font-semibold text-ink">
        <Plug className="size-4 text-accent" /> Connexion
      </div>

      {saved.length > 0 && (
        <div className="mb-5">
          <div className="mb-2 text-[12px] font-medium text-muted">Tokens enregistrés</div>
          <div className="space-y-1.5">
            {saved.map((sv) => (
              <div
                key={sv.id}
                className="flex items-center gap-2 rounded-lg border border-line/[0.08] bg-raised/40 px-3 py-2"
              >
                <Shield className="size-4 shrink-0 text-accent" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-ink">{sv.label}</div>
                  <div className="truncate text-[11px] text-faint">
                    {sv.mode === 'bot' ? 'Bot' : 'Selfbot'}
                    {sv.name ? ` · ${sv.name}` : ''}
                  </div>
                </div>
                <button
                  className="btn-primary !py-1.5 shrink-0"
                  disabled={busyId === sv.id}
                  onClick={() => connectSaved(sv.id)}
                >
                  {busyId === sv.id ? <Loader2 className="size-3.5 animate-spin" /> : <Plug className="size-3.5" />}
                  Connecter
                </button>
                <button
                  className="btn-ghost !px-2 !py-1.5 shrink-0 text-danger"
                  title="Oublier"
                  onClick={() => void window.serverstudio.removeToken(sv.id)}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-4 text-[12px] font-medium text-muted">Ou un nouveau token</div>
        </div>
      )}

      <div className="space-y-4">
        <Field label="Mode" hint="Bot = aucun risque. Selfbot = ton compte, contraire aux CGU Discord.">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'bot', label: 'Bot' },
              { value: 'selfbot', label: 'Selfbot' }
            ]}
          />
        </Field>

        {mode === 'selfbot' && (
          <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 p-3 text-[12px] text-danger">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              Le mode selfbot utilise ton <b>token utilisateur</b> pour créer rôles/salons. C'est un
              selfbot, contraire aux CGU de Discord, risque de bannissement. Utilise un compte
              secondaire.
            </span>
          </div>
        )}

        <Field
          label={mode === 'bot' ? 'Token du bot' : 'Token utilisateur'}
          hint={mode === 'bot' ? 'Le bot doit être dans le serveur, avec les permissions.' : undefined}
        >
          <input
            className="input"
            type="password"
            value={token}
            placeholder={mode === 'bot' ? 'Bot token…' : 'User token…'}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && token.trim() && connect()}
          />
        </Field>

        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 text-[13px] text-ink">
            <Save className="size-4 text-accent" /> Retenir ce token
          </span>
          <Toggle on={remember} onChange={setRemember} label="Retenir ce token" />
        </div>
        {remember && (
          <Field label="Nom (optionnel)">
            <input
              className="input"
              value={label}
              placeholder="ex. Bot principal"
              maxLength={40}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
        )}

        {err && <p className="break-words text-[12px] text-danger">{err}</p>}

        <button className="btn-primary w-full" disabled={busy || !token.trim()} onClick={connect}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}
          Se connecter
        </button>
      </div>
    </Card>
  )
}

// -------------------------------------------------------------- architecture
function TreeTab({ s }: { s: SkState }): ReactNode {
  const st = s.structure
  if (!st) return null
  const cats = st.channels.filter((c) => c.type === SK_CH.category)
  const under = (parentId: string | null): SkChannel[] =>
    st.channels.filter((c) => c.type !== SK_CH.category && c.parentId === parentId)
  const chIcon = (t: number): ReactNode =>
    t === SK_CH.voice || t === SK_CH.stage ? <Volume2 className="size-3.5" /> : <Hash className="size-3.5" />
  const del = (id: string): void => {
    if (confirm('Supprimer ce salon ?')) void window.serverstudio.deleteChannel(id)
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <Card>
        <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
          Salons ({st.channels.length})
        </div>
        <div className="space-y-3">
          {under(null).map((c) => (
            <ChannelRow key={c.id} c={c} icon={chIcon(c.type)} onDel={() => del(c.id)} />
          ))}
          {cats.map((cat) => (
            <div key={cat.id}>
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <span className="truncate">{cat.name}</span>
                <button className="btn-ghost !px-1.5 !py-0.5 hover:!text-danger" onClick={() => del(cat.id)}>
                  <Trash2 className="size-3" />
                </button>
              </div>
              <div className="mt-1 space-y-1 border-l border-line/10 pl-3">
                {under(cat.id).map((c) => (
                  <ChannelRow key={c.id} c={c} icon={chIcon(c.type)} onDel={() => del(c.id)} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
          Rôles ({st.roles.length})
        </div>
        <div className="space-y-1">
          {st.roles.map((r) => (
            <div key={r.id} className="flex items-center gap-2 py-1 text-[13px]">
              <span className="size-3 shrink-0 rounded-full" style={{ background: r.color ? hex(r.color) : '#99aab5' }} />
              <span className={cx('truncate', r.name === '@everyone' && 'text-faint')}>{r.name}</span>
              {r.managed && <span className="chip ml-auto text-faint">auto</span>}
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

function ChannelRow({ c, icon, onDel }: { c: SkChannel; icon: ReactNode; onDel: () => void }): ReactNode {
  return (
    <div className="group flex items-center gap-2 text-[13px] text-ink">
      <span className="text-faint">{icon}</span>
      <span className="truncate">{c.name}</span>
      <button
        className="btn-ghost ml-auto !px-1.5 !py-0.5 opacity-0 transition hover:!text-danger group-hover:opacity-100"
        onClick={onDel}
      >
        <Trash2 className="size-3" />
      </button>
    </div>
  )
}

// --------------------------------------------------------------------- roles
function RolesTab({ s }: { s: SkState }): ReactNode {
  const [name, setName] = useState('')
  const [color, setColor] = useState(SK_COLORS[0])
  const [hoist, setHoist] = useState(false)
  const [mentionable, setMentionable] = useState(false)
  const [perms, setPerms] = useState('0')
  const [busy, setBusy] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)

  const create = async (): Promise<void> => {
    if (!name.trim()) return
    setBusy(true)
    await window.serverstudio.createRole({ name: name.trim(), color, hoist, mentionable, permissions: perms })
    setBusy(false)
    setName('')
    setPerms('0')
  }
  const del = (id: string, rname: string): void => {
    if (confirm(`Supprimer le rôle "${rname}" ?`)) void window.serverstudio.deleteRole(id)
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <div className="mb-4 text-[13px] font-semibold text-ink">Créer un rôle</div>
        <div className="space-y-4">
          <Field label="Nom">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Modérateur" />
          </Field>
          <Field label="Couleur">
            <div className="flex flex-wrap gap-2">
              {SK_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setColor(c)}
                  className={cx('size-7 rounded-full ring-2 transition', color === c ? 'ring-ink' : 'ring-transparent')}
                  style={{ background: hex(c) }}
                />
              ))}
            </div>
          </Field>
          <div className="flex gap-6">
            <label className="flex items-center gap-2 text-[12.5px] text-ink">
              <Toggle on={hoist} onChange={setHoist} /> Afficher séparément
            </label>
            <label className="flex items-center gap-2 text-[12.5px] text-ink">
              <Toggle on={mentionable} onChange={setMentionable} /> Mentionnable
            </label>
          </div>
          <Field label="Permissions">
            <div className="grid grid-cols-2 gap-1.5">
              {SK_PERMS.map((p) => {
                const on = permHas(perms, p.bit)
                return (
                  <button
                    key={p.key}
                    onClick={() => setPerms(permToggle(perms, p.bit, !on))}
                    className={cx(
                      'rounded-md border px-2 py-1 text-left text-[11.5px] transition',
                      on ? 'border-accent/50 bg-accent/15 text-ink' : 'border-line/10 text-muted hover:text-ink'
                    )}
                  >
                    {p.label}
                  </button>
                )
              })}
            </div>
          </Field>
          <button className="btn-primary w-full" disabled={busy || !name.trim()} onClick={create}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Créer le rôle
          </button>
        </div>
      </Card>

      <Card>
        <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
          Rôles existants
        </div>
        <div className="space-y-1">
          {s.structure?.roles.map((r) => (
            <div key={r.id}>
              <div className="group flex items-center gap-2 py-1 text-[13px]">
                <span className="size-3 shrink-0 rounded-full" style={{ background: r.color ? hex(r.color) : '#99aab5' }} />
                <span className={cx('truncate', r.name === '@everyone' && 'text-faint')}>{r.name}</span>
                {!r.managed && (
                  <button
                    className={cx(
                      'btn-ghost ml-auto !px-1.5 !py-0.5 transition',
                      editId === r.id ? '!text-accent' : 'opacity-0 group-hover:opacity-100'
                    )}
                    title="Modifier"
                    onClick={() => setEditId((x) => (x === r.id ? null : r.id))}
                  >
                    <Pencil className="size-3" />
                  </button>
                )}
                {!r.managed && r.name !== '@everyone' && (
                  <button
                    className="btn-ghost !px-1.5 !py-0.5 opacity-0 transition hover:!text-danger group-hover:opacity-100"
                    title="Supprimer"
                    onClick={() => del(r.id, r.name)}
                  >
                    <Trash2 className="size-3" />
                  </button>
                )}
              </div>
              {editId === r.id && <RoleEditor role={r} onClose={() => setEditId(null)} />}
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

// Inline editor to modify an existing role (rename, recolor, flags, permissions).
function RoleEditor({ role, onClose }: { role: SkRole; onClose: () => void }): ReactNode {
  const [name, setName] = useState(role.name)
  const [color, setColor] = useState(role.color || SK_COLORS[0])
  const [hoist, setHoist] = useState(role.hoist)
  const [mentionable, setMentionable] = useState(role.mentionable)
  const [perms, setPerms] = useState(role.permissions || '0')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const everyone = role.name === '@everyone'

  const save = async (): Promise<void> => {
    setBusy(true)
    setErr(null)
    const r = await window.serverstudio.editRole(role.id, {
      name: everyone ? undefined : name.trim(),
      color: everyone ? undefined : color,
      hoist: everyone ? undefined : hoist,
      mentionable: everyone ? undefined : mentionable,
      permissions: perms
    })
    setBusy(false)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Échec (permissions du compte ?)')
  }

  return (
    <div className="mb-2 mt-1 space-y-3 rounded-lg border border-line/10 bg-base/40 p-3">
      {!everyone && (
        <>
          <Field label="Nom">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Couleur">
            <div className="flex flex-wrap gap-2">
              {SK_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setColor(c)}
                  className={cx('size-6 rounded-full ring-2 transition', color === c ? 'ring-ink' : 'ring-transparent')}
                  style={{ background: hex(c) }}
                />
              ))}
            </div>
          </Field>
          <div className="flex gap-6">
            <label className="flex items-center gap-2 text-[12.5px] text-ink">
              <Toggle on={hoist} onChange={setHoist} /> Afficher séparément
            </label>
            <label className="flex items-center gap-2 text-[12.5px] text-ink">
              <Toggle on={mentionable} onChange={setMentionable} /> Mentionnable
            </label>
          </div>
        </>
      )}
      <Field label="Permissions">
        <div className="grid grid-cols-2 gap-1.5">
          {SK_PERMS.map((p) => {
            const on = permHas(perms, p.bit)
            return (
              <button
                key={p.key}
                onClick={() => setPerms(permToggle(perms, p.bit, !on))}
                className={cx(
                  'rounded-md border px-2 py-1 text-left text-[11.5px] transition',
                  on ? 'border-accent/50 bg-accent/15 text-ink' : 'border-line/10 text-muted hover:text-ink'
                )}
              >
                {p.label}
              </button>
            )
          })}
        </div>
      </Field>
      {err && <p className="text-[12px] text-danger">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-primary flex-1" disabled={busy} onClick={save}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Enregistrer
        </button>
        <button className="btn-quiet" onClick={onClose}>
          Annuler
        </button>
      </div>
    </div>
  )
}

// --------------------------------------------------------------- permissions
type TriState = 'inherit' | 'allow' | 'deny'
function PermsTab({ s }: { s: SkState }): ReactNode {
  const channels = (s.structure?.channels ?? []).filter((c) => c.type !== SK_CH.category)
  const roles = s.structure?.roles ?? []
  const [channelId, setChannelId] = useState('')
  const [roleId, setRoleId] = useState('')
  const [tri, setTri] = useState<Record<string, TriState>>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const chPerms = useMemo(() => SK_PERMS.filter((p) => p.channel), [])

  const apply = async (): Promise<void> => {
    if (!channelId || !roleId) return
    let allow = '0'
    let deny = '0'
    for (const p of chPerms) {
      const v = tri[p.key] ?? 'inherit'
      if (v === 'allow') allow = permToggle(allow, p.bit, true)
      else if (v === 'deny') deny = permToggle(deny, p.bit, true)
    }
    setBusy(true)
    try {
      const r = await window.serverstudio.setOverwrite({ channelId, targetId: roleId, allow, deny })
      if (!r.ok) return
    } finally {
      setBusy(false)
    }
    setDone(true)
    window.setTimeout(() => setDone(false), 1800)
  }

  return (
    <Card className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-2 text-[13px] font-semibold text-ink">
        <Shield className="size-4 text-accent" /> Permissions par salon
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Salon">
          <select className="input" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
            <option value="">- choisir -</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rôle">
          <select className="input" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">- choisir -</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {channelId && roleId && (
        <div className="mt-5 space-y-2">
          {chPerms.map((p) => {
            const v = tri[p.key] ?? 'inherit'
            return (
              <div key={p.key} className="flex items-center justify-between gap-3">
                <span className="text-[12.5px] text-ink">{p.label}</span>
                <Segmented
                  value={v}
                  onChange={(nv) => setTri((x) => ({ ...x, [p.key]: nv }))}
                  options={[
                    { value: 'inherit', label: '-' },
                    { value: 'allow', label: '✓' },
                    { value: 'deny', label: '✕' }
                  ]}
                />
              </div>
            )
          })}
          <button className="btn-primary mt-3 w-full" disabled={busy} onClick={apply}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Shield className="size-4" />}
            {done ? 'Appliqué ✓' : 'Appliquer la surcharge'}
          </button>
        </div>
      )}
    </Card>
  )
}

// -------------------------------------------------------------- perm matrix
/** Resolve a role's current tri-state for one permission bit on one channel. */
function cellState(ch: SkChannel, roleId: string, bit: bigint): TriState {
  const ow = ch.overwrites.find((o) => o.targetId === roleId && o.type === 0)
  if (!ow) return 'inherit'
  if (permHas(ow.allow, bit)) return 'allow'
  if (permHas(ow.deny, bit)) return 'deny'
  return 'inherit'
}

function MatrixTab({ s }: { s: SkState }): ReactNode {
  const channels = (s.structure?.channels ?? []).filter((c) => c.type !== SK_CH.category)
  const roles = s.structure?.roles ?? []
  const chPerms = useMemo(() => SK_PERMS.filter((p) => p.channel), [])
  const [permKey, setPermKey] = useState(chPerms[0]?.key ?? '')
  // optimistic overrides keyed by `${channelId}:${roleId}` until a refresh lands
  const [pending, setPending] = useState<Record<string, TriState>>({})
  const [busyCell, setBusyCell] = useState<string | null>(null)

  const perm = chPerms.find((p) => p.key === permKey) ?? chPerms[0]

  const cycle = async (ch: SkChannel, roleId: string): Promise<void> => {
    if (!perm) return
    const cellKey = `${ch.id}:${roleId}`
    const current = pending[cellKey] ?? cellState(ch, roleId, perm.bit)
    const next: TriState = current === 'inherit' ? 'allow' : current === 'allow' ? 'deny' : 'inherit'

    // merge into any existing overwrite so OTHER permission bits are preserved
    const ow = ch.overwrites.find((o) => o.targetId === roleId && o.type === 0)
    let allow = ow?.allow ?? '0'
    let deny = ow?.deny ?? '0'
    allow = permToggle(allow, perm.bit, next === 'allow')
    deny = permToggle(deny, perm.bit, next === 'deny')

    setPending((p) => ({ ...p, [cellKey]: next }))
    setBusyCell(cellKey)
    // release this cell only: another one may have become busy since
    const release = (): void => setBusyCell((c) => (c === cellKey ? null : c))
    let released = false
    try {
      const r = await window.serverstudio.setOverwrite({ channelId: ch.id, targetId: roleId, allow, deny })
      release()
      released = true
      // reconcile real overwrites from Discord (nothing to reconcile on failure)
      if (r.ok) await window.serverstudio.refresh()
    } finally {
      if (!released) release()
      // drop the optimistic entry, which also reverts it on failure
      setPending((p) => {
        const n = { ...p }
        delete n[cellKey]
        return n
      })
    }
  }

  if (!perm) return <EmptyState text="Aucune permission de salon disponible." />

  const glyph = (v: TriState): string => (v === 'allow' ? '✓' : v === 'deny' ? '✕' : '-')
  const tone = (v: TriState): string =>
    v === 'allow'
      ? 'bg-ok/15 text-ok hover:bg-ok/25'
      : v === 'deny'
        ? 'bg-danger/15 text-danger hover:bg-danger/25'
        : 'text-faint hover:bg-raised/60'

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <Grid3x3 className="size-4 text-accent" /> Matrice des permissions
        </div>
        <select className="input max-w-[240px]" value={permKey} onChange={(e) => setPermKey(e.target.value)}>
          {chPerms.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      <p className="mb-3 text-[12px] text-faint">
        Clique une case pour alterner hériter (-) → autoriser (✓) → refuser (✕). La modification
        s’applique au salon aussitôt.
      </p>

      <div className="overflow-auto rounded-lg border border-line/10">
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="bg-raised/50">
              <th className="sticky left-0 z-10 min-w-[160px] bg-raised/90 px-3 py-2 text-left font-medium text-muted">
                Salon
              </th>
              {roles.map((r) => (
                <th key={r.id} className="px-2 py-2 text-center font-medium text-muted" title={r.name}>
                  <span className="block max-w-[72px] truncate">{r.name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {channels.map((ch) => (
              <tr key={ch.id} className="border-t border-line/[0.06]">
                <td className="sticky left-0 z-10 bg-base/90 px-3 py-1.5 font-medium text-ink">
                  <span className="flex items-center gap-1.5">
                    {ch.type === SK_CH.voice ? (
                      <Volume2 className="size-3.5 text-faint" />
                    ) : (
                      <Hash className="size-3.5 text-faint" />
                    )}
                    <span className="max-w-[140px] truncate">{ch.name}</span>
                  </span>
                </td>
                {roles.map((r) => {
                  const cellKey = `${ch.id}:${r.id}`
                  const v = pending[cellKey] ?? cellState(ch, r.id, perm.bit)
                  return (
                    <td key={r.id} className="px-1 py-1 text-center">
                      <button
                        className={cx(
                          'mx-auto grid size-7 place-items-center rounded-md font-semibold transition',
                          tone(v),
                          busyCell === cellKey && 'opacity-50'
                        )}
                        disabled={busyCell === cellKey}
                        onClick={() => cycle(ch, r.id)}
                        title={`${ch.name} · ${r.name}`}
                      >
                        {busyCell === cellKey ? <Loader2 className="size-3.5 animate-spin" /> : glyph(v)}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ channels
function ChannelsTab({ s }: { s: SkState }): ReactNode {
  const cats = (s.structure?.channels ?? []).filter((c) => c.type === SK_CH.category)
  const [type, setType] = useState<number>(SK_CH.text)
  const [name, setName] = useState('')
  const [parentId, setParentId] = useState('')
  const [topic, setTopic] = useState('')
  const [busy, setBusy] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const channels = [...(s.structure?.channels ?? [])].sort((a, b) => a.position - b.position)

  const create = async (): Promise<void> => {
    if (!name.trim()) return
    setBusy(true)
    try {
      const r = await window.serverstudio.createChannel({
        type,
        name: name.trim(),
        parentId: type === SK_CH.category ? null : parentId || null,
        topic: topic.trim() || undefined
      })
      // keep the input on failure so it can be retried (the reason is in the log)
      if (!r.ok) return
      setName('')
      setTopic('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-4 lg:grid-cols-2">
    <Card>
      <div className="mb-4 flex items-center gap-2 text-[13px] font-semibold text-ink">
        <FolderPlus className="size-4 text-accent" /> Créer un salon
      </div>
      <div className="space-y-4">
        <Field label="Type">
          <Segmented
            value={String(type)}
            onChange={(v) => setType(Number(v))}
            options={[
              { value: String(SK_CH.category), label: 'Catégorie' },
              { value: String(SK_CH.text), label: 'Textuel' },
              { value: String(SK_CH.voice), label: 'Vocal' }
            ]}
          />
        </Field>
        <Field label="Nom">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="général" />
        </Field>
        {type !== SK_CH.category && (
          <Field label="Catégorie parente">
            <select className="input" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">- aucune -</option>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {type === SK_CH.text && (
          <Field label="Sujet (optionnel)">
            <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} />
          </Field>
        )}
        <button className="btn-primary w-full" disabled={busy || !name.trim()} onClick={create}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Créer
        </button>
      </div>
    </Card>

    <Card>
      <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
        Salons existants
      </div>
      <div className="space-y-1">
        {channels.map((c) => (
          <div key={c.id}>
            <div className="group flex items-center gap-2 py-1 text-[13px]">
              {c.type === SK_CH.category ? (
                <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-faint">{c.name}</span>
              ) : (
                <>
                  <span className="shrink-0 text-faint">{c.type === SK_CH.voice ? '🔊' : '#'}</span>
                  <span className="truncate">{c.name}</span>
                </>
              )}
              <button
                className={cx(
                  'btn-ghost ml-auto !px-1.5 !py-0.5 transition',
                  editId === c.id ? '!text-accent' : 'opacity-0 group-hover:opacity-100'
                )}
                title="Modifier"
                onClick={() => setEditId((x) => (x === c.id ? null : c.id))}
              >
                <Pencil className="size-3" />
              </button>
            </div>
            {editId === c.id && <ChannelEditor channel={c} onClose={() => setEditId(null)} />}
          </div>
        ))}
      </div>
    </Card>
    </div>
  )
}

// Inline editor to rename an existing channel and set its topic.
function ChannelEditor({ channel, onClose }: { channel: SkChannel; onClose: () => void }): ReactNode {
  const [name, setName] = useState(channel.name)
  const [topic, setTopic] = useState(channel.topic ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const isText = channel.type === SK_CH.text

  const save = async (): Promise<void> => {
    if (!name.trim()) return
    setBusy(true)
    setErr(null)
    const r = await window.serverstudio.editChannel(channel.id, {
      name: name.trim(),
      topic: isText ? topic : undefined
    })
    setBusy(false)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Échec (permissions du compte ?)')
  }

  return (
    <div className="mb-2 mt-1 space-y-3 rounded-lg border border-line/10 bg-base/40 p-3">
      <Field label="Nom">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {isText && (
        <Field label="Sujet">
          <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} />
        </Field>
      )}
      {err && <p className="text-[12px] text-danger">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-primary flex-1" disabled={busy || !name.trim()} onClick={save}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Enregistrer
        </button>
        <button className="btn-quiet" onClick={onClose}>
          Annuler
        </button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------- members
const TIMEOUTS = [
  { v: 60, label: '1 h' },
  { v: 10, label: '10 min' },
  { v: 1440, label: '1 jour' },
  { v: 10080, label: '1 semaine' },
  { v: 0, label: 'retirer' }
]
function MembersTab({ s }: { s: SkState }): ReactNode {
  const [view, setView] = useState<'members' | 'bans' | 'audit'>('members')
  return (
    <div className="space-y-4">
      <Segmented
        value={view}
        onChange={setView}
        options={[
          { value: 'members', label: 'Membres' },
          { value: 'bans', label: 'Bannis' },
          { value: 'audit', label: 'Journal d’audit' }
        ]}
      />
      {view === 'members' && <MembersList s={s} />}
      {view === 'bans' && <BansPanel s={s} />}
      {view === 'audit' && <AuditLogPanel s={s} />}
    </div>
  )
}

const BAN_PURGE = [
  { v: 0, label: 'aucun message' },
  { v: 1, label: 'messages des 24 h' },
  { v: 7, label: 'messages des 7 jours' }
]
type BulkAction = 'timeout' | 'untimeout' | 'kick' | 'ban' | 'addRole' | 'removeRole'
const BULK_LABEL: Record<BulkAction, string> = {
  timeout: 'Timeout',
  untimeout: 'Retirer le timeout',
  kick: 'Expulser',
  ban: 'Bannir',
  addRole: 'Ajouter le rôle',
  removeRole: 'Retirer le rôle'
}
const isTimedOut = (m: SkMember): boolean => !!m.timeoutUntil && Date.parse(m.timeoutUntil) > Date.now()

function MembersList({ s }: { s: SkState }): ReactNode {
  const [members, setMembers] = useState<SkMember[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [reason, setReason] = useState('')
  const [to, setTo] = useState(60)
  const [purge, setPurge] = useState(1)
  const [msg, setMsg] = useState<string | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [roleFilter, setRoleFilter] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState<BulkAction>('timeout')
  const [bulkRole, setBulkRole] = useState('')
  const [progress, setProgress] = useState<string | null>(null)

  const roles = (s.structure?.roles ?? []).filter((r) => r.id !== s.guildId)
  const assignable = roles.filter((r) => !r.managed)
  const load = async (): Promise<void> => {
    setLoading(true)
    setMembers(await window.serverstudio.listMembers(query))
    setSel(new Set())
    setLoading(false)
  }
  useEffect(() => {
    setRoleFilter('')
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.guildId])

  const shown = roleFilter
    ? roleFilter === '__timeout'
      ? members.filter(isTimedOut)
      : members.filter((m) => m.roles.includes(roleFilter))
    : members
  const nameOf = (m: SkMember): string => m.nick || m.username
  const toggle = (id: string): void =>
    setSel((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allShownSelected = shown.length > 0 && shown.every((m) => sel.has(m.id))

  const doTimeout = async (m: SkMember, minutes: number): Promise<void> => {
    const r = await window.serverstudio.timeoutMember(m.id, minutes, reason || undefined)
    setMsg(r.ok ? (minutes > 0 ? `Timeout appliqué à ${nameOf(m)}` : `Timeout retiré à ${nameOf(m)}`) : (r.error ?? 'Échec'))
    if (r.ok) void load()
  }
  const doKick = async (m: SkMember): Promise<void> => {
    if (!confirm(`Expulser ${nameOf(m)} ?`)) return
    const r = await window.serverstudio.kickMember(m.id, reason || undefined)
    setMsg(r.ok ? `${nameOf(m)} expulsé` : (r.error ?? 'Échec'))
    if (r.ok) void load()
  }
  const doBan = async (m: SkMember): Promise<void> => {
    const label = BAN_PURGE.find((p) => p.v === purge)?.label ?? ''
    if (!confirm(`Bannir ${nameOf(m)} ? (supprime : ${label})`)) return
    const r = await window.serverstudio.banMember(m.id, purge, reason || undefined)
    setMsg(r.ok ? `${nameOf(m)} banni` : (r.error ?? 'Échec'))
    if (r.ok) void load()
  }

  const runBulk = async (): Promise<void> => {
    const targets = members.filter((m) => sel.has(m.id))
    if (targets.length === 0) return
    if ((bulk === 'addRole' || bulk === 'removeRole') && !bulkRole) {
      setMsg('Choisis un rôle.')
      return
    }
    if (bulk === 'kick' || bulk === 'ban') {
      if (!confirm(`${BULK_LABEL[bulk]} ${targets.length} membre(s) ?`)) return
    }
    const errors: string[] = []
    try {
      for (let i = 0; i < targets.length; i++) {
        const m = targets[i]
        setProgress(`${i + 1}/${targets.length}`)
        const why = reason || undefined
        const r =
          bulk === 'timeout'
            ? await window.serverstudio.timeoutMember(m.id, to > 0 ? to : 60, why)
            : bulk === 'untimeout'
              ? await window.serverstudio.timeoutMember(m.id, 0, why)
              : bulk === 'kick'
                ? await window.serverstudio.kickMember(m.id, why)
                : bulk === 'ban'
                  ? await window.serverstudio.banMember(m.id, purge, why)
                  : bulk === 'addRole'
                    ? await window.serverstudio.addMemberRole(m.id, bulkRole)
                    : await window.serverstudio.removeMemberRole(m.id, bulkRole)
        if (!r.ok) errors.push(`${nameOf(m)} : ${r.error ?? 'échec'}`)
        if (i < targets.length - 1) await new Promise((res) => setTimeout(res, 800))
      }
    } finally {
      setProgress(null)
    }
    setMsg(
      errors.length
        ? `${targets.length - errors.length}/${targets.length} réussi(s). ${errors.slice(0, 5).join(' · ')}${errors.length > 5 ? ' …' : ''}`
        : `${BULK_LABEL[bulk]} : ${targets.length} membre(s) traité(s).`
    )
    void load()
  }

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1">
          <Field label="Rechercher un membre">
            <div className="flex gap-2">
              <input
                className="input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="pseudo… (vide = 100 premiers)"
                onKeyDown={(e) => e.key === 'Enter' && load()}
              />
              <button className="btn-quiet shrink-0" onClick={() => void load()}>
                {loading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
              </button>
            </div>
          </Field>
        </div>
        <Field label="Filtrer">
          <select className="input" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="">Tous</option>
            <option value="__timeout">En timeout</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Durée timeout">
          <select className="input" value={to} onChange={(e) => setTo(Number(e.target.value))}>
            {TIMEOUTS.map((o) => (
              <option key={o.v} value={o.v}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ban : supprimer">
          <select className="input" value={purge} onChange={(e) => setPurge(Number(e.target.value))}>
            {BAN_PURGE.map((o) => (
              <option key={o.v} value={o.v}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="min-w-[160px] flex-1">
          <Field label="Raison (audit-log)">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="optionnel" />
          </Field>
        </div>
      </Card>

      {sel.size > 0 && (
        <Card className="flex flex-wrap items-center gap-2">
          <span className="text-[12.5px] text-ink">{sel.size} sélectionné(s)</span>
          <select className="input !w-auto" value={bulk} onChange={(e) => setBulk(e.target.value as BulkAction)}>
            {(Object.keys(BULK_LABEL) as BulkAction[]).map((k) => (
              <option key={k} value={k}>
                {BULK_LABEL[k]}
              </option>
            ))}
          </select>
          {(bulk === 'addRole' || bulk === 'removeRole') && (
            <select className="input !w-auto" value={bulkRole} onChange={(e) => setBulkRole(e.target.value)}>
              <option value="">Choisir un rôle</option>
              {assignable.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
          )}
          <button
            className={cx('btn-primary', (bulk === 'ban' || bulk === 'kick') && '!bg-danger')}
            disabled={progress !== null}
            onClick={() => void runBulk()}
          >
            {progress ? <Loader2 className="size-4 animate-spin" /> : null}
            {progress ? `En cours ${progress}` : 'Appliquer'}
          </button>
          <button className="btn-quiet" disabled={progress !== null} onClick={() => setSel(new Set())}>
            Désélectionner
          </button>
        </Card>
      )}

      {msg && <p className="break-words text-[12px] text-muted">{msg}</p>}

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
            Membres ({shown.length}
            {shown.length !== members.length ? `/${members.length}` : ''})
          </span>
          {shown.length > 0 && (
            <button
              className="text-[11.5px] text-faint hover:text-ink"
              onClick={() =>
                setSel((prev) => {
                  const n = new Set(prev)
                  for (const m of shown) {
                    if (allShownSelected) n.delete(m.id)
                    else n.add(m.id)
                  }
                  return n
                })
              }
            >
              {allShownSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
            </button>
          )}
        </div>
        {shown.length === 0 ? (
          <p className="py-6 text-center text-[12px] text-faint">
            {members.length === 0 ? (
              <>
                Aucun membre chargé. (Le bot a besoin de l'intent <b>GUILD_MEMBERS</b> pour lister.)
              </>
            ) : (
              'Aucun membre ne correspond à ce filtre.'
            )}
          </p>
        ) : (
          <div className="max-h-[460px] space-y-1 overflow-y-auto">
            {shown.map((m) => {
              const timed = isTimedOut(m)
              return (
                <div key={m.id}>
                  <div
                    className={cx(
                      'flex items-center gap-2 rounded-lg border p-2',
                      sel.has(m.id) ? 'border-accent/40 bg-accent/5' : 'border-line/10'
                    )}
                  >
                    <input
                      type="checkbox"
                      className="size-3.5 shrink-0"
                      checked={sel.has(m.id)}
                      onChange={() => toggle(m.id)}
                    />
                    {m.avatar ? (
                      <img src={m.avatar} alt="" className="size-7 rounded-full" />
                    ) : (
                      <span className="grid size-7 place-items-center rounded-full bg-raised text-[11px] text-faint">
                        {m.username.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] text-ink">{nameOf(m)}</div>
                      {m.nick && <div className="truncate text-[11px] text-faint">{m.username}</div>}
                    </div>
                    {m.bot && <span className="chip text-faint">bot</span>}
                    {timed && (
                      <span className="chip text-warn" title={new Date(m.timeoutUntil!).toLocaleString('fr-FR')}>
                        timeout jusqu’à{' '}
                        {new Date(m.timeoutUntil!).toLocaleString('fr-FR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    )}
                    <button
                      className={cx('btn-ghost !px-2 !py-1', editId === m.id && '!text-accent')}
                      title="Modifier (pseudo, rôles)"
                      onClick={() => setEditId((x) => (x === m.id ? null : m.id))}
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      className={cx('btn-ghost !px-2 !py-1', timed && '!text-warn')}
                      title={timed ? 'Retirer le timeout' : 'Timeout'}
                      onClick={() => void doTimeout(m, timed ? 0 : to)}
                    >
                      <Clock className="size-3.5" />
                    </button>
                    <button
                      className="btn-ghost !px-2 !py-1 hover:!text-warn"
                      title="Expulser"
                      onClick={() => void doKick(m)}
                    >
                      <UserX className="size-3.5" />
                    </button>
                    <button
                      className="btn-ghost !px-2 !py-1 hover:!text-danger"
                      title="Bannir"
                      onClick={() => void doBan(m)}
                    >
                      <Ban className="size-3.5" />
                    </button>
                  </div>
                  {editId === m.id && (
                    <MemberEditor
                      m={m}
                      roles={s.structure?.roles ?? []}
                      onClose={() => setEditId(null)}
                      onChanged={() => void load()}
                    />
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}

function BansPanel({ s }: { s: SkState }): ReactNode {
  const [bans, setBans] = useState<SkBan[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const load = async (): Promise<void> => {
    setLoading(true)
    const r = await window.serverstudio.listBans()
    setBans(r.bans)
    setError(r.ok ? null : (r.error ?? 'Échec'))
    setLoading(false)
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.guildId])

  const q = query.trim().toLowerCase()
  const shown = q
    ? bans.filter((b) => b.username.toLowerCase().includes(q) || b.id.includes(q) || (b.reason ?? '').toLowerCase().includes(q))
    : bans
  const unban = async (b: SkBan): Promise<void> => {
    if (!confirm(`Lever le ban de ${b.username} ?`)) return
    const r = await window.serverstudio.unbanMember(b.id)
    setMsg(r.ok ? `Ban levé pour ${b.username}` : (r.error ?? 'Échec'))
    if (r.ok) setBans((all) => all.filter((x) => x.id !== b.id))
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Bannis ({bans.length})</span>
        <button className="btn-ghost !px-2 !py-1" title="Rafraîchir" onClick={() => void load()}>
          {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
        </button>
      </div>
      {bans.length > 0 && (
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <input
            className="input !pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher par pseudo, ID ou raison"
          />
        </div>
      )}
      {msg && <p className="mb-2 text-[12px] text-muted">{msg}</p>}
      {error ? (
        <p className="py-6 text-center text-[12px] text-danger">
          {error} (il faut la permission « Bannir des membres »)
        </p>
      ) : shown.length === 0 ? (
        <p className="py-6 text-center text-[12px] text-faint">
          {bans.length === 0 ? 'Aucun membre banni.' : 'Aucun résultat.'}
        </p>
      ) : (
        <div className="max-h-[520px] space-y-1 overflow-y-auto">
          {shown.map((b) => (
            <div key={b.id} className="flex items-center gap-2 rounded-lg border border-line/10 p-2">
              {b.avatar ? (
                <img src={b.avatar} alt="" className="size-7 rounded-full" />
              ) : (
                <span className="grid size-7 place-items-center rounded-full bg-raised text-[11px] text-faint">
                  {b.username.slice(0, 1).toUpperCase()}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] text-ink">
                  {b.username} <span className="text-[11px] text-faint">{b.id}</span>
                </div>
                <div className="truncate text-[11px] text-faint">{b.reason || 'aucune raison'}</div>
              </div>
              <button className="btn-quiet !px-2 !py-1 text-[12px]" title="Lever le ban" onClick={() => void unban(b)}>
                <Undo2 className="size-3.5" /> Débannir
              </button>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

/** Discord audit log action types, French labels (the most common ones). */
const AUDIT_ACTIONS: Record<number, string> = {
  1: 'Serveur modifié',
  10: 'Salon créé',
  11: 'Salon modifié',
  12: 'Salon supprimé',
  13: 'Permission de salon ajoutée',
  14: 'Permission de salon modifiée',
  15: 'Permission de salon retirée',
  20: 'Membre expulsé',
  21: 'Membres inactifs retirés',
  22: 'Membre banni',
  23: 'Ban levé',
  24: 'Membre modifié',
  25: 'Rôles d’un membre modifiés',
  26: 'Membre déplacé (vocal)',
  27: 'Membre déconnecté (vocal)',
  28: 'Bot ajouté',
  30: 'Rôle créé',
  31: 'Rôle modifié',
  32: 'Rôle supprimé',
  40: 'Invitation créée',
  41: 'Invitation modifiée',
  42: 'Invitation supprimée',
  50: 'Webhook créé',
  51: 'Webhook modifié',
  52: 'Webhook supprimé',
  60: 'Emoji ajouté',
  61: 'Emoji modifié',
  62: 'Emoji supprimé',
  72: 'Message supprimé',
  73: 'Messages supprimés en masse',
  74: 'Message épinglé',
  75: 'Message désépinglé',
  80: 'Intégration ajoutée',
  81: 'Intégration modifiée',
  82: 'Intégration retirée',
  90: 'Sticker ajouté',
  91: 'Sticker modifié',
  92: 'Sticker supprimé',
  100: 'Événement créé',
  101: 'Événement modifié',
  102: 'Événement supprimé',
  110: 'Fil créé',
  111: 'Fil modifié',
  112: 'Fil supprimé',
  140: 'Règle AutoMod créée',
  141: 'Règle AutoMod modifiée',
  142: 'Règle AutoMod supprimée',
  143: 'Message bloqué par AutoMod'
}
const AUDIT_FILTERS: { v: number; label: string }[] = [
  { v: 0, label: 'Toutes les actions' },
  ...[22, 23, 20, 24, 25, 72, 73, 30, 31, 32, 10, 11, 12, 14, 50, 52, 40, 28, 1, 143].map((v) => ({
    v,
    label: AUDIT_ACTIONS[v]
  }))
]

function AuditLogPanel({ s }: { s: SkState }): ReactNode {
  const [entries, setEntries] = useState<SkAuditEntry[]>([])
  const [action, setAction] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  const load = async (reset: boolean): Promise<void> => {
    setLoading(true)
    const before = reset ? undefined : entries[entries.length - 1]?.id
    const r = await window.serverstudio.listAuditLog(action, before)
    setLoading(false)
    setError(r.ok ? null : (r.error ?? 'Échec'))
    setEntries((prev) => (reset ? r.entries : [...prev, ...r.entries]))
    setMore(r.ok && r.entries.length === 50)
  }
  useEffect(() => {
    setOpen(null)
    void load(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.guildId, action])

  const roleOrChannel = (id: string | null): string | null => {
    if (!id) return null
    const st = s.structure
    const r = st?.roles.find((x) => x.id === id)
    if (r) return `@${r.name}`
    const c = st?.channels.find((x) => x.id === id)
    if (c) return `#${c.name}`
    return null
  }

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Journal d’audit Discord</span>
        <div className="flex items-center gap-1">
          <select className="input !w-auto !py-1 text-[12px]" value={action} onChange={(e) => setAction(Number(e.target.value))}>
            {AUDIT_FILTERS.map((f) => (
              <option key={f.v} value={f.v}>
                {f.label}
              </option>
            ))}
          </select>
          <button className="btn-ghost !px-2 !py-1" title="Rafraîchir" onClick={() => void load(true)}>
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </button>
        </div>
      </div>
      {error ? (
        <p className="py-6 text-center text-[12px] text-danger">
          {error} (il faut la permission « Voir les logs du serveur »)
        </p>
      ) : entries.length === 0 ? (
        <p className="py-6 text-center text-[12px] text-faint">{loading ? 'Chargement…' : 'Aucune entrée.'}</p>
      ) : (
        <div className="max-h-[560px] space-y-1 overflow-y-auto pr-1">
          {entries.map((e) => {
            const target = e.targetName ?? roleOrChannel(e.targetId) ?? e.targetId
            const expanded = open === e.id
            return (
              <div key={e.id} className="rounded-lg border border-line/10">
                <button
                  className="flex w-full items-start gap-2 p-2 text-left"
                  onClick={() => setOpen(expanded ? null : e.id)}
                >
                  <ScrollText className="mt-0.5 size-3.5 shrink-0 text-faint" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] text-ink">
                      <span className="font-medium">{e.actorName ?? e.actorId ?? 'Système'}</span>
                      <span className="text-muted"> · {AUDIT_ACTIONS[e.actionType] ?? `Action ${e.actionType}`}</span>
                      {target && <span className="text-muted"> · {target}</span>}
                    </div>
                    {e.reason && <div className="truncate text-[11.5px] text-faint">Raison : {e.reason}</div>}
                  </div>
                  <span className="shrink-0 text-[11px] text-faint">
                    {e.createdAt ? new Date(e.createdAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''}
                  </span>
                </button>
                {expanded && (
                  <div className="space-y-1 border-t border-line/10 p-2 text-[11.5px]">
                    {e.changes.length === 0 ? (
                      <div className="text-faint">Pas de détail de modification.</div>
                    ) : (
                      e.changes.map((c, i) => (
                        <div key={i} className="break-words text-muted">
                          <span className="text-ink">{c.key}</span> : {c.old ?? '∅'} → {c.new ?? '∅'}
                        </div>
                      ))
                    )}
                    <div className="text-faint">
                      ID entrée {e.id}
                      {e.targetId ? ` · cible ${e.targetId}` : ''}
                      {e.actorId ? ` · auteur ${e.actorId}` : ''}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {more && (
            <button className="btn-quiet mt-2 w-full" disabled={loading} onClick={() => void load(false)}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : null} Charger plus
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

// Inline editor to rename a member (server nickname) and manage their roles.
function MemberEditor({
  m,
  roles,
  onClose,
  onChanged
}: {
  m: SkMember
  roles: SkRole[]
  onClose: () => void
  onChanged: () => void
}): ReactNode {
  const [nick, setNick] = useState(m.nick ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const has = new Set(m.roles)
  const assignable = roles.filter((r) => r.name !== '@everyone' && !r.managed)

  const saveNick = async (): Promise<void> => {
    setBusy(true)
    setErr(null)
    setOk(null)
    const r = await window.serverstudio.setMemberNick(m.id, nick.trim())
    setBusy(false)
    if (r.ok) setOk('Pseudo mis à jour.')
    else setErr(r.error ?? 'Échec (permissions du compte ?)')
    onChanged()
  }
  const toggleRole = async (roleId: string, on: boolean): Promise<void> => {
    setErr(null)
    setOk(null)
    const r = on
      ? await window.serverstudio.addMemberRole(m.id, roleId)
      : await window.serverstudio.removeMemberRole(m.id, roleId)
    if (!r.ok) setErr(r.error ?? 'Échec (permissions / hiérarchie des rôles ?)')
    onChanged()
  }

  return (
    <div className="mb-1 mt-1 space-y-3 rounded-lg border border-line/10 bg-base/40 p-3">
      <Field label="Pseudo serveur (vide = réinitialiser)">
        <div className="flex gap-2">
          <input
            className="input"
            value={nick}
            placeholder={m.username}
            onChange={(e) => setNick(e.target.value)}
          />
          <button className="btn-primary shrink-0" disabled={busy} onClick={saveNick}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Renommer
          </button>
        </div>
      </Field>
      <div>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
          Rôles (clic pour ajouter / retirer)
        </div>
        {assignable.length === 0 ? (
          <p className="text-[12px] text-faint">Aucun rôle assignable.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {assignable.map((r) => {
              const on = has.has(r.id)
              return (
                <button
                  key={r.id}
                  onClick={() => void toggleRole(r.id, !on)}
                  className={cx(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition',
                    on ? 'border-accent/50 bg-accent/15 text-ink' : 'border-line/10 text-muted hover:text-ink'
                  )}
                >
                  <span className="size-2 rounded-full" style={{ background: r.color ? hex(r.color) : '#99aab5' }} />
                  {r.name}
                </button>
              )
            })}
          </div>
        )}
      </div>
      {err && <p className="text-[12px] text-danger">{err}</p>}
      {ok && <p className="text-[12px] text-emerald-400">{ok}</p>}
      <button className="btn-quiet" onClick={onClose}>
        Fermer
      </button>
    </div>
  )
}

// -------------------------------------------------------------------- events
const EV_STATUS: Record<number, string> = { 1: 'planifié', 2: 'en cours', 3: 'terminé', 4: 'annulé' }
function EventsTab({ s }: { s: SkState }): ReactNode {
  const [events, setEvents] = useState<SkEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [kind, setKind] = useState<'external' | 'voice'>('external')
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [location, setLocation] = useState('')
  const [channelId, setChannelId] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const voiceChannels = (s.structure?.channels ?? []).filter((c) => c.type === SK_CH.voice)

  const load = async (): Promise<void> => {
    setLoading(true)
    setEvents(await window.serverstudio.listEvents())
    setLoading(false)
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.guildId])

  const create = async (): Promise<void> => {
    setErr(null)
    if (!name.trim() || !start) {
      setErr('Nom et date de début requis')
      return
    }
    setBusy(true)
    const r = await window.serverstudio.createEvent({
      name: name.trim(),
      description: desc.trim() || undefined,
      startTime: new Date(start).toISOString(),
      endTime: end ? new Date(end).toISOString() : undefined,
      entityType: kind === 'voice' ? SK_CH.voice : 3,
      channelId: kind === 'voice' ? channelId : undefined,
      location: kind === 'external' ? location.trim() : undefined
    })
    setBusy(false)
    if (r.ok) {
      setName('')
      setDesc('')
      setLocation('')
      void load()
    } else {
      setErr(r.error ?? 'Échec')
    }
  }
  const remove = async (ev: SkEvent): Promise<void> => {
    if (!confirm(`Supprimer l'événement « ${ev.name} » ?`)) return
    const r = await window.serverstudio.deleteEvent(ev.id)
    if (r.ok) void load()
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <Card className="space-y-3">
        <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
          Nouvel événement
        </div>
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'external', label: 'Externe / en ligne' },
            { value: 'voice', label: 'Salon vocal' }
          ]}
        />
        <Field label="Nom">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Soirée jeux ♡" />
        </Field>
        <Field label="Description">
          <textarea
            className="input min-h-[60px] resize-y"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="optionnel"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Début">
            <input type="datetime-local" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          {kind === 'external' && (
            <Field label="Fin">
              <input type="datetime-local" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          )}
        </div>
        {kind === 'external' ? (
          <Field label="Lieu">
            <input
              className="input"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Discord, Twitch, adresse…"
            />
          </Field>
        ) : (
          <Field label="Salon vocal">
            <select className="input" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
              <option value="">- choisir -</option>
              {voiceChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {err && <p className="text-[12px] text-danger">{err}</p>}
        <button className="btn-primary w-full" disabled={busy} onClick={() => void create()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Créer l'événement
        </button>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
            Événements ({events.length})
          </span>
          <button className="btn-quiet ml-auto" onClick={() => void load()}>
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </button>
        </div>
        {events.length === 0 ? (
          <EmptyState icon={<CalendarClock className="size-6" />} text="Aucun événement planifié." />
        ) : (
          <div className="space-y-2">
            {events.map((ev) => (
              <div key={ev.id} className="rounded-lg border border-line/10 p-3">
                <div className="flex items-start gap-2">
                  <CalendarClock className="mt-0.5 size-4 shrink-0 text-faint" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-ink">{ev.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-faint">
                      <span>{new Date(ev.startTime).toLocaleString('fr-FR')}</span>
                      <span className="chip">{EV_STATUS[ev.status] ?? ev.status}</span>
                      {ev.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3" />
                          {ev.location}
                        </span>
                      )}
                      {ev.userCount > 0 && <span>· {ev.userCount} intéressé·e·s</span>}
                    </div>
                    {ev.description && (
                      <p className="mt-1 line-clamp-2 text-[12px] text-muted">{ev.description}</p>
                    )}
                  </div>
                  <button className="btn-ghost !px-2 !py-1 hover:!text-danger" onClick={() => void remove(ev)}>
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------ webhooks
function WebhooksTab({ s }: { s: SkState }): ReactNode {
  const channels = (s.structure?.channels ?? []).filter(
    (c) => c.type === SK_CH.text || c.type === SK_CH.news
  )
  const [hooks, setHooks] = useState<SkWebhook[]>([])
  const [loading, setLoading] = useState(false)
  const [channelId, setChannelId] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [sel, setSel] = useState<SkWebhook | null>(null)
  const [content, setContent] = useState('')
  const [username, setUsername] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const load = async (): Promise<void> => {
    setLoading(true)
    setHooks(await window.serverstudio.listWebhooks())
    setLoading(false)
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.guildId])

  const create = async (): Promise<void> => {
    if (!channelId || !name.trim()) return
    setBusy(true)
    const r = await window.serverstudio.createWebhook(channelId, name.trim())
    setBusy(false)
    if (r.ok) {
      setName('')
      void load()
    } else setMsg(r.error ?? 'Échec')
  }
  const del = async (h: SkWebhook): Promise<void> => {
    if (!confirm(`Supprimer le webhook "${h.name}" ?`)) return
    await window.serverstudio.deleteWebhook(h.id)
    if (sel?.id === h.id) setSel(null)
    void load()
  }
  const send = async (): Promise<void> => {
    if (!sel?.url || !content.trim()) return
    setBusy(true)
    const r = await window.serverstudio.sendWebhook(sel.url, content.trim(), username.trim() || undefined)
    setBusy(false)
    setMsg(r.ok ? 'Message envoyé ✓' : r.error ?? 'Échec')
    if (r.ok) setContent('')
  }
  const chName = (id: string): string => s.structure?.channels.find((c) => c.id === id)?.name ?? id

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-5">
        <Card>
          <div className="mb-4 flex items-center gap-2 text-[13px] font-semibold text-ink">
            <Webhook className="size-4 text-accent" /> Créer un webhook
          </div>
          <div className="space-y-4">
            <Field label="Salon">
              <select className="input" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                <option value="">- choisir -</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Nom">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Annonces" />
            </Field>
            <button className="btn-primary w-full" disabled={busy || !channelId || !name.trim()} onClick={create}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Créer
            </button>
          </div>
        </Card>

        {sel?.url && (
          <Card>
            <div className="mb-3 text-[13px] font-semibold text-ink">Envoyer via « {sel.name} »</div>
            <div className="space-y-3">
              <input
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nom affiché (optionnel)"
              />
              <textarea
                className="input min-h-[90px] resize-y"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Ton message…"
              />
              <button className="btn-primary w-full" disabled={busy || !content.trim()} onClick={send}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Envoyer
              </button>
            </div>
          </Card>
        )}
        {msg && <p className="text-[12px] text-muted">{msg}</p>}
      </div>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Webhooks</span>
          <button className="btn-ghost !px-2 !py-1" onClick={() => void load()}>
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </button>
        </div>
        <div className="space-y-1.5">
          {hooks.length === 0 && <p className="py-6 text-center text-[12px] text-faint">Aucun webhook.</p>}
          {hooks.map((h) => (
            <div
              key={h.id}
              className={cx(
                'group flex items-center gap-2 rounded-lg border p-2 text-[13px] transition',
                sel?.id === h.id ? 'border-accent/40 bg-accent/10' : 'border-line/10'
              )}
            >
              <button className="min-w-0 flex-1 text-left" onClick={() => setSel(h)}>
                <div className="truncate font-medium text-ink">{h.name}</div>
                <div className="truncate text-[11px] text-faint">#{chName(h.channelId)}</div>
              </button>
              {h.url && (
                <button
                  className="btn-ghost !px-1.5 !py-1"
                  title="Copier l'URL"
                  onClick={() => void navigator.clipboard.writeText(h.url ?? '')}
                >
                  <Copy className="size-3.5" />
                </button>
              )}
              <button className="btn-ghost !px-1.5 !py-1 hover:!text-danger" onClick={() => void del(h)}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

// -------------------------------------------------------------------- emojis
const emojiNameOf = (file: string): string =>
  file.replace(/\.[^.]+$/, '').replace(/[^\w]/g, '_').slice(0, 32)

interface EmojiQueueItem {
  key: string
  name: string
  dataUri: string
  status: 'idle' | 'ok' | 'error'
  error?: string
}

function EmojisTab({ s }: { s: SkState }): ReactNode {
  const [emojis, setEmojis] = useState<SkEmoji[]>([])
  const [slots, setSlots] = useState<SkEmojiSlots | null>(null)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [queue, setQueue] = useState<EmojiQueueItem[]>([])
  const [progress, setProgress] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [copied, setCopied] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  // copy from another server
  const [srcGuild, setSrcGuild] = useState('')
  const [srcEmojis, setSrcEmojis] = useState<SkEmoji[]>([])
  const [srcSel, setSrcSel] = useState<Set<string>>(new Set())
  const [srcLoading, setSrcLoading] = useState(false)

  const busy = progress !== null
  const load = async (): Promise<void> => {
    setLoading(true)
    const [list, sl] = await Promise.all([window.serverstudio.listEmojis(), window.serverstudio.emojiSlots()])
    setEmojis(list)
    setSlots(sl)
    setLoading(false)
  }
  useEffect(() => {
    void load()
    setSrcGuild('')
    setSrcEmojis([])
    setSrcSel(new Set())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.guildId])

  const staticCount = emojis.filter((e) => !e.animated).length
  const animCount = emojis.length - staticCount
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? emojis.filter((e) => e.name.toLowerCase().includes(q) || e.id.includes(q)) : emojis
  }, [emojis, query])

  const pick = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    const tooBig = files.filter((f) => f.size > 256 * 1024).map((f) => f.name)
    setMsg(tooBig.length ? `Ignorés (plus de 256 Ko) : ${tooBig.join(', ')}` : null)
    for (const f of files) {
      if (f.size > 256 * 1024) continue
      const reader = new FileReader()
      reader.onload = () =>
        setQueue((q) => [
          ...q,
          { key: `${f.name}-${f.size}-${Math.random()}`, name: emojiNameOf(f.name), dataUri: String(reader.result), status: 'idle' }
        ])
      reader.readAsDataURL(f)
    }
  }
  const importQueue = async (): Promise<void> => {
    const todo = queue.filter((q) => q.status !== 'ok' && q.name.trim().length >= 2)
    if (todo.length === 0) return
    let done = 0
    for (const item of todo) {
      setProgress(`${done + 1}/${todo.length}`)
      const r = await window.serverstudio.createEmoji(item.name.trim(), item.dataUri)
      setQueue((q) =>
        q.map((x) => (x.key === item.key ? { ...x, status: r.ok ? 'ok' : 'error', error: r.error } : x))
      )
      done++
      if (done < todo.length) await new Promise((res) => setTimeout(res, 1200))
    }
    setProgress(null)
    setQueue((q) => q.filter((x) => x.status !== 'ok'))
    void load()
  }

  const startRename = (em: SkEmoji): void => {
    setEditId(em.id)
    setEditName(em.name)
  }
  const saveRename = async (): Promise<void> => {
    const id = editId
    if (!id) return
    setEditId(null)
    const current = emojis.find((e) => e.id === id)
    if (!current || editName.trim() === current.name) return
    const r = await window.serverstudio.renameEmoji(id, editName.trim())
    if (!r.ok) setMsg(r.error ?? 'Échec du renommage')
    void load()
  }
  const copyCode = (em: SkEmoji): void => {
    void navigator.clipboard.writeText(`<${em.animated ? 'a' : ''}:${em.name}:${em.id}>`)
    setCopied(em.id)
    setTimeout(() => setCopied((c) => (c === em.id ? null : c)), 1200)
  }
  const del = async (em: SkEmoji): Promise<void> => {
    if (!confirm(`Supprimer :${em.name}: ?`)) return
    await window.serverstudio.deleteEmoji(em.id)
    void load()
  }
  const exportAll = async (): Promise<void> => {
    setExporting(true)
    const r = await window.serverstudio.exportEmojis()
    setExporting(false)
    setMsg(r.ok ? `${r.count} emoji(s) enregistrés dans ${r.dir}` : (r.error ?? 'Échec de l’export'))
  }

  const loadSource = async (gid: string): Promise<void> => {
    setSrcGuild(gid)
    setSrcSel(new Set())
    setSrcEmojis([])
    if (!gid) return
    setSrcLoading(true)
    setSrcEmojis(await window.serverstudio.listGuildEmojis(gid))
    setSrcLoading(false)
  }
  const toggleSrc = (id: string): void =>
    setSrcSel((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const copySelected = async (): Promise<void> => {
    const todo = srcEmojis.filter((e) => srcSel.has(e.id))
    const errors: string[] = []
    for (let i = 0; i < todo.length; i++) {
      const em = todo[i]
      setProgress(`${i + 1}/${todo.length}`)
      const r = await window.serverstudio.copyEmoji(em.id, em.animated, em.name)
      if (!r.ok) errors.push(`${em.name} : ${r.error ?? 'échec'}`)
      if (i < todo.length - 1) await new Promise((res) => setTimeout(res, 1200))
    }
    setProgress(null)
    setSrcSel(new Set())
    setMsg(errors.length ? `Copie terminée avec ${errors.length} échec(s). ${errors.join(' · ')}` : `${todo.length} emoji(s) copiés.`)
    void load()
  }
  const otherGuilds = s.guilds.filter((g) => g.id !== s.guildId)

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
      <div className="space-y-5">
        <Card>
          <div className="mb-4 flex items-center gap-2 text-[13px] font-semibold text-ink">
            <Smile className="size-4 text-accent" /> Ajouter des emojis
          </div>
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line/20 bg-raised/40 p-4 text-[12.5px] text-muted hover:text-ink">
              <Upload className="size-4" />
              Choisir une ou plusieurs images (PNG/JPG/GIF, 256 Ko max)
              <input type="file" multiple accept="image/png,image/jpeg,image/gif" className="hidden" onChange={pick} />
            </label>
            {queue.length > 0 && (
              <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {queue.map((q) => (
                  <div key={q.key} className="flex items-center gap-2">
                    <img src={q.dataUri} alt="" className="size-8 shrink-0 rounded bg-black/20 object-contain" />
                    <input
                      className={cx('input !py-1 text-[12px]', q.status === 'error' && '!border-danger/60')}
                      value={q.name}
                      title={q.error}
                      disabled={busy}
                      onChange={(e) =>
                        setQueue((all) =>
                          all.map((x) => (x.key === q.key ? { ...x, name: e.target.value, status: 'idle' } : x))
                        )
                      }
                    />
                    <button
                      className="btn-ghost !px-1.5 !py-1"
                      disabled={busy}
                      onClick={() => setQueue((all) => all.filter((x) => x.key !== q.key))}
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {queue.some((q) => q.status === 'error') && (
              <p className="text-[11.5px] text-danger">
                Certains imports ont échoué (survole le nom pour voir l’erreur). Corrige puis relance.
              </p>
            )}
            <button
              className="btn-primary w-full"
              disabled={busy || queue.every((q) => q.name.trim().length < 2)}
              onClick={() => void importQueue()}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {busy ? `Import ${progress}` : `Ajouter ${queue.length || ''}`}
            </button>
          </div>
        </Card>

        <Card>
          <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-ink">
            <Copy className="size-4 text-accent" /> Copier depuis un autre serveur
          </div>
          {otherGuilds.length === 0 ? (
            <p className="text-[12px] text-faint">Le compte connecté n’est sur aucun autre serveur.</p>
          ) : (
            <div className="space-y-3">
              <select className="input" value={srcGuild} onChange={(e) => void loadSource(e.target.value)} disabled={busy}>
                <option value="">Choisir un serveur source</option>
                {otherGuilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              {srcLoading ? (
                <div className="flex justify-center py-4">
                  <Loader2 className="size-4 animate-spin text-faint" />
                </div>
              ) : srcGuild && srcEmojis.length === 0 ? (
                <p className="text-[12px] text-faint">Aucun emoji sur ce serveur.</p>
              ) : srcEmojis.length > 0 ? (
                <>
                  <div className="flex items-center justify-between text-[11.5px] text-faint">
                    <span>{srcSel.size} sélectionné(s)</span>
                    <button
                      className="hover:text-ink"
                      onClick={() =>
                        setSrcSel(srcSel.size === srcEmojis.length ? new Set() : new Set(srcEmojis.map((e) => e.id)))
                      }
                    >
                      {srcSel.size === srcEmojis.length ? 'Tout désélectionner' : 'Tout sélectionner'}
                    </button>
                  </div>
                  <div className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-1.5 overflow-y-auto pr-1">
                    {srcEmojis.map((em) => (
                      <button
                        key={em.id}
                        title={em.name}
                        onClick={() => toggleSrc(em.id)}
                        className={cx(
                          'flex items-center justify-center rounded-md border p-1.5 transition',
                          srcSel.has(em.id) ? 'border-accent bg-accent/15' : 'border-line/10 hover:border-line/30'
                        )}
                      >
                        <img src={em.url} alt={em.name} className="size-6 object-contain" />
                      </button>
                    ))}
                  </div>
                  <button className="btn-primary w-full" disabled={busy || srcSel.size === 0} onClick={() => void copySelected()}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <Copy className="size-4" />}
                    {busy ? `Copie ${progress}` : `Copier ${srcSel.size || ''} ici`}
                  </button>
                </>
              ) : null}
            </div>
          )}
        </Card>
        {msg && <p className="break-words text-[12px] text-muted">{msg}</p>}
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
            <span>Emojis ({emojis.length})</span>
            {slots && (
              <span className="font-normal normal-case tracking-normal">
                <span className={cx(staticCount >= slots.limit && 'text-danger')}>
                  statiques {staticCount}/{slots.limit}
                </span>
                {' · '}
                <span className={cx(animCount >= slots.limit && 'text-danger')}>
                  animés {animCount}/{slots.limit}
                </span>
                {' · '}niveau {slots.tier} ({slots.boosts} boost{slots.boosts > 1 ? 's' : ''})
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              className="btn-ghost !px-2 !py-1"
              title="Télécharger tous les emojis"
              disabled={exporting || emojis.length === 0}
              onClick={() => void exportAll()}
            >
              {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            </button>
            <button className="btn-ghost !px-2 !py-1" title="Rafraîchir" onClick={() => void load()}>
              {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            </button>
          </div>
        </div>
        {emojis.length > 0 && (
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
            <input
              className="input !pl-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher par nom ou ID"
            />
          </div>
        )}
        {emojis.length === 0 ? (
          <p className="py-6 text-center text-[12px] text-faint">Aucun emoji personnalisé.</p>
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-[12px] text-faint">Aucun résultat.</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
            {shown.map((em) => (
              <div
                key={em.id}
                className="group relative flex flex-col items-center gap-1 rounded-lg border border-line/10 p-2 pt-3"
              >
                <img src={em.url} alt={em.name} className="size-8 object-contain" />
                {editId === em.id ? (
                  <input
                    autoFocus
                    className="input !px-1 !py-0.5 text-center text-[10.5px]"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onBlur={() => void saveRename()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void saveRename()
                      if (e.key === 'Escape') setEditId(null)
                    }}
                  />
                ) : (
                  <span className="w-full truncate text-center text-[10px] text-faint" title={em.name}>
                    {em.name}
                  </span>
                )}
                <div className="absolute inset-x-0.5 top-0.5 flex justify-between opacity-0 transition group-hover:opacity-100">
                  <div className="flex">
                    <button className="btn-ghost !px-1 !py-0.5" title="Renommer" onClick={() => startRename(em)}>
                      <Pencil className="size-3" />
                    </button>
                    <button className="btn-ghost !px-1 !py-0.5" title="Copier le code" onClick={() => copyCode(em)}>
                      {copied === em.id ? <Check className="size-3 text-accent" /> : <Copy className="size-3" />}
                    </button>
                  </div>
                  <button
                    className="btn-ghost !px-1 !py-0.5 hover:!text-danger"
                    title="Supprimer"
                    onClick={() => void del(em)}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------- welcome
function WelcomeTab({ s }: { s: SkState }): ReactNode {
  const [w, setW] = useState<SkWelcome | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const textChannels = (s.structure?.channels ?? []).filter(
    (c) => c.type === SK_CH.text || c.type === SK_CH.news
  )
  const chanName = (id: string): string => textChannels.find((c) => c.id === id)?.name ?? id

  const load = async (): Promise<void> => {
    setLoading(true)
    const data = await window.serverstudio.getWelcome()
    setW(data ?? { enabled: false, description: '', channels: [] })
    setLoading(false)
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.guildId])

  if (loading || !w) return <EmptyState icon={<Loader2 className="size-6 animate-spin" />} text="Chargement…" />

  const patch = (p: Partial<SkWelcome>): void => setW({ ...w, ...p })
  const setChan = (i: number, p: Partial<SkWelcomeChannel>): void =>
    patch({ channels: w.channels.map((c, j) => (j === i ? { ...c, ...p } : c)) })
  const addChan = (): void => {
    if (w.channels.length >= 5) return
    const first = textChannels[0]?.id ?? ''
    patch({ channels: [...w.channels, { channelId: first, description: '', emojiName: '', emojiId: null }] })
  }
  const save = async (): Promise<void> => {
    setBusy(true)
    const r = await window.serverstudio.setWelcome(w)
    setBusy(false)
    setMsg(r.ok ? 'Écran d’accueil enregistré ♡' : r.error ?? 'Échec')
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-faint" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
            Écran d&apos;accueil
          </span>
          <div className="ml-auto">
            <Toggle on={w.enabled} onChange={(v) => patch({ enabled: v })} label="Activé" />
          </div>
        </div>
        <Field label="Message d'accueil (140 car. max)">
          <textarea
            className="input min-h-[60px] resize-y"
            maxLength={140}
            value={w.description ?? ''}
            onChange={(e) => patch({ description: e.target.value })}
            placeholder="Bienvenue sur le serveur ♡"
          />
        </Field>
      </Card>

      <Card className="space-y-2">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
            Salons mis en avant ({w.channels.length}/5)
          </span>
          <button className="btn-quiet ml-auto" disabled={w.channels.length >= 5} onClick={addChan}>
            <Plus className="size-3.5" /> Ajouter
          </button>
        </div>
        {w.channels.length === 0 && (
          <p className="py-3 text-center text-[12px] text-faint">Aucun salon mis en avant.</p>
        )}
        {w.channels.map((c, i) => (
          <div key={i} className="grid gap-2 rounded-lg border border-line/10 p-2 sm:grid-cols-[150px_60px_1fr_auto]">
            <select className="input" value={c.channelId} onChange={(e) => setChan(i, { channelId: e.target.value })}>
              {textChannels.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.name}
                </option>
              ))}
              {!textChannels.some((t) => t.id === c.channelId) && (
                <option value={c.channelId}>#{chanName(c.channelId)}</option>
              )}
            </select>
            <input
              className="input text-center"
              value={c.emojiName ?? ''}
              onChange={(e) => setChan(i, { emojiName: e.target.value })}
              placeholder="😀"
            />
            <input
              className="input"
              value={c.description}
              onChange={(e) => setChan(i, { description: e.target.value })}
              placeholder="Description du salon"
            />
            <button
              className="btn-ghost !px-2 hover:!text-danger"
              onClick={() => patch({ channels: w.channels.filter((_, j) => j !== i) })}
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
      </Card>

      {msg && <p className="text-[12px] text-muted">{msg}</p>}
      <button className="btn-primary" disabled={busy} onClick={() => void save()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Enregistrer
      </button>
    </div>
  )
}

// --------------------------------------------------------------- onboarding
function OnboardingTab({ s }: { s: SkState }): ReactNode {
  const [o, setO] = useState<SkOnboarding | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const textChannels = (s.structure?.channels ?? []).filter(
    (c) => c.type === SK_CH.text || c.type === SK_CH.news
  )

  const load = async (): Promise<void> => {
    setLoading(true)
    setO(await window.serverstudio.getOnboarding())
    setLoading(false)
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.guildId])

  if (loading) return <EmptyState icon={<Loader2 className="size-6 animate-spin" />} text="Chargement…" />
  if (!o)
    return (
      <EmptyState
        icon={<Compass className="size-6" />}
        text="Onboarding indisponible (nécessite un niveau de serveur suffisant / permission Gérer le serveur)."
      />
    )

  const toggleDefault = (id: string): void =>
    setO({
      ...o,
      defaultChannelIds: o.defaultChannelIds.includes(id)
        ? o.defaultChannelIds.filter((x) => x !== id)
        : [...o.defaultChannelIds, id]
    })
  const save = async (): Promise<void> => {
    setBusy(true)
    const r = await window.serverstudio.setOnboarding({
      enabled: o.enabled,
      mode: o.mode,
      defaultChannelIds: o.defaultChannelIds
    })
    setBusy(false)
    setMsg(r.ok ? 'Onboarding enregistré ♡' : r.error ?? 'Échec')
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <Compass className="size-4 text-faint" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Onboarding</span>
          <div className="ml-auto">
            <Toggle on={o.enabled} onChange={(v) => setO({ ...o, enabled: v })} label="Activé" />
          </div>
        </div>
        <Field label="Mode">
          <Segmented
            value={String(o.mode)}
            onChange={(v) => setO({ ...o, mode: Number(v) })}
            options={[
              { value: '0', label: 'Par défaut' },
              { value: '1', label: 'Avancé' }
            ]}
          />
        </Field>
      </Card>

      <Card>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
          Salons par défaut (visibles avant les choix)
        </div>
        <div className="grid max-h-[220px] grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-3">
          {textChannels.map((c) => (
            <label
              key={c.id}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-[12px] hover:bg-raised"
            >
              <input
                type="checkbox"
                checked={o.defaultChannelIds.includes(c.id)}
                onChange={() => toggleDefault(c.id)}
              />
              <span className="truncate">#{c.name}</span>
            </label>
          ))}
        </div>
      </Card>

      {o.prompts.length > 0 && (
        <Card>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
            Questions existantes ({o.prompts.length}), lecture seule
          </div>
          <div className="space-y-2">
            {o.prompts.map((p) => (
              <div key={p.id} className="rounded-lg border border-line/10 p-2">
                <div className="text-[13px] text-ink">{p.title}</div>
                <div className="mt-0.5 text-[11px] text-faint">
                  {p.options.length} option(s) · {p.type === 1 ? 'menu déroulant' : 'choix multiple'}
                  {p.required ? ' · requis' : ''}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-faint">
            L&apos;édition fine des questions se fait dans Discord ; ici tu gères l&apos;activation, le mode et les
            salons par défaut.
          </p>
        </Card>
      )}

      {msg && <p className="text-[12px] text-muted">{msg}</p>}
      <button className="btn-primary" disabled={busy} onClick={() => void save()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Enregistrer
      </button>
    </div>
  )
}

// --------------------------------------------------------------------- audit
const DANGER_KEYS = [
  'ADMINISTRATOR',
  'MANAGE_GUILD',
  'MANAGE_ROLES',
  'MANAGE_CHANNELS',
  'BAN_MEMBERS',
  'KICK_MEMBERS',
  'MENTION_EVERYONE'
]
/** Sensitive permissions the shared perm list does not carry. */
const AUDIT_EXTRA_PERMS = [
  { key: 'MANAGE_WEBHOOKS', bit: 1n << 29n, label: 'Gérer les webhooks' },
  { key: 'MODERATE_MEMBERS', bit: 1n << 40n, label: 'Exclure temporairement' }
]
/** Permissions that are risky when granted by a channel overwrite. */
const AUDIT_CHANNEL_KEYS = ['MANAGE_CHANNELS', 'MANAGE_ROLES', 'MENTION_EVERYONE', 'MANAGE_WEBHOOKS', 'MANAGE_MESSAGES']
type FindingLevel = 'high' | 'warn' | 'info'
type FindingArea = 'server' | 'roles' | 'channels'
type Finding = { level: FindingLevel; area: FindingArea; title: string; detail: string }
const AREA_LABEL: Record<FindingArea, string> = { server: 'Serveur', roles: 'Rôles', channels: 'Salons' }
const LEVEL_LABEL: Record<FindingLevel, string> = { high: 'Élevé', warn: 'Attention', info: 'Info' }
const VERIF_LABEL = ['aucun', 'faible', 'moyen', 'élevé', 'très élevé']

function AuditTab({ s }: { s: SkState }): ReactNode {
  const [sec, setSec] = useState<SkGuildSecurity | null>(null)
  const [filter, setFilter] = useState<'all' | FindingLevel>('all')
  const [msg, setMsg] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setSec(null)
    if (s.guildId) void window.serverstudio.guildSecurity().then(setSec)
  }, [s.guildId])

  const findings = useMemo<Finding[]>(() => {
    const st = s.structure
    if (!st) return []
    const out: Finding[] = []
    const danger = [...SK_PERMS.filter((p) => DANGER_KEYS.includes(p.key)), ...AUDIT_EXTRA_PERMS]
    const everyone = st.roles.find((r) => r.id === s.guildId)
    const adminBit = SK_PERMS.find((p) => p.key === 'ADMINISTRATOR')!.bit
    const manageRolesBit = SK_PERMS.find((p) => p.key === 'MANAGE_ROLES')!.bit
    const roleName = (id: string): string =>
      id === s.guildId ? '@everyone' : (st.roles.find((r) => r.id === id)?.name ?? `rôle ${id}`)

    // ---- server settings
    if (sec) {
      if (sec.verificationLevel === 0)
        out.push({
          level: 'warn',
          area: 'server',
          title: 'Aucun niveau de vérification',
          detail: 'N’importe quel compte, même tout neuf et sans email vérifié, peut écrire. Passe au moins au niveau « faible ».'
        })
      else if (sec.verificationLevel < 2 && sec.memberCount >= 100)
        out.push({
          level: 'info',
          area: 'server',
          title: `Vérification au niveau « ${VERIF_LABEL[sec.verificationLevel]} »`,
          detail: `Avec ${sec.memberCount} membres, le niveau « moyen » (compte de plus de 5 minutes) freine les raids.`
        })
      if (sec.mfaLevel === 0)
        out.push({
          level: 'warn',
          area: 'server',
          title: 'Double authentification non exigée pour la modération',
          detail: 'Un modérateur sans 2FA dont le compte est volé peut agir sur le serveur. Active l’exigence 2FA (réservée au propriétaire).'
        })
      if (sec.explicitContentFilter === 0)
        out.push({
          level: 'warn',
          area: 'server',
          title: 'Filtre de contenu explicite désactivé',
          detail: 'Les images ne sont analysées pour personne. Active-le au moins pour les membres sans rôle.'
        })
      if (sec.defaultNotifications === 0 && sec.memberCount > 200)
        out.push({
          level: 'info',
          area: 'server',
          title: 'Notifications par défaut sur tous les messages',
          detail: 'Sur un serveur de cette taille, « mentions uniquement » évite de spammer les nouveaux membres.'
        })
    }

    // ---- roles
    if (everyone) {
      for (const p of danger) {
        if (permHas(everyone.permissions, p.bit)) {
          out.push({
            level: 'high',
            area: 'roles',
            title: `@everyone a « ${p.label} »`,
            detail: 'Cette permission est accordée à tous les membres. À retirer du rôle @everyone.'
          })
        }
      }
    }
    const adminRoles = st.roles.filter((r) => r.id !== s.guildId && permHas(r.permissions, adminBit))
    for (const r of st.roles) {
      if (r.id === s.guildId) continue
      if (permHas(r.permissions, adminBit)) {
        out.push({
          level: r.managed ? 'warn' : 'high',
          area: 'roles',
          title: `Rôle « ${r.name} » est Administrateur`,
          detail: r.managed
            ? 'Rôle géré par une intégration, vérifie que le bot associé est de confiance.'
            : 'Accès total au serveur. Limite ce rôle aux personnes de confiance.'
        })
        if (r.mentionable)
          out.push({
            level: 'warn',
            area: 'roles',
            title: `Rôle admin « ${r.name} » est mentionnable`,
            detail: 'N’importe qui pouvant le mentionner peut ping un rôle à hautes permissions.'
          })
        continue
      }
      const got = danger.filter((p) => p.key !== 'ADMINISTRATOR' && permHas(r.permissions, p.bit))
      if (got.length >= 3) {
        out.push({
          level: 'warn',
          area: 'roles',
          title: `Rôle « ${r.name} » cumule ${got.length} permissions sensibles`,
          detail: got.map((p) => p.label).join(', ')
        })
      }
      // hierarchy escalation: Manage Roles can hand out any role placed below it
      if (permHas(r.permissions, manageRolesBit)) {
        const below = adminRoles.filter((a) => !a.managed && a.position < r.position)
        if (below.length > 0)
          out.push({
            level: 'high',
            area: 'roles',
            title: `« ${r.name} » peut donner un rôle Administrateur`,
            detail: `Ce rôle a « Gérer les rôles » et se trouve au-dessus de ${below
              .map((a) => `« ${a.name} »`)
              .join(', ')}. Ses membres peuvent s’attribuer l’admin : descends ces rôles admin au-dessus de lui.`
          })
      }
    }
    const byName = new Map<string, number>()
    for (const r of st.roles) if (r.id !== s.guildId) byName.set(r.name, (byName.get(r.name) ?? 0) + 1)
    for (const [name, n] of byName)
      if (n > 1)
        out.push({
          level: 'info',
          area: 'roles',
          title: `${n} rôles s’appellent « ${name} »`,
          detail: 'Des noms en double rendent les permissions difficiles à relire et à attribuer correctement.'
        })

    // ---- channel overwrites
    const chDanger = [...SK_PERMS, ...AUDIT_EXTRA_PERMS].filter((p) => AUDIT_CHANNEL_KEYS.includes(p.key))
    let memberOverwrites = 0
    for (const ch of st.channels) {
      const chName = ch.type === SK_CH.category ? `catégorie « ${ch.name} »` : `#${ch.name}`
      for (const ow of ch.overwrites) {
        if (ow.type === 1) memberOverwrites++
        const got = chDanger.filter((p) => permHas(ow.allow, p.bit))
        if (got.length === 0) continue
        const isEveryone = ow.type === 0 && ow.targetId === s.guildId
        if (ow.type === 0 && adminRoles.some((a) => a.id === ow.targetId)) continue // already all-powerful
        out.push({
          level: isEveryone ? 'high' : 'warn',
          area: 'channels',
          title:
            ow.type === 1
              ? `${chName} : un membre (${ow.targetId}) a des droits sensibles`
              : `${chName} : ${roleName(ow.targetId)} a des droits sensibles`,
          detail: `Accordé par une permission de salon : ${got.map((p) => p.label).join(', ')}.`
        })
      }
    }
    if (memberOverwrites >= 10)
      out.push({
        level: 'info',
        area: 'channels',
        title: `${memberOverwrites} permissions de salon visent des membres précis`,
        detail: 'Les permissions par membre sont faciles à oublier. Préfère des rôles dédiés.'
      })

    const order: Record<FindingLevel, number> = { high: 0, warn: 1, info: 2 }
    return out.sort((a, b) => order[a.level] - order[b.level])
  }, [s.structure, s.guildId, sec])

  const st = s.structure
  const roleCount = st?.roles.length ?? 0
  const chCount = st?.channels.filter((c) => c.type !== SK_CH.category).length ?? 0
  const high = findings.filter((f) => f.level === 'high').length
  const warn = findings.filter((f) => f.level === 'warn').length
  const shown = filter === 'all' ? findings : findings.filter((f) => f.level === filter)
  const guildName = s.guilds.find((g) => g.id === s.guildId)?.name ?? s.guildId ?? ''

  const report = (): string => {
    const lines = [
      `# Audit de permissions : ${guildName}`,
      '',
      `Généré par Darling le ${new Date().toLocaleString('fr-FR')}.`,
      '',
      `- Rôles : ${roleCount}`,
      `- Salons : ${chCount}`,
      `- Risques élevés : ${high}`,
      `- Avertissements : ${warn}`
    ]
    if (sec)
      lines.push(
        `- Vérification : ${VERIF_LABEL[sec.verificationLevel] ?? sec.verificationLevel}`,
        `- 2FA modération : ${sec.mfaLevel ? 'exigée' : 'non exigée'}`
      )
    for (const area of ['server', 'roles', 'channels'] as FindingArea[]) {
      const list = findings.filter((f) => f.area === area)
      if (list.length === 0) continue
      lines.push('', `## ${AREA_LABEL[area]}`, '')
      for (const f of list) lines.push(`- **[${LEVEL_LABEL[f.level]}] ${f.title}**  `, `  ${f.detail}`)
    }
    if (findings.length === 0) lines.push('', 'Aucun risque détecté.')
    return lines.join('\n') + '\n'
  }
  const copyReport = (): void => {
    void navigator.clipboard.writeText(report())
    setMsg('Rapport copié dans le presse-papiers.')
  }
  const saveReport = async (): Promise<void> => {
    setSaving(true)
    const r = await window.serverstudio.saveAuditReport(report())
    setSaving(false)
    setMsg(r.ok ? `Rapport enregistré : ${r.path}` : (r.error ?? 'Échec de l’enregistrement'))
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { k: 'Rôles', v: roleCount, tone: '' },
          { k: 'Salons', v: chCount, tone: '' },
          { k: 'Risques élevés', v: high, tone: high > 0 ? 'text-danger' : '' },
          { k: 'Avertissements', v: warn, tone: warn > 0 ? 'text-warn' : '' }
        ].map((stat) => (
          <Card key={stat.k} className="text-center">
            <div className={cx('text-2xl font-semibold', stat.tone || 'text-ink')}>{stat.v}</div>
            <div className="mt-1 text-[11px] uppercase tracking-[0.08em] text-faint">{stat.k}</div>
          </Card>
        ))}
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
            Analyse des permissions
          </span>
          <div className="flex items-center gap-2">
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `Tout (${findings.length})` },
                { value: 'high', label: 'Élevé' },
                { value: 'warn', label: 'Attention' },
                { value: 'info', label: 'Info' }
              ]}
            />
            <button className="btn-ghost !px-2 !py-1" title="Copier le rapport" onClick={copyReport}>
              <Copy className="size-3.5" />
            </button>
            <button
              className="btn-ghost !px-2 !py-1"
              title="Enregistrer le rapport (Markdown)"
              disabled={saving}
              onClick={() => void saveReport()}
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            </button>
          </div>
        </div>
        {shown.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="size-6" />}
            text={findings.length === 0 ? 'Aucun risque de permission détecté. ♡' : 'Rien à ce niveau.'}
          />
        ) : (
          <div className="space-y-4">
            {(['server', 'roles', 'channels'] as FindingArea[]).map((area) => {
              const list = shown.filter((f) => f.area === area)
              if (list.length === 0) return null
              return (
                <div key={area}>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
                    {AREA_LABEL[area]} ({list.length})
                  </div>
                  <div className="space-y-2">
                    {list.map((f, i) => (
                      <div
                        key={i}
                        className={cx(
                          'flex items-start gap-2 rounded-lg border p-3',
                          f.level === 'high'
                            ? 'border-danger/30 bg-danger/5'
                            : f.level === 'warn'
                              ? 'border-warn/30 bg-warn/5'
                              : 'border-line/15 bg-raised/40'
                        )}
                      >
                        <ShieldAlert
                          className={cx(
                            'mt-0.5 size-4 shrink-0',
                            f.level === 'high' ? 'text-danger' : f.level === 'warn' ? 'text-warn' : 'text-faint'
                          )}
                        />
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-ink">{f.title}</div>
                          <div className="mt-0.5 text-[12px] text-muted">{f.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {msg && <p className="mt-3 break-words text-[12px] text-muted">{msg}</p>}
        <p className="mt-3 text-[11px] text-faint">
          Analyse en lecture seule : rien n’est modifié sur le serveur, le rapport reste sur ta machine.
        </p>
      </Card>
    </div>
  )
}

// ----------------------------------------------------------------- blueprint
function BlueprintTab(): ReactNode {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const doExport = async (): Promise<void> => {
    const bp = await window.serverstudio.exportBlueprint()
    if (!bp) {
      setMsg('Rien à exporter, sélectionne un serveur.')
      return
    }
    const json = JSON.stringify(bp, null, 2)
    setText(json)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `blueprint-${bp.name}.json`.replace(/[^\w.-]+/g, '_')
    a.click()
    URL.revokeObjectURL(url)
    setMsg('Blueprint exporté.')
  }

  const doApply = async (): Promise<void> => {
    // Tolerate a pasted markdown code fence or a leading BOM.
    let src = text.trim().replace(/^﻿/, '')
    if (src.startsWith('```')) {
      src = src
        .replace(/^```[a-zA-Z]*\s*/, '')
        .replace(/```\s*$/, '')
        .trim()
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(src)
    } catch (e) {
      setMsg(
        `JSON invalide : ${(e as Error).message}. Colle bien le contenu du fichier .json (pas le code Python, et pas de None/True).`
      )
      return
    }
    const bp = parsed as Partial<SkBlueprint>
    if (bp.version !== 1) {
      setMsg('Format : le champ "version" doit valoir 1.')
      return
    }
    if (!Array.isArray(bp.channels)) {
      setMsg('Format : le champ "channels" est manquant ou n’est pas une liste.')
      return
    }
    if (!confirm('Appliquer ce blueprint ? Les rôles/salons manquants seront créés.')) return
    setBusy(true)
    setMsg('Application en cours…')
    const r = await window.serverstudio.applyBlueprint(bp as SkBlueprint)
    setBusy(false)
    const total = r.created.roles + r.created.categories + r.created.channels + r.created.overwrites
    if (total === 0 && r.errors.length === 0) {
      setMsg(
        'Rien à faire : rôles/salons déjà présents (comparés par nom) et aucune permission à poser. ' +
          'Pour recréer, supprime d’abord les rôles/salons ; pour les permissions, ajoute un bloc "overwrites" aux salons du blueprint.'
      )
    } else {
      setMsg(
        `Créé : ${r.created.roles} rôles, ${r.created.categories} catégories, ${r.created.channels} salons, ${r.created.overwrites} permissions.` +
          (r.errors.length ? ` ${r.errors.length} erreur(s) : ${r.errors.slice(0, 3).join(' | ')}` : ' ✓')
      )
    }
  }

  return (
    <Card className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-2 text-[13px] font-semibold text-ink">
        <Link2 className="size-4 text-accent" /> Blueprint (export / import / appliquer)
      </div>
      <div className="mb-3 flex gap-2">
        <button className="btn-quiet" onClick={doExport}>
          Exporter la structure actuelle
        </button>
        <button className="btn-primary ml-auto" disabled={busy || !text.trim()} onClick={doApply}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Appliquer
        </button>
      </div>
      <textarea
        className="input min-h-[280px] w-full resize-y font-mono text-[11.5px] leading-relaxed"
        placeholder="Colle un blueprint JSON ici, ou clique « Exporter »…"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {msg && <p className="mt-2 text-[12px] text-muted">{msg}</p>}
    </Card>
  )
}

// ------------------------------------------------------------------- page
export function ServerStudio(): ReactNode {
  const { t } = useApp()
  const [s] = useSk()
  const [tab, setTab] = useState<Tab>('tree')

  if (!s) return <EmptyState text="…" />

  if (!s.connected) {
    return (
      <div className="space-y-6">
        <PageHeader
          icon={<Network className="size-6" />}
          title={t('mod.serverstudio.name')}
          subtitle={t('mod.serverstudio.desc')}
        />
        <ConnectCard mode={s.mode} saved={s.saved} />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Network className="size-6" />}
        title={t('mod.serverstudio.name')}
        subtitle={t('mod.serverstudio.desc')}
        actions={
          <div className="flex min-w-0 items-center gap-2">
            <span className="chip max-w-[220px] truncate border-ok/30 bg-ok/10 text-ok">
              {s.identity?.name} · {s.mode === 'bot' ? 'bot' : 'selfbot'}
            </span>
            <button className="btn-quiet shrink-0" onClick={() => void window.serverstudio.disconnect()}>
              Déconnecter
            </button>
          </div>
        }
      />

      {/* guild picker + refresh */}
      <Card className="flex flex-wrap items-center gap-3">
        <span className="text-[12.5px] font-medium text-ink">Serveur</span>
        <select
          className="input max-w-xs"
          value={s.guildId ?? ''}
          onChange={(e) => void window.serverstudio.selectGuild(e.target.value)}
        >
          <option value="">- choisir un serveur -</option>
          {s.guilds.map((g) => (
            <option key={g.id} value={g.id} disabled={!g.canManage}>
              {g.name}
              {g.canManage ? '' : ' (pas de permission)'}
            </option>
          ))}
        </select>
        {s.guildId && (
          <button className="btn-ghost" onClick={() => void window.serverstudio.refresh()} disabled={s.busy}>
            {s.busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          </button>
        )}
        {s.mode === 'selfbot' && (
          <span className="chip ml-auto border-danger/30 bg-danger/10 text-danger">selfbot · CGU</span>
        )}
      </Card>

      {!s.guildId ? (
        <EmptyState icon={<Network className="size-6" />} text="Choisis un serveur ci-dessus pour commencer." />
      ) : !s.structure ? (
        <EmptyState icon={<Loader2 className="size-6 animate-spin" />} text="Chargement de la structure…" />
      ) : (
        <>
          <Segmented
            value={tab}
            onChange={setTab}
            wrap
            options={[
              { value: 'tree', label: 'Architecture' },
              { value: 'roles', label: 'Rôles' },
              { value: 'perms', label: 'Permissions' },
              { value: 'matrix', label: 'Matrice' },
              { value: 'channels', label: 'Channels' },
              { value: 'members', label: 'Membres' },
              { value: 'events', label: 'Événements' },
              { value: 'webhooks', label: 'Webhooks' },
              { value: 'emojis', label: 'Emojis' },
              { value: 'welcome', label: 'Accueil' },
              { value: 'onboarding', label: 'Onboarding' },
              { value: 'audit', label: 'Audit' },
              { value: 'blueprint', label: 'Blueprint' }
            ]}
          />
          {tab === 'tree' && <TreeTab s={s} />}
          {tab === 'roles' && <RolesTab s={s} />}
          {tab === 'perms' && <PermsTab s={s} />}
          {tab === 'matrix' && <MatrixTab s={s} />}
          {tab === 'channels' && <ChannelsTab s={s} />}
          {tab === 'members' && <MembersTab s={s} />}
          {tab === 'events' && <EventsTab s={s} />}
          {tab === 'webhooks' && <WebhooksTab s={s} />}
          {tab === 'emojis' && <EmojisTab s={s} />}
          {tab === 'welcome' && <WelcomeTab s={s} />}
          {tab === 'onboarding' && <OnboardingTab s={s} />}
          {tab === 'audit' && <AuditTab s={s} />}
          {tab === 'blueprint' && <BlueprintTab />}
        </>
      )}
    </div>
  )
}
