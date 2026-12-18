import {
  IMP_ANDANDO,
  IMP_CHAT_KEEP,
  IMP_CHAT_MAX,
  IMP_CONSERTO,
  IMP_CRITICO_MS,
  IMP_ESQUERDA,
  IMP_FANTASMA,
  IMP_FIRST_TAG_MS,
  IMP_ID,
  IMP_KIND,
  IMP_MAX_PLAYERS,
  IMP_MIN_PLAYERS,
  IMP_PORTA_ESPERA_MS,
  IMP_PORTA_MS,
  IMP_REPORT_RANGE,
  IMP_RESULT_MS,
  IMP_SABOTAGENS,
  IMP_SAB_ESPERA_MS,
  IMP_TAG_RANGE,
  IMP_ZONE,
  NAVE_BOTAO,
  NAVE_BOTAO_ALCANCE,
  NAVE_CAMERAS,
  NAVE_DUTOS,
  NAVE_DUTO_ALCANCE,
  NAVE_H,
  NAVE_PORTAS,
  NAVE_USAR,
  NAVE_VEL,
  NAVE_VEL_FANTASMA,
  NAVE_VISAO,
  NAVE_VISAO_ESCURO,
  NAVE_W,
  dentro,
  dist,
  estacao,
  grupoClean,
  impAjustesPadrao,
  impAjusteValido,
  impCritica,
  impPickImpostors,
  impSorteiaTarefas,
  impTally,
  impTempoMinimo,
  impVe,
  impVoz,
  impWinner,
  naveLugar,
  naveParedes,
  navePasso,
  naveSala,
  type EstacaoId,
  type ImpMotivo,
  type ImpPlayer,
  type ImpRole,
  type ImpRoleEvent,
  type ImpSabotagem,
  type ImpState,
  type ImpTarefa,
  type ImpVista,
  type Vec2,
} from "@infinity/world";
import type { Activity, ActivityHost } from "../types.ts";

const IDLE_MS = 10 * 60_000;
/** Na tela final a voz ainda é a da nave: não segura ninguém nela por muito tempo. */
const FINAL_MS = 3 * 60_000;

/** O que a sala precisa saber para a voz de quem está na nave. */
export interface NaveVoz {
  naNave(id: string): boolean;
  /** Dentro da nave, `ouve` escuta `fala`? */
  ouveNaNave(ouve: string, fala: string): boolean;
}

/** O que só o servidor sabe de cada pessoa na partida. */
interface Corpo extends Vec2 {
  role: ImpRole;
  /** De verdade, na hora (o público só fica sabendo na reunião). */
  vivo: boolean;
  tarefas: ImpTarefa[];
  emergencias: number;
  nextTag: number;
  duto: string | null;
  sinais: number;
  /** Metros que ainda pode andar (enche com o tempo; segura quem tenta correr demais). */
  folga: number;
  folgaAt: number;
  vendo: "cameras" | "mapa" | null;
  aberta: { e: EstacaoId; at: number } | null;
}

/**
 * Impostor na Estação: partida numa nave própria (planta em packages/world). A pose de cada um na nave
 * vem pela operação `pos` e fica só aqui; no escritório a pessoa continua parada onde estava.
 *
 * Operações: `join`, `leave`, `start`, `again`, `end`, `sync`, `ajuste {k,v}`, `pos {x,z,f}`,
 * `abrir {e}`, `feito {e}`, `segurar {e,on}`, `ver {o}`, `tag {target}`, `report {body}`, `emergency`,
 * `duto {id}`, `sabotar {tipo}`, `porta {sala}`, `chat {text}`, `vote {target}`.
 * Eventos privados: `role`, `v` (o que a pessoa vê e ouve), `pos` (o servidor mudou a pessoa de lugar),
 * `tagged`, `feito`, `fantasmas`. Para todos: `start`, `meeting`, `result`, `final`.
 */
export class ImpostorActivity implements Activity, NaveVoz {
  readonly id = IMP_ID;
  readonly kind = IMP_KIND;
  private st = this.empty(0);
  private readonly corpos = new Map<string, Corpo>();
  private gelos: ({ id: string } & Vec2)[] = [];
  private readonly votes = new Map<string, string>();
  private readonly lastChat = new Map<string, number>();
  private sab: { tipo: ImpSabotagem; ends: number; prontos: Map<EstacaoId, string> } | null = null;
  private nextSab = 0;
  private readonly portas = new Map<string, number>();
  private readonly nextPorta = new Map<string, number>();
  private emergenciaAt = 0;
  private ends = 0;
  private touched = Date.now();

  constructor(private readonly host: ActivityHost) {}

  private empty(game: number): ImpState {
    return {
      phase: "idle",
      game,
      owner: null,
      players: [],
      ajustes: impAjustesPadrao(),
      impostors: 0,
      progress: { done: 0, total: 0 },
      sabotagem: null,
      portas: [],
      emergenciaEm: 0,
      meeting: null,
      result: null,
      final: null,
      left: 0,
      duration: 0,
    };
  }

  snapshot(): ImpState {
    const now = Date.now();
    const timed = this.st.phase === "meeting" || this.st.phase === "result";
    return {
      ...this.st,
      sabotagem: this.sab && { tipo: this.sab.tipo, left: impCritica(this.sab.tipo) ? Math.max(0, this.sab.ends - now) : 0, prontos: [...this.sab.prontos.keys()] },
      portas: [...this.portas.keys()],
      emergenciaEm: this.st.phase === "playing" ? Math.max(0, this.emergenciaAt - now) : 0,
      left: timed ? Math.max(0, this.ends - now) : 0,
    };
  }

  private player(id: string): ImpPlayer | undefined {
    return this.st.players.find((p) => p.id === id);
  }

  private inGame(): boolean {
    return this.st.phase === "playing" || this.st.phase === "meeting" || this.st.phase === "result";
  }

  /** Quem está na partida (vivo ou congelado). */
  private corpo(id: string): Corpo | undefined {
    return this.player(id)?.away ? undefined : this.corpos.get(id);
  }

  private vivo(id: string): Corpo | undefined {
    const c = this.corpo(id);
    return c?.vivo ? c : undefined;
  }

  private infiltrados(): [string, Corpo][] {
    return [...this.corpos].filter(([, c]) => c.role === "impostor");
  }

  handle(from: string, op: string, data: unknown): void {
    const d = (data ?? {}) as Record<string, unknown>;
    switch (op) {
      case "join":
        return this.enter(from);
      case "leave":
        return this.drop(from, false);
      case "start":
        return this.start(from);
      case "again":
        return this.again(from);
      case "end":
        if (from === this.st.owner || (this.st.phase === "final" && this.player(from))) this.reset();
        return;
      case "sync":
        this.sendRole(from);
        return this.sendPos(from);
      case "ajuste":
        if (this.st.phase !== "lobby" || from !== this.st.owner || !impAjusteValido(d.k, d.v)) return;
        this.st.ajustes = { ...this.st.ajustes, [d.k]: d.v as number };
        return this.host.changed(this);
      case "chat":
        return this.chat(from, d.text);
      case "vote":
        return this.vote(from, d.target);
    }
    // Daqui para baixo, só andando pela nave.
    const c = this.st.phase === "playing" ? this.corpo(from) : undefined;
    if (!c) return;
    switch (op) {
      case "pos":
        return this.pos(from, c, d);
      case "abrir": {
        const p = estacao(d.e);
        c.aberta = p && this.alcanca(c, p, NAVE_USAR) ? { e: d.e as EstacaoId, at: Date.now() } : null;
        return;
      }
      case "feito":
        return this.feito(from, c, d.e);
      case "segurar":
        return this.segurar(from, c, d.e, d.on === true);
      case "ver": {
        const e = d.o === "cameras" ? estacao("vi-cameras") : d.o === "mapa" ? estacao("co-mapa") : undefined;
        c.vendo = e && this.alcanca(c, e, NAVE_USAR) ? (d.o as "cameras" | "mapa") : null;
        return;
      }
      case "sabotar":
        return this.sabotar(c, d.tipo);
      case "porta":
        return this.porta(c, d.sala);
    }
    if (!c.vivo) return;
    switch (op) {
      case "tag":
        return this.tag(from, c, d.target);
      case "report":
        return this.report(from, c, d.body);
      case "emergency":
        return this.emergency(from, c);
      case "duto":
        return this.duto(from, c, d.id);
    }
  }

  /** Está perto do ponto, sem parede no meio? (congelado alcança através da parede) */
  private alcanca(c: Corpo, p: Vec2, r: number): boolean {
    return c.vivo ? !c.duto && impVe(c, p, r, this.paredes()) : dist(c, p) <= r;
  }

  private paredes() {
    return naveParedes([...this.portas.keys()]);
  }

  // ---- sala ----------------------------------------------------------------------------------

  private enter(from: string): void {
    if (this.player(from) || (this.st.phase !== "idle" && this.st.phase !== "lobby")) return;
    if (this.host.playerZone(from)?.id !== IMP_ZONE) return;
    if (this.st.phase === "idle") this.st = { ...this.empty(this.st.game + 1), phase: "lobby", owner: from };
    if (this.st.players.length >= IMP_MAX_PLAYERS) return;
    const usadas = new Set(this.st.players.map((p) => p.cor));
    let cor = 0;
    while (usadas.has(cor)) cor++;
    this.st.players.push({ id: from, name: this.host.playerName(from) ?? "Alguém", cor, alive: true, voted: false });
    this.touched = Date.now();
    this.host.changed(this);
  }

  private drop(id: string, gone: boolean): void {
    const p = this.player(id);
    if (!p || p.away) return;
    if (this.inGame() || (this.st.phase === "final" && gone)) {
      // No meio da partida ninguém some da lista: vira "saiu" (e conta como fora do jogo).
      p.away = true;
      p.alive = false;
      const c = this.corpos.get(id);
      if (c) c.vivo = false;
    } else this.st.players = this.st.players.filter((x) => x !== p);
    // Todo mundo saiu: a sala fecha.
    if (this.st.players.every((x) => x.away)) return this.reset();
    if (this.st.owner === id) this.st.owner = this.st.players.find((x) => !x.away)!.id;
    this.host.changed(this);
    if (!this.inGame()) return;
    this.contaTarefas();
    if (this.st.phase === "meeting") this.maybeAllVoted();
    else if (this.st.phase === "playing") this.checkWin();
  }

  private start(from: string): void {
    if (this.st.phase !== "lobby" || from !== this.st.owner) return;
    const ids = this.st.players.map((p) => p.id);
    if (ids.length < IMP_MIN_PLAYERS) return;
    const { ajustes } = this.st;
    const impostors = new Set(impPickImpostors(ids, Math.random, ajustes.infiltrados));
    const tarefas = impSorteiaTarefas(ids.length, ajustes.tarefas, Math.random);
    const now = Date.now();
    this.limpa();
    ids.forEach((id, i) => {
      const role: ImpRole = impostors.has(id) ? "impostor" : "crew";
      this.corpos.set(id, {
        ...naveLugar(i, ids.length),
        role,
        vivo: true,
        tarefas: tarefas[i]!,
        emergencias: ajustes.emergencias,
        nextTag: now + IMP_FIRST_TAG_MS,
        duto: null,
        sinais: 0,
        folga: 0,
        folgaAt: now,
        vendo: null,
        aberta: null,
      });
    });
    for (const p of this.st.players) Object.assign(p, { alive: true, voted: false });
    this.st = { ...this.st, phase: "playing", impostors: impostors.size, meeting: null, result: null, final: null };
    this.nextSab = now + IMP_FIRST_TAG_MS;
    this.emergenciaAt = now + ajustes.esperaEmergencia * 1000;
    this.contaTarefas();
    this.touched = now;
    this.host.changed(this);
    this.host.event(this, "start", { game: this.st.game });
    for (const id of ids) {
      this.sendRole(id);
      this.sendPos(id);
    }
  }

  private sendRole(to: string): void {
    const c = this.corpo(to);
    if (!c) return;
    const now = Date.now();
    const imp = c.role === "impostor";
    const ev: ImpRoleEvent = {
      game: this.st.game,
      role: c.role,
      partners: imp ? this.infiltrados().flatMap(([id]) => (id === to ? [] : [id])) : [],
      tarefas: c.tarefas,
      alive: c.vivo,
      emergencias: c.emergencias,
      tagIn: imp ? Math.max(0, c.nextTag - now) : 0,
      sabIn: imp ? Math.max(0, this.nextSab - now) : 0,
      duto: c.duto,
    };
    this.host.event(this, "role", ev, { to: [to] });
  }

  private sendPos(to: string): void {
    const c = this.corpo(to);
    if (c) this.host.event(this, "pos", { x: c.x, z: c.z }, { to: [to] });
  }

  private again(from: string): void {
    if (this.st.phase !== "final" || !this.player(from)) return;
    const players = this.st.players.filter((p) => !p.away).map((p) => ({ ...p, alive: true, voted: false }));
    const owner = players.some((p) => p.id === this.st.owner) ? this.st.owner : from;
    this.st = { ...this.empty(this.st.game + 1), phase: "lobby", owner, players, ajustes: this.st.ajustes };
    this.limpa();
    this.touched = Date.now();
    this.host.changed(this);
  }

  private reset(): void {
    this.st = this.empty(this.st.game);
    this.limpa();
    this.host.changed(this);
  }

  private limpa(): void {
    this.corpos.clear();
    this.votes.clear();
    this.gelos = [];
    this.sab = null;
    this.portas.clear();
    this.nextPorta.clear();
  }

  // ---- andar ---------------------------------------------------------------------------------

  private pos(from: string, c: Corpo, d: Record<string, unknown>): void {
    const { x, z, f } = d;
    if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z) || c.duto) return;
    const now = Date.now();
    const vel = (c.vivo ? NAVE_VEL : NAVE_VEL_FANTASMA) * this.st.ajustes.velocidade;
    // Folga de 25% e até 1 s acumulado: a rede entrega em rajadas.
    c.folga = Math.min(vel, c.folga + (vel * 1.25 * (now - c.folgaAt)) / 1000);
    c.folgaAt = now;
    const passo = dist(c, { x, z });
    const pode = c.vivo ? navePasso(c, { x, z }, [...this.portas.keys()]) : x >= 0 && z >= 0 && x <= NAVE_W && z <= NAVE_H;
    if (passo > c.folga + 0.3 || !pode) return this.sendPos(from);
    c.folga = Math.max(0, c.folga - passo);
    c.x = x;
    c.z = z;
    c.sinais = typeof f === "number" ? f & (IMP_ANDANDO | IMP_ESQUERDA) : 0;
  }

  private duto(from: string, c: Corpo, id: unknown): void {
    if (c.role !== "impostor") return;
    const alvo = NAVE_DUTOS.find((v) => v.id === id);
    const aqui = NAVE_DUTOS.find((v) => v.id === c.duto);
    if (id === null) c.duto = null;
    else if (!alvo || (aqui ? aqui.rede !== alvo.rede : !this.alcanca(c, alvo, NAVE_DUTO_ALCANCE))) return;
    else {
      Object.assign(c, { x: alvo.x, z: alvo.z, duto: alvo.id, sinais: 0, vendo: null, aberta: null });
      this.sendPos(from);
    }
    this.sendRole(from);
  }

  // ---- tarefas e consertos -------------------------------------------------------------------

  private feito(from: string, c: Corpo, e: unknown): void {
    const p = estacao(e);
    const a = c.aberta;
    if (!p || !a || a.e !== e || !this.alcanca(c, p, NAVE_USAR)) return;
    const passou = Date.now() - a.at;
    if (this.sab && IMP_CONSERTO[this.sab.tipo].includes(a.e)) {
      if (!c.vivo || this.sab.tipo === "nucleo" || passou < 900) return;
      this.sab.prontos.set(a.e, from);
      c.aberta = null;
      if (IMP_CONSERTO[this.sab.tipo].every((x) => this.sab!.prontos.has(x))) this.consertada();
      return this.host.changed(this);
    }
    const t = c.tarefas.find((x) => x.passos[x.feito] === a.e);
    if (!t || passou < impTempoMinimo(t.id)) return;
    c.aberta = null;
    t.feito++;
    this.host.event(this, "feito", { id: t.id, pronta: t.feito === t.passos.length }, { to: [from] });
    this.sendRole(from);
    if (c.role !== "crew" || t.feito < t.passos.length) return;
    this.contaTarefas();
    if (!this.checkWin()) this.host.changed(this);
  }

  /** Tarefa de infiltrado é fachada, e a de quem saiu deixa de contar. */
  private contaTarefas(): void {
    const todas = [...this.corpos.keys()].flatMap((id) => (this.corpo(id)?.role === "crew" ? this.corpo(id)!.tarefas : []));
    this.st.progress = { done: todas.filter((t) => t.feito === t.passos.length).length, total: todas.length };
  }

  /** Núcleo: duas pessoas, cada uma segurando um painel ao mesmo tempo. */
  private segurar(from: string, c: Corpo, e: unknown, on: boolean): void {
    const s = this.sab;
    const p = estacao(e);
    if (!p || s?.tipo !== "nucleo" || !IMP_CONSERTO.nucleo.includes(e as EstacaoId)) return;
    const id = e as EstacaoId;
    if (!on) {
      if (s.prontos.get(id) !== from) return;
      s.prontos.delete(id);
    } else {
      if (!c.vivo || s.prontos.has(id) || [...s.prontos.values()].includes(from) || !this.alcanca(c, p, NAVE_USAR)) return;
      s.prontos.set(id, from);
      if (s.prontos.size === IMP_CONSERTO.nucleo.length) this.consertada();
    }
    this.host.changed(this);
  }

  // ---- sabotagem -----------------------------------------------------------------------------

  private sabotar(c: Corpo, tipo: unknown): void {
    const now = Date.now();
    if (c.role !== "impostor" || this.sab || now < this.nextSab || !IMP_SABOTAGENS.includes(tipo as ImpSabotagem)) return;
    this.sab = { tipo: tipo as ImpSabotagem, ends: now + IMP_CRITICO_MS, prontos: new Map() };
    this.host.changed(this);
  }

  private consertada(): void {
    this.sab = null;
    this.nextSab = Math.max(this.nextSab, Date.now() + IMP_SAB_ESPERA_MS);
    for (const [id] of this.infiltrados()) this.sendRole(id);
  }

  private porta(c: Corpo, sala: unknown): void {
    const now = Date.now();
    if (c.role !== "impostor" || typeof sala !== "string" || !Object.hasOwn(NAVE_PORTAS, sala) || now < (this.nextPorta.get(sala) ?? 0)) return;
    this.portas.set(sala, now + IMP_PORTA_MS);
    this.nextPorta.set(sala, now + IMP_PORTA_ESPERA_MS);
    this.host.changed(this);
  }

  // ---- congelar e reportar -------------------------------------------------------------------

  private tag(from: string, c: Corpo, target: unknown): void {
    const now = Date.now();
    if (typeof target !== "string" || c.role !== "impostor" || now < c.nextTag) return;
    const alvo = this.vivo(target);
    if (alvo?.role !== "crew" || !this.alcanca(c, alvo, IMP_TAG_RANGE)) return;
    Object.assign(alvo, { vivo: false, vendo: null, aberta: null, sinais: 0 });
    this.gelos.push({ id: target, x: alvo.x, z: alvo.z });
    Object.assign(c, { x: alvo.x, z: alvo.z, nextTag: now + this.st.ajustes.recarga * 1000 });
    this.host.event(this, "tagged", {}, { to: [target] });
    this.sendRole(target);
    this.sendRole(from);
    this.sendPos(from);
    this.checkWin();
  }

  private report(from: string, c: Corpo, body: unknown): void {
    const f = this.gelos.find((x) => x.id === body);
    if (f && this.alcanca(c, f, IMP_REPORT_RANGE)) this.meeting(from, "report", this.player(f.id)?.name ?? null);
  }

  private emergency(from: string, c: Corpo): void {
    if (c.emergencias <= 0 || this.sab || Date.now() < this.emergenciaAt || !this.alcanca(c, NAVE_BOTAO, NAVE_BOTAO_ALCANCE)) return;
    c.emergencias--;
    this.meeting(from, "emergency", null);
  }

  // ---- reunião -------------------------------------------------------------------------------

  private meeting(by: string, reason: "report" | "emergency", body: string | null): void {
    const now = Date.now();
    const { discussao, votacao } = this.st.ajustes;
    this.votes.clear();
    this.gelos = [];
    this.portas.clear();
    // Reunião resolve o que tem contagem; luz e rádio continuam com defeito.
    if (this.sab && impCritica(this.sab.tipo)) this.consertada();
    const naMesa = this.st.players.filter((p) => !p.away);
    naMesa.forEach((p, i) => {
      const c = this.corpos.get(p.id)!;
      Object.assign(c, { ...naveLugar(i, naMesa.length), duto: null, sinais: 0, vendo: null, aberta: null, folga: 0, folgaAt: now });
      p.alive = c.vivo;
      p.voted = false;
    });
    this.st.phase = "meeting";
    this.st.meeting = { by: this.player(by)?.name ?? "Alguém", reason, body, votando: discussao === 0, chat: [] };
    this.st.result = null;
    this.st.duration = (discussao || votacao) * 1000;
    this.ends = now + this.st.duration;
    this.touched = now;
    this.host.changed(this);
    this.host.event(this, "meeting", { by: this.st.meeting.by, reason, body });
    for (const p of naMesa) {
      this.sendRole(p.id);
      this.sendPos(p.id);
    }
  }

  private chat(from: string, raw: unknown): void {
    const c = this.inGame() ? this.corpo(from) : undefined;
    if (!c || (c.vivo && (this.st.phase !== "meeting" || !this.st.meeting))) return;
    const now = Date.now();
    if (now - (this.lastChat.get(from) ?? 0) < 900) return;
    const text = grupoClean(raw, IMP_CHAT_MAX);
    if (!text) return;
    this.lastChat.set(from, now);
    const msg = { name: this.player(from)!.name, text };
    // Congelado conversa só com congelado.
    if (!c.vivo) return this.host.event(this, "fantasmas", msg, { to: [...this.corpos.keys()].filter((id) => this.corpo(id)?.vivo === false) });
    this.st.meeting!.chat = [...this.st.meeting!.chat, msg].slice(-IMP_CHAT_KEEP);
    this.host.changed(this);
  }

  private vote(from: string, target: unknown): void {
    if (this.st.phase !== "meeting" || !this.st.meeting?.votando || !this.vivo(from) || this.votes.has(from) || typeof target !== "string") return;
    if (target !== "skip" && !this.vivo(target)) return;
    this.votes.set(from, target);
    this.player(from)!.voted = true;
    this.host.changed(this);
    this.maybeAllVoted();
  }

  private maybeAllVoted(): void {
    const vivos = [...this.corpos.keys()].filter((id) => this.vivo(id));
    if (this.st.phase === "meeting" && vivos.every((id) => this.votes.has(id))) this.resolve();
  }

  private resolve(): void {
    const now = Date.now();
    const { revelar, anonimo } = this.st.ajustes;
    const valid = new Map([...this.votes].filter(([id, em]) => this.vivo(id) && (em === "skip" || this.vivo(em))));
    const { ejected, tie } = impTally(valid);
    const p = ejected ? this.player(ejected) : undefined;
    const c = p && this.corpos.get(p.id);
    if (p && c) p.alive = c.vivo = false;
    this.st.phase = "result";
    this.st.result = {
      ejected: p?.name ?? null,
      cor: p?.cor ?? 0,
      wasImpostor: c && revelar ? c.role === "impostor" : null,
      tie,
      restam: revelar ? this.infiltrados().filter(([, x]) => x.vivo).length : null,
      votos: anonimo ? null : [...valid].map(([de, em]) => ({ de, em })),
    };
    this.st.duration = IMP_RESULT_MS;
    this.ends = now + IMP_RESULT_MS;
    this.touched = now;
    this.host.changed(this);
    this.host.event(this, "result", this.st.result);
    if (p) this.sendRole(p.id);
  }

  private checkWin(): boolean {
    let crew = 0;
    let impostors = 0;
    for (const c of this.corpos.values()) if (c.vivo) c.role === "impostor" ? impostors++ : crew++;
    const { done, total } = this.st.progress;
    const w = impWinner({ crew, impostors }, this.st.progress);
    if (!w) return false;
    this.finish(w, w === "impostor" ? "congelados" : total > 0 && done >= total ? "tarefas" : "votos");
    return true;
  }

  private finish(winner: ImpRole, motivo: ImpMotivo): void {
    this.st.phase = "final";
    this.st.final = { winner, impostors: this.infiltrados().map(([id]) => id), motivo };
    this.st.meeting = null;
    this.sab = null;
    this.portas.clear();
    this.touched = Date.now();
    for (const [id, c] of this.corpos) if (c.role === winner && this.corpo(id)) this.host.emote(id, "dance");
    this.host.changed(this);
    this.host.event(this, "final", this.st.final);
  }

  // ---- voz e visão ---------------------------------------------------------------------------

  naNave(id: string): boolean {
    return (this.inGame() || this.st.phase === "final") && !!this.corpo(id) && !!this.player(id);
  }

  ouveNaNave(ouve: string, fala: string): boolean {
    return this.voz(ouve, fala, this.paredes()).gain > 0;
  }

  private voz(ouve: string, fala: string, paredes: ReturnType<typeof naveParedes>) {
    const a = this.corpos.get(ouve)!;
    const b = this.corpos.get(fala)!;
    // Acabou a partida: todo mundo conversa.
    const fim = this.st.phase === "final";
    return impVoz({ x: a.x, z: a.z, alive: a.vivo || fim }, { x: b.x, z: b.z, alive: b.vivo || fim }, this.st.phase === "playing", paredes);
  }

  private vista(id: string, gente: [string, Corpo][], paredes: ReturnType<typeof naveParedes>): ImpVista {
    const eu = this.corpos.get(id)!;
    const { visaoInfiltrado, visaoTripulacao } = this.st.ajustes;
    const escuro = this.sab?.tipo === "luz";
    const raio = NAVE_VISAO * (eu.role === "impostor" ? visaoInfiltrado : visaoTripulacao);
    const alcance = escuro && eu.role === "crew" ? Math.min(raio, NAVE_VISAO_ESCURO) : raio;
    const ve = (p: Vec2) => !eu.vivo || impVe(eu, p, alcance, paredes);
    const arr = (n: number) => Math.round(n * 100) / 100;
    const linha = ([pid, c]: [string, Corpo]): ImpVista["p"][number] => [pid, arr(c.x), arr(c.z), c.sinais | (c.vivo ? 0 : IMP_FANTASMA)];
    const gelo = (b: { id: string } & Vec2): ImpVista["b"][number] => [b.id, arr(b.x), arr(b.z)];
    const outros = gente.filter(([pid]) => pid !== id);
    const visiveis = gente.filter(([, c]) => c.vivo && !c.duto);
    const v: ImpVista = {
      p: outros.filter(([, c]) => (c.vivo ? !c.duto && ve(c) : !eu.vivo)).map(linha),
      b: this.gelos.filter(ve).map(gelo),
      h: [],
      c: gente.some(([, c]) => c.vendo === "cameras"),
    };
    for (const [pid] of outros) {
      const h = this.voz(id, pid, paredes);
      if (h.gain > 0) v.h.push([pid, arr(h.gain), h.muffled]);
    }
    // Rádio fora do ar: câmeras e mapa não mostram nada.
    if (this.sab?.tipo !== "radio") {
      if (eu.vendo === "cameras") {
        const naTela = (p: Vec2) => NAVE_CAMERAS.some((c) => dentro(c.ret, p));
        v.cam = { p: visiveis.filter(([, c]) => naTela(c)).map(linha), b: this.gelos.filter(naTela).map(gelo) };
      } else if (eu.vendo === "mapa") {
        v.mapa = {};
        for (const p of [...gente.flatMap(([, c]) => (c.vivo ? [c] : [])), ...this.gelos]) {
          const s = naveSala(p)?.id;
          if (s) v.mapa[s] = (v.mapa[s] ?? 0) + 1;
        }
      }
    }
    return v;
  }

  tick(): void {
    const now = Date.now();
    const ph = this.st.phase;
    if (ph === "playing") this.tickNave(now);
    else if (ph === "meeting" && now >= this.ends) {
      if (this.st.meeting!.votando) this.resolve();
      else {
        this.st.meeting!.votando = true;
        this.st.duration = this.st.ajustes.votacao * 1000;
        this.ends = now + this.st.duration;
        this.host.changed(this);
      }
    } else if (ph === "result" && now >= this.ends) {
      if (this.checkWin()) return;
      this.st.phase = "playing";
      this.st.meeting = null;
      this.emergenciaAt = now + this.st.ajustes.esperaEmergencia * 1000;
      this.nextSab = Math.max(this.nextSab, now + IMP_FIRST_TAG_MS);
      // Depois da reunião, os infiltrados esperam um pouco antes de congelar de novo.
      for (const [, c] of this.infiltrados()) c.nextTag = Math.max(c.nextTag, now + IMP_FIRST_TAG_MS);
      this.host.changed(this);
      for (const id of this.corpos.keys()) this.sendRole(id);
    } else if ((ph === "lobby" && now - this.touched > IDLE_MS) || (ph === "final" && now - this.touched > FINAL_MS)) this.reset();
    // Na reunião e no resultado só a voz importa, e ela é cheia: o mesmo quadro serve.
    if (this.inGame() || this.st.phase === "final") {
      const gente = [...this.corpos].filter(([id]) => this.naNave(id));
      const paredes = this.paredes();
      for (const [id] of gente) this.host.event(this, "v", this.vista(id, gente, paredes), { to: [id] });
    }
  }

  private tickNave(now: number): void {
    for (const [sala, ate] of this.portas)
      if (now >= ate) {
        this.portas.delete(sala);
        this.host.changed(this);
      }
    for (const c of this.corpos.values()) {
      const e = c.vendo && estacao(c.vendo === "cameras" ? "vi-cameras" : "co-mapa");
      if (e && !this.alcanca(c, e, NAVE_USAR)) c.vendo = null;
    }
    const s = this.sab;
    if (!s) return;
    // Quem se afastou do painel do núcleo solta.
    if (s.tipo === "nucleo")
      for (const [e, id] of s.prontos) {
        const c = this.vivo(id);
        if (c && this.alcanca(c, estacao(e)!, NAVE_USAR)) continue;
        s.prontos.delete(e);
        this.host.changed(this);
      }
    if (impCritica(s.tipo) && now >= s.ends) this.finish("impostor", s.tipo as ImpMotivo);
  }

  leave(id: string): void {
    this.lastChat.delete(id);
    this.drop(id, true);
  }
}
