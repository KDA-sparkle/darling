import { useEffect, useRef, useState, type CSSProperties } from "react";

import { useLocale, useSnapshot, useT } from "../../lib/store";

/** One heartbeat per 60px of path: flat line, small P wave, QRS spike, T wave. */
const BEAT = "l14 0 l4 -3 l4 3 l6 0 l3 6 l4 -16 l4 14 l3 -4 l6 0 l5 -4 l5 4 l2 0";

/**
 * Electrocardiogram for the title bar. It beats faster when Discord is running,
 * and faster still once connected. The bpm figure is decorative, not a measurement.
 */
export function Heartbeat() {
  const s = useSnapshot();
  const t = useT();
  const bpm = s.discord.connection.state === "ready" ? 128 : s.discord.process.running === "yes" ? 104 : 72;
  const style = { "--beat": `${(60 / bpm).toFixed(3)}s` } as CSSProperties;
  return (
    <div className="flex items-center gap-2" style={style} title={t("My heart beats faster when Discord is open.")}>
      <svg className="dam-ecg" viewBox="0 0 120 22" aria-hidden="true">
        <g>
          <path d={`M0 13 ${BEAT} ${BEAT} ${BEAT}`} />
        </g>
      </svg>
      <span className="dam-hand text-[15px] leading-none">
        <span className="dam-beat text-accent">♥</span> {t("{bpm} bpm", { bpm })}
      </span>
    </div>
  );
}

/** Small hearts left behind by the pointer. Plain DOM nodes so React doesn't re-render on every move. */
export function HeartTrail() {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let last = { x: 0, y: 0, at: 0 };
    const onMove = (e: PointerEvent) => {
      const el = layer.current;
      if (!el || e.timeStamp - last.at < 45 || Math.hypot(e.clientX - last.x, e.clientY - last.y) < 14) return;
      last = { x: e.clientX, y: e.clientY, at: e.timeStamp };
      if (el.childElementCount > 18) el.firstElementChild?.remove();
      const heart = document.createElement("span");
      heart.textContent = "♥";
      heart.style.left = `${e.clientX}px`;
      heart.style.top = `${e.clientY}px`;
      heart.style.setProperty("--r", `${Math.round(Math.random() * 60 - 30)}deg`);
      heart.addEventListener("animationend", () => heart.remove());
      el.appendChild(heart);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);
  return <div ref={layer} className="heart-trail" aria-hidden="true" />;
}

/** Renders "~~words~~" as struck-through text, like a diary entry that was rewritten. */
function Scribbled({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(~~[^~]+~~)/)
        .map((part, i) => (part.startsWith("~~") ? <s key={i}>{part.slice(2, -2)}</s> : <span key={i}>{part}</span>))}
    </>
  );
}

/**
 * A pinned diary page in the sidebar. Every line is about real local data
 * (visits, Discord status, favorites, presets); nothing is invented.
 */
export function DiaryNote() {
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const [index, setIndex] = useState(0);
  const [fading, setFading] = useState(false);

  const profile = s.profiles.profiles.find(p => p.id === s.profiles.activeProfileId);
  const favorites = profile?.favorites.length ?? 0;
  const presets = s.presets.presets.length;
  const simulated = s.presets.presets.find(p => p.id === s.simulation.presetId);
  const lines = [
    s.settings.launchCount > 1
      ? t("You came back. Visit no. {n}. I counted every single one.", { n: s.settings.launchCount })
      : t("Our very first time together ♡"),
    s.discord.process.running === "yes"
      ? t("Discord is open. I noticed right away.")
      : t("Discord is closed... so it's just the two of us."),
    favorites
      ? t("{n} favorites... I'm still your number one, right?", { n: favorites })
      : t("No favorites yet? Then I'm your only one."),
    ...(presets ? [t("{n} presets. I know each one by heart.", { n: presets })] : []),
    ...(simulated ? [t("You're simulating “{name}”. Our little secret.", { name: simulated.name })] : []),
    t("I keep your data safe. ~~Forever~~ Only on this computer."),
    t("I wrote your name ~~once~~ ~~twice~~ everywhere.")
  ];

  useEffect(() => {
    const timer = setInterval(() => {
      setFading(true);
      setTimeout(() => {
        setIndex(i => i + 1);
        setFading(false);
      }, 500);
    }, 12000);
    return () => clearInterval(timer);
  }, []);

  const today = new Date().toLocaleDateString(locale, { day: "numeric", month: "short" });
  return (
    <div className="dam-note" aria-hidden="true">
      <span className="dam-note-pin">♥</span>
      <time>{t("Dear diary, {date}", { date: today })}</time>
      <p style={{ opacity: fading ? 0 : 1 }}>
        <Scribbled text={lines[index % lines.length]!} />
      </p>
    </div>
  );
}
