import { FileJson, FileText, Play, ScrollText, Stethoscope } from "lucide-react";
import { useEffect, useState } from "react";

import type { CheckStatus, DiagnosticResult, StorageHealth } from "@activity-shared/status";

import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  Spinner,
  type BadgeTone
} from "../components/ui/primitives";
import { formatDateTime, formatTime } from "../lib/format";
import { call, useAction, useApp, useLocale, useSnapshot, useT } from "../lib/store";
import { LEVEL_LABELS } from "./Dashboard";
import { N_ } from "@activity-shared/i18n";

const STATUS: Record<CheckStatus, [BadgeTone, string]> = {
  passed: ["ok", N_("Passed")],
  warning: ["warn", N_("Warning")],
  failed: ["bad", N_("Failed")],
  "not-tested": ["neutral", N_("Not tested")],
  unsupported: ["neutral", N_("Unsupported")],
  unknown: ["info", N_("Unknown")]
};

const STORAGE_STATES: Record<StorageHealth["state"], string> = {
  ok: N_("ok"),
  created: N_("created"),
  recovered: N_("recovered"),
  migrated: N_("migrated"),
  "write-error": N_("write error")
};

export function DiagnosticsPage() {
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const { toast } = useApp();
  const { run, busy } = useAction();
  const [results, setResults] = useState<DiagnosticResult[] | null>(null);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const lang = s.settings.language;

  const runChecks = async () => {
    const r = await run("run", () => call("diagnostics:run"));
    if (r) {
      setResults(r);
      setRanAt(Date.now());
    }
  };
  // run when the page opens (and again if the language changes, since results are produced in it)
  useEffect(() => {
    let alive = true;
    call("diagnostics:run")
      .then(r => {
        if (!alive) return;
        setResults(r);
        setRanAt(Date.now());
      })
      .catch((e: Error) => alive && toast("error", t("Diagnostics failed"), e.message));
    return () => {
      alive = false;
    };
    // t is derived from lang
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast, lang]);

  const exportReport = async (format: "json" | "txt") => {
    const r = await run(`export-${format}`, () => call("diagnostics:export", { format }));
    if (r) toast(r.completed ? "success" : "info", r.message);
  };

  const groups = results ? [...new Set(results.map(r => r.group))] : [];
  const counts =
    results?.reduce<Record<string, number>>((acc, r) => ((acc[r.status] = (acc[r.status] ?? 0) + 1), acc), {}) ?? {};

  return (
    <>
      <PageHeader
        title={t("Diagnostics")}
        description={t(
          "Each check states exactly what was tested. Exported reports exclude tokens, cookies, passwords and account identifiers, and are never uploaded."
        )}
        actions={
          <>
            <Button
              icon={FileText}
              loading={busy === "export-txt"}
              disabled={!results}
              onClick={() => exportReport("txt")}
            >
              {t("Export .txt")}
            </Button>
            <Button
              icon={FileJson}
              loading={busy === "export-json"}
              disabled={!results}
              onClick={() => exportReport("json")}
            >
              {t("Export .json")}
            </Button>
            <Button variant="primary" icon={Play} loading={busy === "run"} onClick={runChecks}>
              {t("Run checks")}
            </Button>
          </>
        }
      />

      {results && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[12px] text-muted">
          {(Object.keys(STATUS) as CheckStatus[])
            .filter(k => counts[k])
            .map(k => (
              <Badge key={k} tone={STATUS[k][0]}>
                {counts[k]} {t(STATUS[k][1])}
              </Badge>
            ))}
          <span className="ml-2 text-faint">{t("Last run {time}", { time: formatTime(ranAt, locale) })}</span>
        </div>
      )}

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-8">
          {!results ? (
            <Card className="p-6">
              <Spinner label={t("Running checks…")} />
            </Card>
          ) : (
            groups.map(g => (
              <Card key={g}>
                <CardHeader icon={Stethoscope} title={t(g)} />
                <ul className="divide-y divide-white/[0.055]">
                  {results
                    .filter(r => r.group === g)
                    .map(r => (
                      <li key={r.id} className="grid grid-cols-[110px_minmax(0,1fr)] gap-4 px-6 py-4 text-[13px]">
                        <div>
                          <Badge tone={STATUS[r.status][0]}>{t(STATUS[r.status][1])}</Badge>
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium text-fg">{r.title}</div>
                          <div className="mt-0.5 break-words text-muted" data-selectable>
                            {r.result}
                          </div>
                          <div className="mt-1 text-[12px] text-faint">{t("Check: {check}", { check: r.check })}</div>
                          {r.advice && <div className="mt-1.5 text-[12px] text-accent-fg">→ {r.advice}</div>}
                        </div>
                      </li>
                    ))}
                </ul>
              </Card>
            ))
          )}
        </div>

        <div className="space-y-8">
          <Card>
            <CardHeader
              icon={ScrollText}
              title={t("Recent events")}
              description={t("Logged by the app during this session (kept in memory).")}
            />
            {s.events.length ? (
              <ul className="max-h-[520px] divide-y divide-white/[0.055] overflow-y-auto">
                {s.events.map((e, i) => (
                  <li key={i} className="px-6 py-2.5 text-[12px]">
                    <div className="flex items-center gap-2">
                      <Badge tone={e.level === "error" ? "bad" : e.level === "warning" ? "warn" : "neutral"}>
                        {t(LEVEL_LABELS[e.level])}
                      </Badge>
                      <span className="text-faint">{e.source}</span>
                      <span className="ml-auto text-faint">{formatTime(e.at, locale)}</span>
                    </div>
                    <p className="mt-1 break-words text-muted" data-selectable>
                      {t(e.key, e.vars)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={t("No events yet")} />
            )}
          </Card>
          <Card>
            <CardHeader title={t("Storage")} description={t("Result of loading each data file at startup.")} />
            <ul className="divide-y divide-white/[0.055]">
              {s.storage.map(h => (
                <li key={h.file} className="px-6 py-2.5 text-[12px]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-fg">{h.file}</span>
                    <Badge
                      tone={
                        h.state === "ok" || h.state === "created" || h.state === "migrated"
                          ? "ok"
                          : h.state === "recovered"
                            ? "warn"
                            : "bad"
                      }
                    >
                      {t(STORAGE_STATES[h.state])}
                    </Badge>
                  </div>
                  <p className="mt-1 text-muted">{t(h.key, h.vars)}</p>
                  <p className="text-faint">{formatDateTime(h.at, locale)}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
