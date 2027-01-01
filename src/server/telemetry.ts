import { config, local, store } from "./store";
import type { AdminTelemetry } from "../domain/model";
import { googleGateAvailable } from "../domain/policy";

export const today = () => new Date().toISOString().slice(0, 10);

export async function track(events: string[], usd = 0, day = today(), tokens = 0) {
  return store.atomic(async (tx) => {
    const row = (await tx.get("telemetry_daily", day)) ?? {
      day,

      counts: {} as Record<string, number>,
      estimatedUsd: 0,
    };
    for (const k of events) row.counts[k] = (row.counts[k] ?? 0) + 1;
    if (tokens) row.counts.tokens = (row.counts.tokens ?? 0) + tokens;
    row.estimatedUsd += usd;
    tx.put("telemetry_daily", day, { ...row, updatedAt: Date.now() });
    return row.counts;
  });
}
export function webhookReady() {
  const url = process.env.REVIEW_WEBHOOK_URL;
  return !local && !!process.env.REVIEW_WEBHOOK_SECRET?.trim() &&
    !!url && URL.canParse(url) && new URL(url).protocol === "https:";
}

function amount(raw: string | undefined) {
  if (!raw?.trim()) return;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

export async function telemetry(): Promise<AdminTelemetry> {
  const day = today();
  const [settings, days, usage, pending_screening, pending_review, held, reports] = await Promise.all([
    config(store),
    store.list("telemetry_daily"),
    Promise.all(["card", "sheet", "interview"].map((k) => store.get("usage_daily", day + "-" + k))),
    store.count("contributions", "phase", "pending_screening"),
    store.count("contributions", "phase", "pending_review"),
    store.count("contributions", "phase", "held"),
    store.count("abuse_reports", "status", "open"),
  ]);
  const asOf = process.env.SHARED_CREDIT_AS_OF;
  return {
    config: settings,
    googleGateAvailable: googleGateAvailable(),
    day,
    days: days.sort((a, b) => a.day.localeCompare(b.day)),
    usage,
    fetchedAt: Date.now(),
    webhookReady: webhookReady(),
    queue: { pending_screening, pending_review, held, reports },
    monthlyGeminiGbp: amount(process.env.MONTHLY_GEMINI_GBP),
    projectAlertGbp: amount(process.env.PROJECT_ALERT_GBP),
    sharedCreditGbp: amount(process.env.SHARED_CREDIT_GBP),
    gbpPerUsd: amount(process.env.GBP_PER_USD) || undefined,
    sharedCreditAsOf: asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) &&
      Number.isFinite(Date.parse(asOf)) && new Date(asOf).toISOString().startsWith(asOf)
      ? asOf : undefined,
  };
}
