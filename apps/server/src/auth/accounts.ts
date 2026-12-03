import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { chatKey, type AvatarLook } from "@infinity/world";
import type { Store } from "../store.ts";

/**
 * Contas do escritório: quem foi convidado, quem já entrou, links de entrada e sessões.
 * Links e sessões ficam guardados só como hash: quem lê os arquivos do servidor não consegue entrar.
 * Nada de registro de horário de entrada ou de uso: presença, não vigilância.
 */

export type Role = "admin" | "member";

export interface User {
  email: string;
  name: string;
  role: Role;
  look?: AvatarLook;
  createdAt: number;
  /** Senha guardada só como scrypt ("scrypt$sal$hash"). Sem ela, a pessoa define no próximo acesso. */
  pw?: string;
}

export interface Invite {
  email: string;
  role: Role;
  by: string;
  at: number;
}

interface Session {
  email: string;
  exp: number;
}

const USERS = "auth/usuarios";
const INVITES = "auth/convites";
const SESSIONS = "auth/sessoes";
/** Links de primeiro acesso (só o hash), guardados em disco: sobrevivem a um deploy. */
const ACCESS = "auth/acessos";
/** Dono de cada nome (chave do nome → e-mail). */
const NAMES = "auth/nomes";

interface Access {
  email: string;
  exp: number;
}

/** Link do e-mail de login vale 15 minutos; o de primeiro acesso (convite, senha redefinida), 7 dias. Os dois servem uma vez só. */
export const LINK_MS = 15 * 60 * 1000;
export const INVITE_LINK_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_MS = Number(process.env.SESSION_DAYS ?? 30) * 24 * 60 * 60 * 1000;

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

export function cleanEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

const hash = (s: string) => createHash("sha256").update(s).digest("base64url");
const secret = () => randomBytes(32).toString("base64url");

export const MIN_PASSWORD = 8;

function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64url")}$${scryptSync(pw, salt, 64).toString("base64url")}`;
}

/** Senha de mentira: conta sem senha faz o mesmo scrypt, e o tempo da resposta não diz quem tem senha. */
const DUMMY_PW = hashPassword(randomBytes(12).toString("base64url"));

function samePassword(pw: string, stored: string): boolean {
  const [kind, salt, h] = stored.split("$");
  if (kind !== "scrypt" || !salt || !h) return false;
  const want = Buffer.from(h, "base64url");
  return timingSafeEqual(scryptSync(pw, Buffer.from(salt, "base64url"), want.length), want);
}

function listEnv(name: string): string[] {
  return (process.env[name] ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export class Accounts {
  /** Links de entrada pendentes (em memória: reiniciar o servidor invalida, o que é seguro). */
  private readonly links = new Map<string, { email: string; exp: number }>();

  constructor(private readonly store: Store) {}

  // ---- quem pode entrar ----

  private admins(): string[] {
    return listEnv("ADMIN_EMAILS");
  }

  /** Pode pedir link de entrada? (já tem conta, foi convidado, é admin ou é de um domínio liberado) */
  canEnter(email: string): boolean {
    if (this.user(email) || this.invites()[email] || this.admins().includes(email)) return true;
    const domain = email.split("@")[1] ?? "";
    return listEnv("ALLOWED_DOMAINS").includes(domain);
  }

  user(email: string): User | undefined {
    return this.users()[email];
  }

  users(): Record<string, User> {
    return this.store.get<Record<string, User>>(USERS, {});
  }

  invites(): Record<string, Invite> {
    return this.store.get<Record<string, Invite>>(INVITES, {});
  }

  /** Papel efetivo: admins da configuração sempre são admin. */
  roleOf(email: string): Role {
    if (this.admins().includes(email)) return "admin";
    return this.user(email)?.role ?? this.invites()[email]?.role ?? "member";
  }

  /** MEGAFONE_EMAILS preenchida restringe o megafone aos e-mails dela? */
  megafoneRestrito(): boolean {
    return listEnv("MEGAFONE_EMAILS").length > 0;
  }

  /** Pode usar o megafone: com MEGAFONE_EMAILS preenchida, só quem está nela (o papel não conta); vazia, todo admin. */
  canMegafone(email: string): boolean {
    const list = listEnv("MEGAFONE_EMAILS");
    return list.length > 0 ? list.includes(email) : this.roleOf(email) === "admin";
  }

  invite(email: string, by: string, role: Role = "member"): void {
    if (this.user(email)) return;
    this.store.set(INVITES, { ...this.invites(), [email]: { email, role, by, at: Date.now() } });
  }

  /** Tira a pessoa do escritório: apaga conta, convite e sessões. */
  remove(email: string): void {
    const users = { ...this.users() };
    delete users[email];
    this.store.set(USERS, users);
    const invites = { ...this.invites() };
    delete invites[email];
    this.store.set(INVITES, invites);
    const sessions = Object.fromEntries(Object.entries(this.sessions()).filter(([, s]) => s.email !== email));
    this.store.set(SESSIONS, sessions);
    this.store.set(ACCESS, Object.fromEntries(Object.entries(this.accesses()).filter(([, a]) => a.email !== email)));
  }

  /** Muda nome e visual. O nome já tem de estar livre para a pessoa (`nameFree`). */
  updateProfile(email: string, patch: { name?: string; look?: AvatarLook }): User | undefined {
    const u = this.user(email);
    if (!u) return undefined;
    const next = { ...u, ...patch };
    this.store.set(USERS, { ...this.users(), [email]: next });
    if (patch.name) this.claimName(email, patch.name);
    return next;
  }

  // ---- um nome, uma pessoa ----
  //
  // O chat (conversas diretas), os recados das mesas e a transcrição das reuniões identificam a
  // pessoa pelo nome. Até 03/12 qualquer um trocava o próprio nome para o de outra pessoa e passava
  // a ler as conversas dela e a falar em nome dela na ata. Agora cada nome tem dono: o nome que uma
  // conta usa (ou já usou) não serve para outra. Na subida, `claimNames` registra os nomes de hoje.

  private names(): Record<string, string> {
    return this.store.get<Record<string, string>>(NAMES, {});
  }

  /** O nome está livre para esta conta? (maiúsculas e espaços não contam: mesma chave do chat) */
  nameFree(email: string, name: string): boolean {
    const k = chatKey(name);
    if (!k) return false;
    const owner = this.names()[k];
    if (owner !== undefined) return owner === email;
    return !Object.values(this.users()).some((u) => u.email !== email && chatKey(u.name) === k);
  }

  private claimName(email: string, name: string): void {
    const k = chatKey(name);
    const all = this.names();
    if (k && all[k] === undefined) this.store.set(NAMES, { ...all, [k]: email });
  }

  /** Um nome livre parecido (`Ana Souza 2`), para quando o pedido coincide com o de outra pessoa. */
  private freeName(email: string, base: string): string {
    for (let i = 2; i < 100; i++) {
      const n = `${base.slice(0, 29)} ${i}`;
      if (this.nameFree(email, n)) return n;
    }
    return `${base.slice(0, 24)} ${randomBytes(3).toString("hex")}`;
  }

  /** Na subida: cada conta fica dona do nome que usa hoje (se dois coincidirem, a mais antiga; a outra ganha um número). */
  claimNames(): void {
    for (const u of Object.values(this.users()).sort((a, b) => a.createdAt - b.createdAt)) {
      const owner = this.names()[chatKey(u.name)];
      if (owner === undefined) this.claimName(u.email, u.name);
      else if (owner !== u.email) {
        const name = this.freeName(u.email, u.name);
        console.log(`[login] nome repetido entre duas contas: a mais nova passa a ser "${name}"`);
        this.updateProfile(u.email, { name });
      }
    }
  }

  // ---- links de entrada ----

  /** Cria um link de uso único. Devolve o segredo (vai no e-mail; aqui fica só o hash). */
  createLink(email: string, ms = LINK_MS): string {
    const now = Date.now();
    for (const [k, l] of this.links) if (l.exp < now) this.links.delete(k);
    const token = secret();
    this.links.set(hash(token), { email, exp: now + ms });
    return token;
  }

  /** Usa o link: devolve o e-mail se é válido (e o invalida). Cria a conta na primeira entrada. */
  consumeLink(token: string): string | null {
    const k = hash(token);
    const l = this.links.get(k);
    this.links.delete(k);
    if (!l || l.exp < Date.now() || !this.canEnter(l.email)) return null;
    this.ensureUser(l.email);
    return l.email;
  }

  /** Cria a conta se ainda não existe (o convite vira conta). */
  ensureUser(email: string, name?: string, role?: Role): User {
    const have = this.user(email);
    if (have) return have;
    const inv = this.invites()[email];
    const auto = email.split("@")[0]!.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 32);
    const wanted = name || auto;
    const u: User = { email, name: this.nameFree(email, wanted) ? wanted : this.freeName(email, wanted), role: role ?? inv?.role ?? "member", createdAt: Date.now() };
    this.store.set(USERS, { ...this.users(), [email]: u });
    this.claimName(email, u.name);
    const invites = { ...this.invites() };
    delete invites[email];
    this.store.set(INVITES, invites);
    return u;
  }

  // ---- senha ----

  hasPassword(email: string): boolean {
    return !!this.user(email)?.pw;
  }

  // ---- primeiro acesso ----
  //
  // Senha nova só com o link de primeiro acesso: o admin gera (convite, conta criada, senha
  // redefinida), copia e manda para a pessoa; com SMTP, o convite também vai por e-mail. Até 03/12
  // bastava saber o e-mail de uma conta sem senha para criar a senha dela e entrar no lugar dela.

  private accesses(): Record<string, Access> {
    return this.store.get<Record<string, Access>>(ACCESS, {});
  }

  /** Cria o link de primeiro acesso da pessoa (o anterior dela deixa de valer). Devolve o segredo. */
  createAccess(email: string, ms = INVITE_LINK_MS): string {
    const now = Date.now();
    const token = secret();
    const keep = Object.fromEntries(Object.entries(this.accesses()).filter(([, a]) => a.exp > now && a.email !== email));
    this.store.set(ACCESS, { ...keep, [hash(token)]: { email, exp: now + ms } });
    return token;
  }

  /** E-mail do link de primeiro acesso, se ainda vale (sem gastar o link). */
  accessEmail(token: string): string | null {
    if (!token) return null;
    const a = this.accesses()[hash(token)];
    if (!a || a.exp < Date.now() || !this.canEnter(a.email) || this.hasPassword(a.email)) return null;
    return a.email;
  }

  /** Cria a senha pelo link de primeiro acesso e gasta o link. Devolve o e-mail (ou null se o link não vale). */
  useAccess(token: string, pw: string): string | null {
    const email = this.accessEmail(token);
    if (!email) return null;
    const all = { ...this.accesses() };
    delete all[hash(token)];
    this.store.set(ACCESS, all);
    this.setPassword(email, pw);
    return email;
  }

  setPassword(email: string, pw: string): void {
    const u = this.ensureUser(email);
    this.store.set(USERS, { ...this.users(), [email]: { ...u, pw: hashPassword(pw) } });
  }

  /** Admin redefine: apaga a senha e as sessões; a pessoa cria outra pelo link de primeiro acesso. */
  clearPassword(email: string): void {
    const u = this.user(email);
    if (!u) return;
    const { pw: _, ...rest } = u;
    this.store.set(USERS, { ...this.users(), [email]: rest });
    this.store.set(SESSIONS, Object.fromEntries(Object.entries(this.sessions()).filter(([, s]) => s.email !== email)));
  }

  checkPassword(email: string, pw: string): boolean {
    const stored = this.user(email)?.pw;
    const same = samePassword(pw, stored ?? DUMMY_PW);
    return !!stored && same && this.canEnter(email);
  }

  // ---- sessões ----

  private sessions(): Record<string, Session> {
    return this.store.get<Record<string, Session>>(SESSIONS, {});
  }

  createSession(email: string): string {
    const now = Date.now();
    const id = secret();
    const live = Object.fromEntries(Object.entries(this.sessions()).filter(([, s]) => s.exp > now));
    this.store.set(SESSIONS, { ...live, [hash(id)]: { email, exp: now + SESSION_MS } });
    return id;
  }

  /** E-mail da sessão (ou null se não existe, expirou ou a pessoa foi removida). */
  sessionEmail(id: string | undefined): string | null {
    if (!id) return null;
    const s = this.sessions()[hash(id)];
    if (!s || s.exp < Date.now() || !this.user(s.email)) return null;
    return s.email;
  }

  endSession(id: string | undefined): void {
    if (!id) return;
    const sessions = { ...this.sessions() };
    delete sessions[hash(id)];
    this.store.set(SESSIONS, sessions);
  }
}
