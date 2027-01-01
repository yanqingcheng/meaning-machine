import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config, ensure, identity, local, store, type Tx } from "../store";
import { track, webhookReady } from "../telemetry";
import type { Invite, SiteLocale } from "../../domain/model";
export const random = () => randomBytes(24).toString("hex");
const state = globalThis as typeof globalThis & { mmSalt?: string };
function secret() {
  const s = local ? (state.mmSalt ??= random()) : process.env.TOKEN_SECRET;
  ensure(s && s.length >= 32, "Server configuration", 503);
  return s;
}
export const sign = (value: string) => createHmac("sha256", secret()).update(value).digest("hex");
export function matches(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
const hash = (uid: string, token: string) =>
  createHash("sha256")
    .update(secret() + ":" + uid + ":" + token)
    .digest("hex");
export type User = { uid: string; google: boolean; admin: boolean };
export async function authenticate(r: Request): Promise<User> {
  const token = r.headers.get("authorization")?.replace(/^Bearer /, "");
  ensure(token, "Sign in first", 401);
  if (local) {
    const [uid, mac] = token.split(".");
    ensure(mac && matches(sign("demo:" + uid), mac), "Session expired", 401);
    return { uid, google: false, admin: true };
  }
  const claims = await identity()
    .verifyIdToken(token, true)
    .catch(() => null);
  ensure(claims, "Sign in first", 401);
  const google =
    claims.firebase.sign_in_provider === "google.com" ||
    !!claims.firebase.identities["google.com"]?.length;
  return {
    uid: claims.uid,
    google,
    admin: claims.firebase.sign_in_provider === "google.com" && claims.uid === process.env.ADMIN_UID,
  };
}
export const demoToken = (uid = random()) => uid + "." + sign("demo:" + uid);
export async function issue(uid: string) {
  const token = uid + "." + random();
  await store.atomic(async (tx) => {
    const u = await tx.get("contributors", uid);
    ensure(u && u.authKind === "anonymous");
    tx.put("contributors", uid, { ...u, recoveryTokenHash: hash(uid, token) });
  });
  return token;
}
export async function recover(token: string) {
  const uid = token.split(".")[0];
  const u = await store.atomic((tx) => tx.get("contributors", uid));
  ensure(
    u?.authKind === "anonymous" &&
      u.recoveryTokenHash &&
      uid !== process.env.ADMIN_UID &&
      matches(hash(uid, token), u.recoveryTokenHash),
    "Invalid return link",
    401,
  );
  return local ? demoToken(uid) : identity().createCustomToken(uid);
}
export async function challenge(r: Request) {
  if (local) return;
  const response = r.headers.get("x-turnstile-token"),
    secret = process.env.TURNSTILE_SECRET;
  const hosts = process.env.APP_HOSTNAMES?.split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  ensure(hosts?.length, "Configure the public Turnstile hostnames", 503);
  ensure(response && secret, "Verification required", 403);
  const check = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ response, secret }),
    signal: AbortSignal.timeout(7000),
  });
  const data = await check.json();
  ensure(
    check.ok &&
      data.success === true &&
      typeof data.hostname === "string" &&
      hosts.includes(data.hostname.toLowerCase()),
    "Verification failed",
    403,
  );
}
export async function notify(event: string, id: string) {
  const url = process.env.REVIEW_WEBHOOK_URL,
    key = process.env.REVIEW_WEBHOOK_SECRET;
  if (!webhookReady() || !url || !key) return;
  const body = JSON.stringify({ event, id, at: Date.now() });
  const signature = createHmac("sha256", key).update(body).digest("hex");
  const response = await fetch(url, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/json", "X-MM-Signature": signature },
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  }).catch(() => null);
  if (!response?.ok) await track(["error:webhook"]).catch(() => {});
}
export async function recordFailure(kind: "paint" | "screening" | "server", usd = 0) {
  const event = "error:" + kind;
  // Telemetry must not mask the original error or include request data.
  const counts = await track([event], usd).catch(() => null);
  if (counts && [1, 10, 100].includes(counts[event])) await notify(event, String(counts[event]));
}
export function invite(uid: string): Invite {
  return {
    code: random().slice(0, 14),
    createdByUid: uid,
    maxUses: 1,
    usesCount: 0,
    usedByUids: [],
    revoked: false,
    createdAt: Date.now(),
  };
}
export async function start(user: User, code: string, lang: SiteLocale, source: string) {
  const { uid, google } = user;
  return store.atomic(async (tx) => {
    const u = await tx.get("contributors", uid);
    if (u) {
      if (google) {
        delete u.recoveryTokenHash;
        u.authKind = "google";
      }
      tx.put("contributors", uid, { ...u, lastActiveAt: Date.now(), preferredLanguage: lang });
      return false;
    }
    const cfg = await config(tx);
    ensure(!cfg.contributionsPaused, "Contributions are paused");
    const candidate = /^[a-zA-Z0-9_-]{1,100}$/.test(code) ? await tx.get("invites", code) : null;
    const ticket =
      candidate && !candidate.revoked && candidate.usesCount < candidate.maxUses ? candidate : null;
    if (cfg.launchMode === "invite_only") ensure(ticket, "A valid invite is needed", 403);
    const invitedByUid = ticket?.createdByUid ?? null;
    const referrerSource = ticket ? "invite" : source === "invite" ? "direct" : source;
    if (ticket)
      tx.put("invites", code, {
        ...ticket,
        usesCount: ticket.usesCount + 1,
        usedByUids: [...ticket.usedByUids, uid],
      });
    for (let i = 0; i < cfg.invitesPerContributor; i++) {
      const t = invite(uid);
      tx.put("invites", t.code, t);
    }
    tx.put("contributors", uid, {
      uid,
      publicGroupId: random(),
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
      preferredLanguage: lang,
      ageConfirmed18Plus: true,
      authKind: google ? "google" : "anonymous",
      defaultPublicAttribution: null,
      invitedByCode: ticket?.code ?? null,
      invitedByUid,
      referrerSource,
      stats: { entriesCount: 0, cardsGeneratedCount: 0, spriteSheetsGeneratedCount: 0 },
    });
    return { invitedByUid, referrerSource };
  });
}
export async function requireAccount(tx: Tx, uid: string) {
  const u = await tx.get("contributors", uid);
  ensure(u?.ageConfirmed18Plus, "Start your contribution first", 403);
  return u;
}
