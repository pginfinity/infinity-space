import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Store } from "../store.ts";
import { Accounts } from "./accounts.ts";
import { authRoutes, sessionIdFromCookie } from "./routes.ts";
import { outbox } from "./mail.ts";

process.env.ADMIN_EMAILS = "admin@empresa.com";
delete process.env.SMTP_URL;
delete process.env.SMTP_HOST;

const ORIGIN = { Origin: "http://localhost:5173", "Content-Type": "application/json" };

function setup() {
  const store = new Store(mkdtempSync(join(tmpdir(), "infinity-auth-")));
  const accounts = new Accounts(store);
  const removed: string[] = [];
  const app = authRoutes(accounts, { removed: (e) => removed.push(e) });
  return { app, accounts, removed };
}

type App = ReturnType<typeof setup>["app"];

const post = (app: App, path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: "POST", headers: { ...ORIGIN, ...headers }, body: JSON.stringify(body) });

/** Pede o link, pega o token do último e-mail e entra; devolve o cookie da sessão. */
async function login(app: App, email: string): Promise<string> {
  outbox.length = 0;
  const r = await post(app, "/auth/link", { email });
  expect(r.status).toBe(200);
  const mail = outbox.at(-1);
  expect(mail?.to).toBe(email);
  return enterWith(app, tokenOf(mail!.text));
}

/** Convida e cria a senha pelo link de primeiro acesso; devolve o cookie da sessão. */
async function inviteAndEnter(app: App, admin: string, email: string): Promise<string> {
  const r = await post(app, "/admin/convites", { emails: [email] }, { Cookie: admin });
  const { links } = (await r.json()) as { links: { link: string }[] };
  return createPassword(app, links[0]!.link, `senha-de-${email}`);
}

async function createPassword(app: App, link: string, password: string): Promise<string> {
  const t = new URL(link).searchParams.get("acesso")!;
  const r = await post(app, "/auth/acesso", { t, password, confirm: password });
  expect(r.status).toBe(200);
  return r.headers.get("set-cookie")!.split(";")[0]!;
}

function tokenOf(text: string): string {
  return /[?&]t=([\w-]+)/.exec(text)![1]!;
}

async function enterWith(app: App, token: string): Promise<string> {
  const r = await app.request(`/auth/entrar?t=${token}`);
  expect(r.status).toBe(302);
  expect(r.headers.get("location")).toBe("/");
  const cookie = r.headers.get("set-cookie")!;
  expect(cookie).toMatch(/HttpOnly/i);
  return cookie.split(";")[0]!;
}

describe("login por convite", () => {
  beforeEach(() => {
    outbox.length = 0;
  });

  it("e-mail sem convite recebe a mesma resposta, mas nenhum e-mail sai", async () => {
    const { app } = setup();
    const r = await post(app, "/auth/link", { email: "estranho@fora.com" });
    expect(r.status).toBe(200);
    expect(outbox.length).toBe(0);
  });

  it("admin entra pelo link, que só funciona uma vez", async () => {
    const { app } = setup();
    await post(app, "/auth/link", { email: "Admin@Empresa.com " });
    const token = tokenOf(outbox.at(-1)!.text);
    const cookie = await enterWith(app, token);
    const me = await app.request("/me", { headers: { Cookie: cookie } });
    expect(await me.json()).toMatchObject({ email: "admin@empresa.com", role: "admin" });
    const again = await app.request(`/auth/entrar?t=${token}`);
    expect(again.headers.get("location")).toBe("/?login=expirado");
  });

  it("convite: o admin recebe o link de primeiro acesso, e a pessoa cria a senha e vira membro", async () => {
    const { app } = setup();
    const admin = await login(app, "admin@empresa.com");
    outbox.length = 0;
    const inv = await post(app, "/admin/convites", { emails: ["bruno.lima@empresa.com", "invalido"] }, { Cookie: admin });
    const body = (await inv.json()) as { invited: string[]; links: { email: string; link: string }[] };
    expect(body.invited).toEqual(["bruno.lima@empresa.com"]);
    expect(body.links).toEqual([{ email: "bruno.lima@empresa.com", link: expect.stringMatching(/\/\?acesso=[\w-]{40,}$/) }]);
    // Sem SMTP, o link não vai para o log nem para e-mail nenhum: só para o admin.
    expect(outbox.length).toBe(0);
    const bruno = await createPassword(app, body.links[0]!.link, "senha-do-bruno");
    const me = await (await app.request("/me", { headers: { Cookie: bruno } })).json();
    expect(me).toMatchObject({ email: "bruno.lima@empresa.com", name: "Bruno Lima", role: "member" });
    // Membro não administra.
    expect((await app.request("/admin/pessoas", { headers: { Cookie: bruno } })).status).toBe(403);
    const list = (await (await app.request("/admin/pessoas", { headers: { Cookie: admin } })).json()) as { users: { email: string }[] };
    expect(list.users.map((u) => u.email).sort()).toEqual(["admin@empresa.com", "bruno.lima@empresa.com"]);
  });

  it("megafone: sem MEGAFONE_EMAILS, todo admin; com ela, só quem está na lista", async () => {
    const { app } = setup();
    const admin = await login(app, "admin@empresa.com");
    const bruno = await inviteAndEnter(app, admin, "bruno.lima@empresa.com");
    const flag = async (cookie: string) => ((await (await app.request("/me", { headers: { Cookie: cookie } })).json()) as { megafone: boolean }).megafone;
    expect(await flag(admin)).toBe(true);
    expect(await flag(bruno)).toBe(false);
    process.env.MEGAFONE_EMAILS = "Bruno.Lima@empresa.com, outra@empresa.com";
    try {
      expect(await flag(admin)).toBe(false);
      expect(await flag(bruno)).toBe(true);
    } finally {
      delete process.env.MEGAFONE_EMAILS;
    }
  });

  it("perfil: nome e visual são limpos e salvos na conta", async () => {
    const { app } = setup();
    const admin = await login(app, "admin@empresa.com");
    const r = await app.request("/me", { method: "PATCH", headers: { ...ORIGIN, Cookie: admin }, body: JSON.stringify({ name: "  Ana\u0007 Souza ", look: { skin: "#FFDDCC", hair: 999, topColor: "vermelho" } }) });
    const me = (await r.json()) as { name: string; look: { skin: string; hair: number } };
    expect(me.name).toBe("Ana Souza");
    expect(me.look.skin).toBe("#FFDDCC");
    expect(me.look.hair).not.toBe(999);
  });

  it("remover a pessoa derruba a sessão dela", async () => {
    const { app, removed } = setup();
    const admin = await login(app, "admin@empresa.com");
    const caio = await inviteAndEnter(app, admin, "caio@empresa.com");
    const del = await app.request("/admin/pessoas/caio%40empresa.com", { method: "DELETE", headers: { ...ORIGIN, Cookie: admin } });
    expect(del.status).toBe(200);
    expect(removed).toEqual(["caio@empresa.com"]);
    expect((await app.request("/me", { headers: { Cookie: caio } })).status).toBe(401);
  });

  it("pedidos de outra origem são recusados", async () => {
    const { app } = setup();
    const r = await app.request("/auth/link", { method: "POST", headers: { Origin: "https://malicioso.example", "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@empresa.com" }) });
    expect(r.status).toBe(403);
  });

  it("limita pedidos de link repetidos", async () => {
    const { app } = setup();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await post(app, "/auth/link", { email: "admin@empresa.com" })).status);
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes[5]).toBe(429);
  });

  it("sair encerra a sessão", async () => {
    const { app } = setup();
    const admin = await login(app, "admin@empresa.com");
    await app.request("/auth/sair", { method: "POST", headers: { ...ORIGIN, Cookie: admin } });
    expect((await app.request("/me", { headers: { Cookie: admin } })).status).toBe(401);
  });
});

describe("login com senha", () => {
  const senha = (app: App, body: unknown) => post(app, "/auth/senha", body);

  it("conta sem senha não ganha senha de quem só sabe o e-mail (a falha de até 03/12)", async () => {
    const { app, accounts } = setup();
    accounts.ensureUser("dani@empresa.com", "Dani Souza");
    for (const email of ["dani@empresa.com", "admin@empresa.com", "estranho@fora.com"]) {
      // Igual a senha errada, com ou sem confirmação: nem revela quem existe.
      const r = await senha(app, { email, password: "tomar-conta-1", confirm: "tomar-conta-1" });
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "senha" });
    }
    expect(accounts.hasPassword("dani@empresa.com")).toBe(false);
  });

  it("primeiro acesso: o link mostra o e-mail, cria a senha uma vez só e depois vale a senha", async () => {
    const { app, accounts } = setup();
    const admin = await login(app, "admin@empresa.com");
    const r = await post(app, "/admin/usuarios", { email: "dani@empresa.com", name: "Dani Souza" }, { Cookie: admin });
    const { link } = (await r.json()) as { link: string };
    const t = new URL(link).searchParams.get("acesso")!;
    expect(await (await app.request(`/auth/acesso?t=${t}`)).json()).toEqual({ email: "dani@empresa.com" });
    expect((await app.request("/auth/acesso?t=inventado")).status).toBe(410);
    const acesso = (body: unknown) => post(app, "/auth/acesso", body);
    expect((await acesso({ t, password: "curta", confirm: "curta" })).status).toBe(400);
    expect((await acesso({ t, password: "senha-da-dani", confirm: "outra-coisa" })).status).toBe(400);
    const ok = await acesso({ t, password: "senha-da-dani", confirm: "senha-da-dani" });
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get("set-cookie")!.split(";")[0]!;
    expect(await (await app.request("/me", { headers: { Cookie: cookie } })).json()).toMatchObject({ email: "dani@empresa.com", name: "Dani Souza" });
    expect(JSON.stringify(accounts.user("dani@empresa.com"))).not.toContain("senha-da-dani");
    // O link foi gasto.
    expect((await acesso({ t, password: "tomar-conta-1", confirm: "tomar-conta-1" })).status).toBe(410);
    expect((await app.request(`/auth/acesso?t=${t}`)).status).toBe(410);
    expect((await senha(app, { email: "dani@empresa.com", password: "errada-000" })).status).toBe(401);
    expect((await senha(app, { email: "Dani@Empresa.com", password: "senha-da-dani" })).status).toBe(200);
  });

  it("o link de primeiro acesso sobrevive a reiniciar o servidor (fica em disco, só o hash)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "infinity-auth-"));
    const a1 = new Accounts(new Store(dir));
    a1.ensureUser("dani@empresa.com");
    const t = a1.createAccess("dani@empresa.com");
    const s1 = new Store(dir);
    // Grava como no desligamento.
    (a1 as unknown as { store: Store }).store.flush();
    const a2 = new Accounts(s1);
    expect(a2.accessEmail(t)).toBe("dani@empresa.com");
    expect(JSON.stringify(s1.get("auth/acessos", {}))).not.toContain(t);
  });

  it("admin cria usuário, redefine a senha (link novo) e só admin gerencia", async () => {
    const { app, removed } = setup();
    const admin = await login(app, "admin@empresa.com");
    const criar = (body: unknown, cookie = admin) => post(app, "/admin/usuarios", body, { Cookie: cookie });
    const c1 = await criar({ email: "dani@empresa.com", name: "Dani Souza", role: "member" });
    expect(c1.status).toBe(200);
    const { link } = (await c1.json()) as { link: string };
    expect((await criar({ email: "dani@empresa.com" })).status).toBe(409);
    const list = (await (await app.request("/admin/pessoas", { headers: { Cookie: admin } })).json()) as { users: { email: string; name: string; password: boolean }[] };
    expect(list.users.find((u) => u.email === "dani@empresa.com")).toMatchObject({ name: "Dani Souza", password: false });

    const dani = await createPassword(app, link, "senha-da-dani");
    expect((await criar({ email: "outro@empresa.com" }, dani)).status).toBe(403);
    expect((await post(app, "/admin/pessoas/dani%40empresa.com/senha", {}, { Cookie: dani })).status).toBe(403);

    const reset = await post(app, "/admin/pessoas/dani%40empresa.com/senha", {}, { Cookie: admin });
    expect(reset.status).toBe(200);
    expect(removed).toContain("dani@empresa.com");
    expect((await app.request("/me", { headers: { Cookie: dani } })).status).toBe(401);
    // A senha antiga não vale mais e ninguém cria outra sem o link novo.
    expect((await senha(app, { email: "dani@empresa.com", password: "senha-da-dani" })).status).toBe(401);
    expect((await senha(app, { email: "dani@empresa.com", password: "tomar-conta-1", confirm: "tomar-conta-1" })).status).toBe(401);
    await createPassword(app, ((await reset.json()) as { link: string }).link, "outra-da-dani");
    expect((await senha(app, { email: "dani@empresa.com", password: "outra-da-dani" })).status).toBe(200);
  });

  it("gerar o link de novo invalida o anterior; remover a pessoa invalida o dela", async () => {
    const { accounts } = setup();
    accounts.ensureUser("dani@empresa.com");
    const t1 = accounts.createAccess("dani@empresa.com");
    const t2 = accounts.createAccess("dani@empresa.com");
    expect(accounts.accessEmail(t1)).toBeNull();
    expect(accounts.accessEmail(t2)).toBe("dani@empresa.com");
    accounts.remove("dani@empresa.com");
    expect(accounts.accessEmail(t2)).toBeNull();
  });

  it("limita tentativas de senha", async () => {
    const { app, accounts } = setup();
    accounts.ensureUser("admin@empresa.com");
    accounts.setPassword("admin@empresa.com", "segredo-123");
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await senha(app, { email: "admin@empresa.com", password: `errada-${i}xx` })).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });

  it("cookie malformado vale como sem sessão (não derruba o servidor)", () => {
    expect(sessionIdFromCookie("is_sessao=%")).toBeUndefined();
    expect(sessionIdFromCookie("outro=%; is_sessao=abc%2Fd")).toBe("abc/d");
  });
});

describe("um nome, uma pessoa", () => {
  const patchMe = (app: App, cookie: string, body: unknown) => app.request("/me", { method: "PATCH", headers: { ...ORIGIN, Cookie: cookie }, body: JSON.stringify(body) });

  it("ninguém usa o nome de outra pessoa, nem um que ela já usou", async () => {
    const { app } = setup();
    const admin = await login(app, "admin@empresa.com");
    const ana = await inviteAndEnter(app, admin, "ana@empresa.com");
    const bob = await inviteAndEnter(app, admin, "bob@empresa.com");
    expect((await patchMe(app, ana, { name: "Ana Souza" })).status).toBe(200);
    // Maiúsculas e espaços não contam (mesma chave do chat).
    for (const name of ["Ana Souza", " ana   souza ", "ANA SOUZA"]) {
      const r = await patchMe(app, bob, { name, look: { skin: "#FFDDCC" } });
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "nome" });
    }
    expect(((await (await app.request("/me", { headers: { Cookie: bob } })).json()) as { name: string }).name).toBe("Bob");
    // A própria pessoa repete o nome dela à vontade.
    expect((await patchMe(app, ana, { name: "ana souza" })).status).toBe(200);
    // Ana troca de nome: o antigo continua dela (as conversas antigas estão nele).
    expect((await patchMe(app, ana, { name: "Ana S." })).status).toBe(200);
    expect((await patchMe(app, bob, { name: "Ana Souza" })).status).toBe(409);
    expect((await patchMe(app, ana, { name: "Ana Souza" })).status).toBe(200);
    // Admin também não cria conta com o nome de alguém.
    expect((await post(app, "/admin/usuarios", { email: "carla@empresa.com", name: "Ana Souza" }, { Cookie: admin })).status).toBe(409);
  });

  it("nome automático que coincide ganha um número; na subida, contas repetidas são desfeitas", () => {
    const { accounts } = setup();
    accounts.ensureUser("ana@empresa.com", "Ana");
    expect(accounts.ensureUser("ana@outra.com").name).toBe("Ana 2");
    // Dados de antes do registro: duas contas com o mesmo nome e nenhum dono.
    const dir = mkdtempSync(join(tmpdir(), "infinity-auth-"));
    const store = new Store(dir);
    store.set("auth/usuarios", {
      "velha@empresa.com": { email: "velha@empresa.com", name: "Bia", role: "member", createdAt: 1 },
      "nova@empresa.com": { email: "nova@empresa.com", name: "bia", role: "member", createdAt: 2 },
    });
    const a = new Accounts(store);
    a.claimNames();
    expect(a.user("velha@empresa.com")!.name).toBe("Bia");
    expect(a.user("nova@empresa.com")!.name).toBe("bia 2");
    expect(a.nameFree("nova@empresa.com", "Bia")).toBe(false);
    expect(a.nameFree("velha@empresa.com", "BIA")).toBe(true);
  });
});
