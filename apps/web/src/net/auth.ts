import { create } from "zustand";
import type { AvatarLook } from "@infinity/world";
import { useApp } from "../state/store.ts";

/**
 * Conta da pessoa (login por convite com link mágico). Em desenvolvimento o servidor
 * avisa que o login está desligado e o app segue como antes (nome livre, atalho ?nome=).
 */

export interface Me {
  email: string;
  name: string;
  look: AvatarLook | null;
  role: "admin" | "member";
  /** Pode usar o megafone (MEGAFONE_EMAILS no servidor; sem ela, todo admin). */
  megafone?: boolean;
}

interface AuthState {
  status: "checking" | "off" | "anon" | "in";
  me: Me | null;
  /** O link usado expirou ou já tinha sido usado. */
  expired: boolean;
}

export const useAuth = create<AuthState>(() => ({ status: "checking", me: null, expired: false }));

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; data: T | null }> {
  try {
    const r = await fetch(`/api${path}`, { credentials: "same-origin", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    const data = (await r.json().catch(() => null)) as T | null;
    return { status: r.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

/** Descobre se o login está ligado e quem está entrando. */
/** Lido uma vez ao carregar (o efeito pode rodar duas vezes no StrictMode). */
const EXPIRED = new URLSearchParams(location.search).get("login") === "expirado";
if (EXPIRED) history.replaceState(null, "", location.pathname);

export async function loadAuth(): Promise<void> {
  const expired = EXPIRED;
  const cfg = await api<{ auth: boolean }>("/config");
  if (!cfg.data?.auth) {
    // Sem login (desenvolvimento): quem já entrou neste navegador volta direto, com o nome e a lente guardados.
    const app = useApp.getState();
    if (app.phase === "entry" && app.profile.name.trim()) app.enter();
    useAuth.setState({ status: "off", me: null, expired: false });
    return;
  }
  const me = await api<Me>("/me");
  if (me.status === 200 && me.data) {
    applyMe(me.data);
    useAuth.setState({ status: "in", me: me.data, expired: false });
  } else {
    useAuth.setState({ status: "anon", me: null, expired });
  }
}

/**
 * Nome e visual salvos na conta passam a valer no app. Conta com visual já criou o avatar:
 * entra direto, com o nome da conta e a última lente deste dispositivo. Sem visual, é a primeira entrada.
 */
function applyMe(me: Me): void {
  const app = useApp.getState();
  app.setProfile(me.look ? { name: me.name, look: me.look } : { name: me.name });
  if (me.look) app.enter();
}

export type LinkResult = "sent" | "invalid" | "limit" | "offline";

export async function requestLink(email: string): Promise<LinkResult> {
  const r = await api("/auth/link", { method: "POST", body: JSON.stringify({ email }) });
  if (r.status === 200) return "sent";
  if (r.status === 400) return "invalid";
  if (r.status === 429) return "limit";
  return "offline";
}

export type PasswordResult = "in" | "short" | "mismatch" | "wrong" | "expired" | "invalid" | "limit" | "offline";

/** Entra com e-mail e senha. Quem ainda não tem senha cria a sua pelo link de primeiro acesso. */
export async function loginWithPassword(email: string, password: string): Promise<PasswordResult> {
  const r = await api<{ error?: string }>("/auth/senha", { method: "POST", body: JSON.stringify({ email, password }) });
  if (r.status === 200) {
    await loadAuth();
    return "in";
  }
  if (r.status === 401) return "wrong";
  if (r.status === 429) return "limit";
  if (r.status === 400) return "invalid";
  return "offline";
}

/** Link de primeiro acesso (`/?acesso=…`), lido uma vez ao carregar e tirado da barra de endereço. */
export const ACCESS_TOKEN = new URLSearchParams(location.search).get("acesso");
if (ACCESS_TOKEN) history.replaceState(null, "", location.pathname);

/** De quem é o link de primeiro acesso (null: expirou, já foi usado ou não existe). */
export async function accessEmail(token: string): Promise<string | null | "offline"> {
  const r = await api<{ email?: string }>(`/auth/acesso?t=${encodeURIComponent(token)}`);
  if (r.status === 200 && r.data?.email) return r.data.email;
  return r.status === 0 ? "offline" : null;
}

/** Cria a senha pelo link de primeiro acesso e entra. */
export async function createPassword(token: string, password: string, confirm: string): Promise<PasswordResult> {
  const r = await api<{ error?: string }>("/auth/acesso", { method: "POST", body: JSON.stringify({ t: token, password, confirm }) });
  if (r.status === 200) {
    await loadAuth();
    return "in";
  }
  if (r.status === 410) return "expired";
  if (r.status === 429) return "limit";
  if (r.status === 400) return r.data?.error === "confirmacao" ? "mismatch" : "short";
  return "offline";
}

/** Guarda nome e visual na conta (ao entrar no escritório). "taken": o nome é de outra pessoa. */
export async function saveProfile(name: string, look: AvatarLook): Promise<"ok" | "taken"> {
  if (useAuth.getState().status !== "in") return "ok";
  const r = await api<Me>("/me", { method: "PATCH", body: JSON.stringify({ name, look }) });
  if (r.status === 200 && r.data) useAuth.setState({ me: r.data });
  else if (r.status === 401) useAuth.setState({ status: "anon", me: null });
  else if (r.status === 409) return "taken";
  return "ok";
}

export async function logout(): Promise<void> {
  await api("/auth/sair", { method: "POST" });
  useApp.getState().leave();
  useAuth.setState({ status: "anon", me: null, expired: false });
}

/** A conexão foi recusada ou a pessoa foi removida: confere a sessão e volta ao login se precisar. */
export async function recheckSession(): Promise<boolean> {
  if (useAuth.getState().status !== "in") return true;
  const me = await api<Me>("/me");
  if (me.status === 401) {
    useApp.getState().leave();
    useAuth.setState({ status: "anon", me: null, expired: false });
    return false;
  }
  return true;
}

// ---- administração ----

export interface People {
  users: { email: string; name: string; role: "admin" | "member"; password: boolean }[];
  invites: { email: string; role: "admin" | "member"; at: number }[];
  mail: boolean;
}

export async function listPeople(): Promise<People | null> {
  return (await api<People>("/admin/pessoas")).data;
}

/** Link de primeiro acesso que o admin manda para a pessoa (vale 7 dias, uma vez só). */
export interface AccessLink {
  email: string;
  link: string;
}

export async function invite(emails: string[], role: "admin" | "member"): Promise<AccessLink[]> {
  const r = await api<{ links?: AccessLink[] }>("/admin/convites", { method: "POST", body: JSON.stringify({ emails, role }) });
  return r.data?.links ?? [];
}

export async function removePerson(email: string): Promise<boolean> {
  return (await api(`/admin/pessoas/${encodeURIComponent(email)}`, { method: "DELETE" })).status === 200;
}

/** Cria a conta direto; devolve o link de primeiro acesso para mandar à pessoa. */
export async function createUser(email: string, name: string, role: "admin" | "member"): Promise<{ link: string } | "exists" | "name" | "invalid"> {
  const r = await api<{ link?: string; error?: string }>("/admin/usuarios", { method: "POST", body: JSON.stringify({ email, name, role }) });
  if (r.status === 200 && r.data?.link) return { link: r.data.link };
  if (r.status === 409) return r.data?.error === "nome" ? "name" : "exists";
  return "invalid";
}

/** Apaga a senha da pessoa (se tiver), encerra as sessões dela e devolve um link de primeiro acesso novo. */
export async function resetPassword(email: string): Promise<string | null> {
  const r = await api<{ link?: string }>(`/admin/pessoas/${encodeURIComponent(email)}/senha`, { method: "POST" });
  return r.status === 200 && r.data?.link ? r.data.link : null;
}
