import { Gamepad2, ImageOff, Image as ImageIcon, Music2, Radio, Users } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { T } from "@activity-shared/i18n";
import type { ImageRef, ImageSlot, Preset } from "@activity-shared/schemas";
import { IMAGE_SLOT_LABELS, renderPresetText } from "@activity-shared/templates";

import { Badge, ModeBadge } from "../../components/ui/primitives";
import { cx, formatClock } from "../../lib/format";
import { useLocale, useNow, useSnapshot, useT } from "../../lib/store";
import { N_ } from "@activity-shared/i18n";

/* ------------------------------ images ------------------------------ */

export function imageSrc(ref: ImageRef | undefined, remoteAllowed: boolean): string | null {
  if (!ref || ref.kind === "none") return null;
  if (ref.kind === "local") return `app://asset/${ref.assetId}`;
  if (ref.kind === "url" && remoteAllowed) return ref.url;
  return null;
}

/** Shows the user's image, or a neutral generated placeholder. No third-party or official game art is bundled. */
export function Img({
  preset,
  slot,
  className,
  rounded = "rounded-lg",
  label
}: {
  preset: Preset;
  slot: ImageSlot;
  className?: string;
  rounded?: string;
  label?: string;
}) {
  const s = useSnapshot();
  const t = useT();
  const ref = preset.images[slot];
  const src = imageSrc(ref, s.settings.remoteImagePreviews);
  const name = label ?? t(IMAGE_SLOT_LABELS[slot]);
  const note =
    ref?.kind === "asset-key"
      ? t("Asset key “{key}” (Discord renders it)", { key: ref.key })
      : ref?.kind === "url" && !src
        ? t("Remote preview off")
        : null;
  if (src) return <img src={src} alt={name} className={cx("object-cover", rounded, className)} draggable={false} />;
  return (
    <div
      role="img"
      aria-label={t("{name} placeholder", { name })}
      className={cx(
        "flex flex-col items-center justify-center gap-1 overflow-hidden border border-white/10 text-white/50",
        rounded,
        className
      )}
      style={{ background: `linear-gradient(135deg, ${preset.style.accent}55, #0b0912 70%)` }}
    >
      {note ? <ImageOff className="size-4" /> : <ImageIcon className="size-4" />}
      {note && <span className="px-1 text-center text-[9px] leading-tight">{note}</span>}
    </div>
  );
}

/* ------------------------------ timer ------------------------------ */

export function usePreviewClock(preset: Preset, simulating: boolean, simStartedAt: number | null) {
  const tick = preset.timer.mode !== "none" || (preset.template === "music" && preset.fields.simulatePlayback === true);
  const now = useNow(1000, tick);
  // restart the preview clock whenever timer settings change (or use the simulation's start)
  const timerKey = `${preset.id}|${preset.timer.mode}|${preset.timer.offsetSec}|${preset.timer.durationSec}`;
  const [anchor, setAnchor] = useState({ key: timerKey, at: now });
  if (anchor.key !== timerKey) setAnchor({ key: timerKey, at: now });
  const start = (simulating && simStartedAt ? simStartedAt : anchor.at) - preset.timer.offsetSec * 1000;
  const elapsed = Math.max(0, (now - start) / 1000);
  const duration = preset.timer.durationSec;
  const playing = preset.template !== "music" || preset.fields.simulatePlayback === true;
  const shownElapsed = playing ? (duration > 0 ? Math.min(elapsed, duration) : elapsed) : preset.timer.offsetSec;
  return { elapsed: shownElapsed, duration, mode: preset.timer.mode };
}

type Clock = ReturnType<typeof usePreviewClock>;
interface CardProps {
  preset: Preset;
  clock: Clock;
  t: T;
  locale: string;
}

function Progress({ elapsed, duration, accent }: { elapsed: number; duration: number; accent: string }) {
  const pct = duration > 0 ? Math.min(100, (elapsed / duration) * 100) : 0;
  return (
    <div>
      <div
        className="h-1 overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={Math.round(elapsed)}
      >
        <div
          className="h-full rounded-full transition-[width] duration-1000 ease-linear"
          style={{ width: `${pct}%`, background: accent }}
        />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-white/55">
        <span>{formatClock(elapsed)}</span>
        <span>{formatClock(duration)}</span>
      </div>
    </div>
  );
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));

function TimerText({ clock, t }: { clock: Clock; t: T }) {
  if (clock.mode === "elapsed") return <>{t("{time} elapsed", { time: formatClock(clock.elapsed) })}</>;
  if (clock.mode === "remaining")
    return <>{t("{time} left", { time: formatClock(Math.max(0, clock.duration - clock.elapsed)) })}</>;
  return null;
}

/* ------------------------------ template cards ------------------------------ */

function ValorantCard({ preset, clock, t }: CardProps) {
  const f = preset.fields;
  // rank and status are stored as English option keys and shown translated
  const rank = f.rank === "Radiant" ? t("Radiant") : `${t(str(f.rank))} ${str(f.tier)}`.trim();
  const hasScore = typeof f.allyScore === "number" && typeof f.enemyScore === "number";
  const compact = preset.style.layout === "compact";
  return (
    <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#0b0912]">
      <div className="absolute inset-0">
        {preset.images.mapArt && preset.images.mapArt.kind !== "none" ? (
          <Img preset={preset} slot="mapArt" className="h-full w-full opacity-40" rounded="" />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `radial-gradient(500px 200px at 80% 0%, ${preset.style.accent}40, transparent), linear-gradient(160deg,#1a1024,#07060b)`
            }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#07060b] via-[#07060bcc] to-transparent" />
      </div>
      <div className={cx("relative flex gap-4", compact ? "p-3" : "p-4")}>
        <Img
          preset={preset}
          slot="agentPortrait"
          label={t("{agent} portrait", { agent: str(f.agent) })}
          className={compact ? "size-14" : "size-20"}
          rounded="rounded-lg"
        />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold tracking-[0.14em] text-white/55 uppercase">
            {str(f.mode)} · {str(f.map)}
          </div>
          <div className="mt-0.5 font-display text-lg leading-tight font-bold text-white">
            {str(f.agent) || t("Agent")}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className="rounded px-1.5 py-0.5 font-semibold text-white"
              style={{ background: `${preset.style.accent}66` }}
            >
              {t(str(f.status))}
            </span>
            {typeof f.round === "number" && (
              <span className="text-white/60">{t("Round {round}", { round: f.round })}</span>
            )}
            {clock.mode !== "none" && <span className="font-mono text-white/60">{formatClock(clock.elapsed)}</span>}
          </div>
        </div>
        {hasScore && (
          <div className="text-right">
            <div className="font-display text-2xl leading-none font-black tabular-nums">
              <span className="text-[#5eead4]">{str(f.allyScore)}</span>
              <span className="mx-1 text-white/30">–</span>
              <span className="text-[#fb7185]">{str(f.enemyScore)}</span>
            </div>
            <div className="mt-1 text-[10px] tracking-wider text-white/45 uppercase">{t("Score")}</div>
          </div>
        )}
      </div>
      {!compact && (
        <div className="relative flex items-center gap-3 border-t border-white/[0.055] px-4 py-2.5">
          <Img
            preset={preset}
            slot="rankIcon"
            label={t("{rank} icon", { rank })}
            className="size-8"
            rounded="rounded-md"
          />
          <div className="min-w-0 flex-1 text-[12px]">
            <div className="font-semibold text-white">
              {rank} <span className="font-normal text-white/50">({t(str(f.rankKind))})</span>
            </div>
            <div className="truncate text-white/50">
              {str(f.playerLabel) || t("Player")}
              {typeof f.level === "number" ? ` · ${t("Level {level}", { level: f.level })}` : ""}
            </div>
          </div>
        </div>
      )}
      {!compact && str(f.description) && (
        <p className="relative px-4 pb-3 text-[12px] text-white/60">{str(f.description)}</p>
      )}
    </div>
  );
}

function MusicCard({ preset, clock, t }: CardProps) {
  const f = preset.fields;
  return (
    <div
      className="flex gap-4 rounded-xl border border-white/10 p-4"
      style={{ background: `linear-gradient(135deg, ${preset.style.accent}26, #0b0912 60%)` }}
    >
      <Img
        preset={preset}
        slot="artwork"
        label={t("Album artwork")}
        className="size-24 shrink-0"
        rounded="rounded-md"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-white/55 uppercase">
          <Music2 className="size-3" /> {str(f.listeningStatus) || t("Listening")}
        </div>
        <div className="mt-1 truncate font-display text-[15px] font-bold text-white">{str(f.track)}</div>
        <div className="truncate text-[12px] text-white/70">{t("by {artist}", { artist: str(f.artist) })}</div>
        {str(f.album) && (
          <div className="truncate text-[12px] text-white/45">{t("on {album}", { album: str(f.album) })}</div>
        )}
        <div className="mt-3">
          {clock.duration > 0 ? (
            <Progress elapsed={clock.elapsed} duration={clock.duration} accent={preset.style.accent} />
          ) : (
            <div className="text-[11px] text-white/40">{t("Set a duration in Timer to show progress")}</div>
          )}
        </div>
      </div>
    </div>
  );
}

function StreamCard({ preset, clock, t, locale }: CardProps) {
  const f = preset.fields;
  const live = f.streamStatus === "Live";
  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0912]">
      <div className="relative aspect-video">
        <Img preset={preset} slot="thumbnail" label={t("Stream thumbnail")} className="h-full w-full" rounded="" />
        <div className="absolute top-2 left-2 flex gap-1.5">
          <span
            className={cx(
              "rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase",
              live ? "bg-[#e11d48] text-white" : "bg-black/70 text-white/80"
            )}
          >
            {t(str(f.streamStatus))}
          </span>
          <span className="rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white/80 uppercase">
            {t("Simulated")}
          </span>
        </div>
        <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white/85">
          <Users className="size-3" />{" "}
          {t("{count} viewers (simulated)", { count: Number(f.viewers ?? 0).toLocaleString(locale) })}
        </div>
        {clock.mode !== "none" && (
          <div className="absolute right-2 bottom-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-white/85">
            {formatClock(clock.elapsed)}
          </div>
        )}
      </div>
      <div className="flex gap-3 p-3">
        <div
          className="flex size-9 shrink-0 items-center justify-center rounded-full"
          style={{ background: `${preset.style.accent}55` }}
        >
          <Radio className="size-4 text-white" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold text-white">{str(f.title)}</div>
          <div className="truncate text-[12px] text-white/60">{str(f.channel) || t("Channel")}</div>
          <div className="truncate text-[12px]" style={{ color: preset.style.accent }}>
            {str(f.category)}
          </div>
        </div>
      </div>
    </div>
  );
}

function VideoCard({ preset, clock, t }: CardProps) {
  const f = preset.fields;
  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0912]">
      <div className="relative aspect-video">
        <Img preset={preset} slot="thumbnail" label={t("Video thumbnail")} className="h-full w-full" rounded="" />
        {clock.duration > 0 && (
          <div className="absolute inset-x-0 bottom-0 px-2 pb-1">
            <Progress elapsed={clock.elapsed} duration={clock.duration} accent={preset.style.accent} />
          </div>
        )}
      </div>
      <div className="p-3">
        <div className="text-[13px] font-semibold text-white">{str(f.video)}</div>
        <div className="text-[12px] text-white/55">{str(f.channel)}</div>
      </div>
    </div>
  );
}

function GenericCard({ preset, clock, t, locale }: CardProps) {
  const text = renderPresetText(preset, t, locale);
  const titleField =
    preset.template === "game"
      ? preset.fields.game
      : preset.template === "application"
        ? preset.fields.app
        : preset.name;
  const pc = preset.fields.partyCurrent,
    pm = preset.fields.partyMax;
  const banner =
    preset.style.layout === "banner" && preset.images.background && preset.images.background.kind !== "none";
  const largeSlot: ImageSlot =
    preset.largeImageSlot ?? (preset.template === "generic" || preset.template === "custom" ? "large" : "artwork");
  return (
    <div
      className="overflow-hidden rounded-xl border border-white/10"
      style={{ background: `linear-gradient(135deg, ${preset.style.accent}22, #0b0912 65%)` }}
    >
      {banner && <Img preset={preset} slot="background" className="h-20 w-full" rounded="" />}
      <div className="flex gap-4 p-4">
        <div className="relative shrink-0">
          <Img preset={preset} slot={largeSlot} className={preset.style.layout === "compact" ? "size-14" : "size-20"} />
          {preset.smallImageSlot &&
            preset.images[preset.smallImageSlot]?.kind !== undefined &&
            preset.images[preset.smallImageSlot]?.kind !== "none" && (
              <Img
                preset={preset}
                slot={preset.smallImageSlot}
                className="absolute -right-1.5 -bottom-1.5 size-7 border-2 border-[#0b0912]"
                rounded="rounded-full"
              />
            )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-white/55 uppercase">
            <Gamepad2 className="size-3" />
            {str(titleField) || t("Activity")}
          </div>
          {text.details && <div className="mt-1 truncate text-[14px] font-semibold text-white">{text.details}</div>}
          {text.state && <div className="truncate text-[12px] text-white/65">{text.state}</div>}
          <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-white/50">
            {typeof pc === "number" && typeof pm === "number" && pc > 0 && (
              <span>{t("Party {current} of {max}", { current: pc, max: pm })}</span>
            )}
            <span className="font-mono">
              <TimerText clock={clock} t={t} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

const VERBS = { 0: N_("Playing"), 2: N_("Listening to"), 3: N_("Watching"), 5: N_("Competing in") } as const;

/** Rough approximation of Discord's own Rich Presence card, using only fields that would be sent. */
function DiscordApprox({ preset, clock, t, locale }: CardProps) {
  const text = renderPresetText(preset, t, locale);
  const large = preset.largeImageSlot ? preset.images[preset.largeImageSlot] : undefined;
  const small = preset.smallImageSlot ? preset.images[preset.smallImageSlot] : undefined;
  const publishable = (r?: ImageRef) => !!r && (r.kind === "asset-key" || r.kind === "url");
  return (
    <div className="rounded-lg bg-[#111214] p-3 font-sans">
      <div className="mb-2 text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase">
        {t(VERBS[preset.publish.activityType])} <span className="normal-case">{t("‹your application's name›")}</span>
      </div>
      <div className="flex gap-3">
        {publishable(large) && preset.largeImageSlot ? (
          <div className="relative shrink-0">
            <Img preset={preset} slot={preset.largeImageSlot} className="size-[72px]" />
            {publishable(small) && preset.smallImageSlot && (
              <Img
                preset={preset}
                slot={preset.smallImageSlot}
                className="absolute -right-1 -bottom-1 size-6 border-2 border-[#111214]"
                rounded="rounded-full"
              />
            )}
          </div>
        ) : (
          <div className="flex size-[72px] shrink-0 items-center justify-center rounded-lg bg-[#2b2d31] text-[#80848e]">
            <Gamepad2 className="size-7" />
          </div>
        )}
        <div className="min-w-0 text-[13px] leading-snug text-[#dbdee1]">
          {text.details && <div className="truncate font-semibold">{text.details}</div>}
          {text.state && <div className="truncate">{text.state}</div>}
          {clock.mode !== "none" && (
            <div className="font-mono text-[12px]">
              <TimerText clock={clock} t={t} />
            </div>
          )}
          {!text.details && !text.state && <div className="text-[#80848e]">{t("No text lines")}</div>}
        </div>
      </div>
      {preset.publish.buttons.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {preset.publish.buttons.map(b => (
            <div key={b.label} className="rounded bg-[#4e5058] py-1.5 text-center text-[13px] font-medium text-white">
              {b.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PresetPreview({ preset, extra }: { preset: Preset; extra?: ReactNode }) {
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const simulating = s.simulation.presetId === preset.id;
  const clock = usePreviewClock(preset, simulating, s.simulation.startedAt);
  const Card = {
    valorant: ValorantCard,
    music: MusicCard,
    streaming: StreamCard,
    video: VideoCard,
    game: GenericCard,
    application: GenericCard,
    generic: GenericCard,
    custom: GenericCard
  }[preset.template];
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[12px] font-semibold tracking-wide text-muted uppercase">{t("Studio card")}</span>
          <div className="flex gap-1.5">
            <Badge>{t("Local preview")}</Badge>
            {simulating && <ModeBadge kind="simulation" />}
          </div>
        </div>
        <Card preset={preset} clock={clock} t={t} locale={locale} />
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[12px] font-semibold tracking-wide text-muted uppercase">
            {t("Rich Presence approximation")}
          </span>
          <Badge title={t("Discord draws its own card. This only shows which text and images would be sent.")}>
            {t("Approximation")}
          </Badge>
        </div>
        <DiscordApprox preset={preset} clock={clock} t={t} locale={locale} />
        <p className="mt-2 text-[11px] leading-relaxed text-faint">
          {t("Shows only the fields that would be sent. Discord's real layout may differ and changes over time.")}
        </p>
      </div>
      {extra}
    </div>
  );
}
