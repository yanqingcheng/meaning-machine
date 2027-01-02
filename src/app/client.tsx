"use client";
import { useState, useEffect, type ReactNode } from "react";
import { languages, ui, words } from "../domain/words";
import { locales, type SiteLocale, type Bundle, type Contributor, type Invite } from "../domain/model";
import { turnstileRoutes } from "../domain/policy";
import { Mark } from "./ui/Mark";
type Session = {
  local: boolean;
  mode: string;
  projectId: string;
  apiKey: string;
  siteKey: string;
  demo: string;
};
export type View = Bundle & { links: Record<string, string> };
export type PageData = {
  user: Contributor;
  bundles: View[];
  invites: Pick<Invite, "code" | "usesCount" | "maxUses" | "revoked">[];
};
let pending: Promise<Session> | undefined;
export function session() {
  return (pending ??= fetch("/api/session").then(async (r) => {
    if (!r.ok) throw Error("Session unavailable");
    return r.json() as Promise<Session>;
  }));
}
async function firebase() {
  const s = await session(),
    app = await import("firebase/app"),
    sdk = await import("firebase/auth");
  const auth = sdk.getAuth(
    app.getApps()[0] ??
      app.initializeApp({
        projectId: s.projectId,
        apiKey: s.apiKey,
        authDomain: s.projectId + ".firebaseapp.com",
      }),
  );
  await auth.authStateReady();
  return { auth, sdk };
}
export async function google(link: boolean) {
  const { auth, sdk } = await firebase();
  const provider = new sdk.GoogleAuthProvider();
  if (link && auth.currentUser) {
    try {
      await sdk.linkWithPopup(auth.currentUser, provider);
    } catch (error) {
      if ((error as { code?: string })?.code === "auth/credential-already-in-use")
        throw new Error("That Google account is already in use. Keep your private return link to access this collection.");
      throw error;
    }
  } else await sdk.signInWithPopup(auth, provider);
  await auth.currentUser?.getIdToken(true);
}
export async function reset() {
  if (!(await session()).local) {
    const { auth, sdk } = await firebase();
    await sdk.signOut(auth);
  }
  localStorage.removeItem("demo");
  localStorage.removeItem("page");
  try {
    sessionStorage.removeItem("mm_draft_v1");
  } catch {}
  location.assign("/");
}
export async function restore(token: string) {
  const s = await session(),
    result = await api<{ token: string }>("recover", { token });
  if (s.local) localStorage.setItem("demo", result.token);
  else {
    const { auth, sdk } = await firebase();
    await sdk.signInWithCustomToken(auth, result.token);
  }
  localStorage.setItem("page", "1");
  try {
    sessionStorage.removeItem("mm_draft_v1");
  } catch {}
  location.replace("/me");
}
export async function hasSession() {
  const s = await session();
  if (s.local) return !!localStorage.getItem("demo");
  return !!(await firebase()).auth.currentUser;
}
export async function currentUid(): Promise<string | null> {
  const s = await session();
  if (s.local) return (localStorage.getItem("demo") || "").split(".")[0] || null;
  return (await firebase()).auth.currentUser?.uid ?? null;
}
async function bearer(s: Session, start: boolean) {
  if (s.local) {
    const token = localStorage.getItem("demo") || s.demo;
    localStorage.setItem("demo", token);
    return token;
  }
  const { auth, sdk } = await firebase();
  const user = auth.currentUser ?? (start ? (await sdk.signInAnonymously(auth)).user : null);
  if (!user) throw Error("Sign in first");
  return user.getIdToken();
}
type Widget = {
  render: (
    node: HTMLElement,
    options: { sitekey: string; callback: (v: string) => void; "error-callback": () => void },
  ) => string;
  remove: (id: string) => void;
};
async function verify(sitekey: string) {
  const host = window as typeof window & { turnstile?: Widget };
  if (!host.turnstile)
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.onload = () => resolve();
      script.onerror = () => reject(Error("Verification unavailable"));
      document.head.appendChild(script);
    });
  const node = document.createElement("div");
  node.className = "challenge";
  document.body.appendChild(node);
  let id = "";
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(Error("Verification failed. Try again."));
      id = host.turnstile!.render(node, { sitekey, callback: resolve, "error-callback": fail });
      setTimeout(fail, 90000);
    });
  } finally {
    host.turnstile?.remove(id);
    node.remove();
  }
}
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(
  path: string,
  data?: unknown,
  method = data === undefined ? "GET" : "POST",
  key?: string,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (!["atlas/report", "recover", "atlas/snapshot", "landed"].includes(path)) {
    const s = await session();
    headers.Authorization = "Bearer " + (await bearer(s, path === "session" && method === "POST"));
    if (!s.local && turnstileRoutes.has(method.toUpperCase() + " " + path.split("?")[0]))
      headers["X-Turnstile-Token"] = await verify(s.siteKey);
  }
  if (key) headers["X-User-Gemini-Key"] = key;
  const res = await fetch("/api/" + path, {
    method,
    headers,
    body: data instanceof File ? data : JSON.stringify(data),
    cache: "no-store",
  });
  const result = await res.json();
  if (!res.ok) throw new RequestError(result.error || "Request failed", res.status);
  return result;
}
function resolveTaskLocale(lang?: SiteLocale): SiteLocale {
  if (lang && locales.includes(lang)) return lang;
  if (typeof document !== "undefined") {
    const docLang = document.documentElement.lang as SiteLocale;
    if (locales.includes(docLang)) return docLang;
  }
  return "en";
}
export function useTask(lang?: SiteLocale) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const resolvedLang = resolveTaskLocale(lang);
  async function run(fn: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : ui[resolveTaskLocale(lang)].common.retry);
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    error,
    clearError: () => setError(""),
    run,
    notice: (
      <div aria-live="polite">
        {busy && <p className="pending">{ui[resolvedLang].common.working}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    ),
  };
}
export function useLanguage() {
  const [lang, set] = useState<SiteLocale>("en");
  useEffect(() => {
    const saved = localStorage.getItem("language") as SiteLocale;
    if (locales.includes(saved)) set(saved);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return {
    lang,
    w: words[lang],
    u: ui[lang],
    picker: (
      <select
        aria-label={ui[lang].common.language}
        className="language"
        value={lang}
        onChange={(e) => {
          set(e.target.value as SiteLocale);
          localStorage.setItem("language", e.target.value);
        }}
      >
        {locales.map((k) => (
          <option key={k} value={k}>
            {languages[k]}
          </option>
        ))}
      </select>
    ),
  };
}
export function Header({ children, lang = "en" }: { children?: ReactNode; lang?: SiteLocale }) {
  const brand = ui[lang].common.brand;
  return (
    <header>
      <a href="/" className="brand" aria-label={brand}>
        <Mark size={28} />
        <span className="brandName">{brand}</span>
      </a>
      <nav>{children}</nav>
    </header>
  );
}
export function Footer({ lang = "en" }: { lang?: SiteLocale }) {
  const common = ui[lang].common;
  return (
    <footer>
      <a href="/about">{common.about}</a>
      <a href="/privacy">{common.privacy}</a>
      <a href="/terms">{common.terms}</a>
      <a href="/me">{words[lang].me}</a>
    </footer>
  );
}
