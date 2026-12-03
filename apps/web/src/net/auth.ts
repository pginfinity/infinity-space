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

export type PasswordResult = "in" | "first" | "short" | "mismatch" | "wrong" | "invalid" | "limit" | "offline";

/** Entra com e-mail e senha. Sem senha ainda, o servidor pede a confirmação (primeiro acesso) e cria. */
export async function loginWithPassword(email: string, password: string, confirm?: string): Promise<PasswordResult> {
  const r = await api<{ error?: string }>("/auth/senha", { method: "POST", body: JSON.stringify({ email, password, confirm }) });
  if (r.status === 200) {
    await loadAuth();
    return "in";
  }
  if (r.status === 409) return "first";
  if (r.status === 401) return "wrong";
  if (r.status === 429) return "limit";
  if (r.status === 400) return r.data?.error === "senha-curta" ? "short" : r.data?.error === "confirmacao" ? "mismatch" : "invalid";
  return "offline";
}

/** Guarda nome e visual na conta (ao entrar no escritório). */
export async function saveProfile(name: string, look: AvatarLook): Promise<void> {
  if (useAuth.getState().status !== "in") return;
  const r = await api<Me>("/me", { method: "PATCH", body: JSON.stringify({ name, look }) });
  if (r.status === 200 && r.data) useAuth.setState({ me: r.data });
  else if (r.status === 401) useAuth.setState({ status: "anon", me: null });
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

export async function invite(emails: string[], role: "admin" | "member"): Promise<string[]> {
  const r = await api<{ invited: string[] }>("/admin/convites", { method: "POST", body: JSON.stringify({ emails, role }) });
  return r.data?.invited ?? [];
}

export async function removePerson(email: string): Promise<boolean> {
  return (await api(`/admin/pessoas/${encodeURIComponent(email)}`, { method: "DELETE" })).status === 200;
}

/** Cria a conta direto; a pessoa define a senha no primeiro acesso. */
export async function createUser(email: string, name: string, role: "admin" | "member"): Promise<"ok" | "exists" | "invalid"> {
  const r = await api("/admin/usuarios", { method: "POST", body: JSON.stringify({ email, name, role }) });
  return r.status === 200 ? "ok" : r.status === 409 ? "exists" : "invalid";
}

/** Apaga a senha da pessoa e encerra as sessões dela; ela cria outra no próximo acesso. */
export async function resetPassword(email: string): Promise<boolean> {
  return (await api(`/admin/pessoas/${encodeURIComponent(email)}/senha`, { method: "POST" })).status === 200;
}
