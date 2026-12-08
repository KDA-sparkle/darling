import { N_ } from "@activity-shared/i18n";

import { cx } from "../../lib/format";
import { call, useApp, useSnapshot, useT, useYandere } from "../../lib/store";

/** Our own minimize / maximize / close buttons (the window is frameless) so they match the theme. */
export function WindowControls() {
  const s = useSnapshot();
  const t = useT();
  const { toast } = useApp();
  const yandere = useYandere();
  const maximized = s.window.maximized;

  const act = (channel: "window:minimize" | "window:toggleMaximize" | "window:close") =>
    call(channel).catch((e: Error) => toast("error", t("Action failed"), e.message));

  const buttons = [
    {
      id: "min",
      label: N_("Minimize"),
      hint: yandere ? N_("Hide me... but don't forget me ♡") : N_("Minimize"),
      onClick: () => act("window:minimize"),
      icon: yandere ? <path d="M4 12h3M10.5 12h3M17 12h3" strokeLinecap="round" /> : <path d="M5 12h14" />
    },
    {
      id: "max",
      label: maximized ? N_("Restore") : N_("Maximize"),
      hint: yandere
        ? maximized
          ? N_("Not so close...")
          : N_("Look at me closer")
        : maximized
          ? N_("Restore")
          : N_("Maximize"),
      onClick: () => act("window:toggleMaximize"),
      icon: yandere ? (
        maximized ? (
          <>
            <path d="M9 17.5c-3.6-2.5-5-4.2-5-6 0-1.5 1.1-2.6 2.5-2.6.9 0 1.8.5 2.5 1.3.7-.8 1.6-1.3 2.5-1.3" />
            <path d="M14 19c-4.3-3-6-5-6-7.2 0-1.8 1.4-3.1 3-3.1 1.1 0 2.2.6 3 1.6.8-1 1.9-1.6 3-1.6 1.6 0 3 1.3 3 3.1 0 2.2-1.7 4.2-6 7.2z" />
          </>
        ) : (
          <path d="M12 19.5c-5.6-3.9-7.5-6.4-7.5-9.2 0-2.3 1.8-4.1 3.9-4.1 1.4 0 2.7.7 3.6 1.9.9-1.2 2.2-1.9 3.6-1.9 2.1 0 3.9 1.8 3.9 4.1 0 2.8-1.9 5.3-7.5 9.2z" />
        )
      ) : maximized ? (
        <>
          <rect x="6" y="8.5" width="9.5" height="9.5" />
          <path d="M9 8.5V6h9v9h-2.5" />
        </>
      ) : (
        <rect x="6.5" y="6.5" width="11" height="11" />
      )
    },
    {
      id: "close",
      label: N_("Close"),
      hint: yandere ? N_("Leaving already...?") : N_("Close"),
      onClick: () => act("window:close"),
      icon: yandere ? (
        // a heart cracked down the middle
        <path d="M12 19.5c-5.6-3.9-7.5-6.4-7.5-9.2 0-2.3 1.8-4.1 3.9-4.1 1.4 0 2.7.7 3.6 1.9l-1.5 3 2.5 2-1.5 2.5M12 8.1c.9-1.2 2.2-1.9 3.6-1.9 2.1 0 3.9 1.8 3.9 4.1 0 2.8-1.9 5.3-7.5 9.2" />
      ) : (
        <path d="M7 7l10 10M17 7L7 17" />
      )
    }
  ];

  return (
    <div className="no-drag ml-2 flex self-stretch">
      {buttons.map(b => (
        <button
          key={b.id}
          type="button"
          aria-label={t(b.label)}
          title={t(b.hint)}
          onClick={() => void b.onClick()}
          className={cx(
            "dam-winbtn flex w-[46px] items-center justify-center text-muted transition-colors",
            b.id === "close"
              ? "dam-winbtn-close hover:bg-accent-strong hover:text-white"
              : "hover:bg-white/[0.06] hover:text-fg"
          )}
        >
          <svg
            viewBox="0 0 24 24"
            className="size-[17px] fill-none stroke-current"
            strokeWidth={1.6}
            aria-hidden="true"
          >
            {b.icon}
          </svg>
        </button>
      ))}
    </div>
  );
}
