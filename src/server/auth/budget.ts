import { config, ensure, store, type Tx } from "../store";
import { notify, sign } from ".";
import { today, track } from "../telemetry";
export type Cost = "card" | "sheet" | "interview";

export async function limit(r: Request, uid?: string) {
  const ip = r.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  const window = Math.floor(Date.now() / 60000);
  await store.atomic(async (tx) => {
    const ids = [sign("ip:" + ip + window), ...(uid ? [sign("uid:" + uid + window)] : [])];
    const rows = await Promise.all(ids.map((id) => tx.get("usage_daily", id)));
    ids.forEach((id, i) => {
      const count = (rows[i]?.count ?? 0) + 1;
      ensure(count <= (i ? 45 : 150), "Please slow down", 429);
      tx.put("usage_daily", id, { id, count });
    });
  });
}
export async function reserve(tx: Tx, kind: Cost, day: string, refund = false) {
  const cfg = await config(tx);
  ensure(refund || !cfg.generationPaused, "Generation is paused");
  const max = {
    card: cfg.dailyCardBudget,
    sheet: cfg.dailySpriteSheetBudget,
    interview: cfg.dailyInterviewBudget,
  }[kind];
  const id = day + "-" + kind,
    old = (await tx.get("usage_daily", id))?.count ?? 0;
  if (!refund && old >= max) return false;
  const count = Math.max(0, old + (refund ? -1 : 1));
  tx.put("usage_daily", id, { id, count });
  return { count, max };
}
export async function spend(
  kind: Cost,
  usage: { count: number; max: number },
  usd: number,
  day: string,
) {
  await track(["calls:" + kind], usd, day);
  for (const pct of [50, 80, 100])
    if (usage.count === Math.ceil((usage.max * pct) / 100)) await notify("budget:" + kind, String(pct));
}
export async function textAllowance() {
  const day = today(),
    usage = await store.atomic((tx) => reserve(tx, "interview", day));
  ensure(usage, "Daily interview budget reached", 429);
  await spend("interview", usage, 0.003, day);
}
