import { create } from "zustand";
import {
  IMP_ANDANDO,
  IMP_CONSERTO,
  IMP_ESQUERDA,
  IMP_ID,
  IMP_REPORT_RANGE,
  IMP_TAG_RANGE,
  NAVE_BOTAO,
  NAVE_BOTAO_ALCANCE,
  NAVE_DUTOS,
  NAVE_DUTO_ALCANCE,
  NAVE_ESTACOES,
  NAVE_H,
  NAVE_USAR,
  NAVE_VEL,
  NAVE_VEL_FANTASMA,
  NAVE_VISAO,
  NAVE_VISAO_ESCURO,
  NAVE_W,
  dist,
  impVe,
  naveParedes,
  navePasso,
  type EstacaoId,
  type Hearing,
  type ImpState,
  type ImpVista,
  type Vec2,
} from "@infinity/world";
import { actState, sendAct } from "../../registry.ts";
import { deadlineOf } from "../shared.tsx";
import { meuPapel, useImpLocal } from "../impostorStore.ts";

/**
 * Movimento e mundo ao vivo da nave, fora do React (60 quadros por segundo). O servidor confere cada
 * passo e só manda quem está à vista; aqui é entrada, suavização e o que dá para fazer agora.
 */

export interface Boneco extends Vec2 {
  /** Posição que o servidor mandou por último. */
  tx: number;
  tz: number;
  f: number;
  /** Ciclo do passo, em radianos. */
  fase: number;
  /** Último quadro em que apareceu (performance.now). */
  visto: number;
  desde: number;
}

export const nave = {
  eu: { x: 0, z: 0, f: 0, fase: 0 },
  outros: new Map<string, Boneco>(),
  gelos: [] as ImpVista["b"],
  vozes: new Map<string, Hearing>(),
  /** Alguém está nas câmeras. */
  camera: false,
  teclas: new Set<string>(),
  /** Direção do dedo ou do mouse segurado na tela (vetor até 1). */
  toque: null as Vec2 | null,
  /** Alcance da visão desenhado agora (muda aos poucos quando a luz cai). */
  raio: NAVE_VISAO,
};

/** O que as telas de câmera e mapa recebem (poucas pessoas abrem; aí sim passa pelo React). */
export const useTelas = create<{ cam: ImpVista["cam"]; mapa: ImpVista["mapa"] }>(() => ({ cam: undefined, mapa: undefined }));

export type Uso = { tipo: "tarefa"; e: EstacaoId } | { tipo: "conserto"; e: EstacaoId } | { tipo: "cameras" } | { tipo: "mapa" } | { tipo: "emergencia" };
export interface Acoes {
  usar: Uso | null;
  reportar: string | null;
  congelar: string | null;
  duto: string | null;
}
const NADA: Acoes = { usar: null, reportar: null, congelar: null, duto: null };
/** O que dá para fazer de onde estou. */
export const useAcoes = create<Acoes>(() => NADA);

const send = (op: string, data?: unknown) => sendAct(IMP_ID, op, data);
const imp = () => actState<ImpState>(IMP_ID);

export function limpaNave(): void {
  nave.outros.clear();
  nave.vozes.clear();
  nave.gelos = [];
  nave.teclas.clear();
  nave.toque = null;
  useAcoes.setState(NADA);
  useTelas.setState({ cam: undefined, mapa: undefined });
  useImpLocal.setState({ jogo: null, tela: null, fantasmas: [] });
}

export function recebePos(p: Vec2): void {
  Object.assign(nave.eu, { x: p.x, z: p.z });
}

export function recebeVista(v: ImpVista): void {
  const now = performance.now();
  for (const [id, x, z, f] of v.p) {
    const b = nave.outros.get(id);
    if (b) Object.assign(b, { tx: x, tz: z, f, visto: now });
    else nave.outros.set(id, { x, z, tx: x, tz: z, f, fase: 0, visto: now, desde: now });
  }
  nave.gelos = v.b;
  nave.camera = v.c;
  nave.vozes = new Map(v.h.map(([id, gain, muffled]) => [id, { mode: muffled ? "ambient" : "clear", gain, muffled }]));
  const t = useTelas.getState();
  if (v.cam || v.mapa || t.cam || t.mapa) useTelas.setState({ cam: v.cam, mapa: v.mapa });
}

// ---- passo a passo ------------------------------------------------------------------------------

function direcao(): Vec2 | null {
  const t = nave.teclas;
  const x = (t.has("KeyD") || t.has("ArrowRight") ? 1 : 0) - (t.has("KeyA") || t.has("ArrowLeft") ? 1 : 0);
  const z = (t.has("KeyS") || t.has("ArrowDown") ? 1 : 0) - (t.has("KeyW") || t.has("ArrowUp") ? 1 : 0);
  if (x || z) {
    const n = Math.hypot(x, z);
    return { x: x / n, z: z / n };
  }
  return nave.toque;
}

/** Tenta ir reto; se bater, escorrega pela parede ou contorna a quina. */
function anda(de: Vec2, d: Vec2, passo: number, portas: readonly string[]): Vec2 {
  const tenta = (x: number, z: number) => {
    const p = { x: de.x + x * passo, z: de.z + z * passo };
    return navePasso(de, p, portas) ? p : null;
  };
  const reto = tenta(d.x, d.z) ?? (Math.abs(d.x) > 0.1 ? tenta(d.x, 0) : null) ?? (Math.abs(d.z) > 0.1 ? tenta(0, d.z) : null);
  if (reto) return reto;
  for (const g of [0.5, -0.5, 1, -1, 1.3, -1.3]) {
    const p = tenta((d.x * Math.cos(g) - d.z * Math.sin(g)) * Math.cos(g), (d.x * Math.sin(g) + d.z * Math.cos(g)) * Math.cos(g));
    if (p) return p;
  }
  return de;
}

let enviado = { x: 0, z: 0, f: 0, at: 0 };
let acoesAt = 0;

export function passoDaNave(dt: number, now: number): void {
  const s = imp();
  const role = meuPapel(s);
  if (!s || !role) return;
  const { eu } = nave;
  const local = useImpLocal.getState();
  const livre = s.phase === "playing" && !role.duto && !local.jogo && local.tela !== "cameras" && local.tela !== "mapa";
  const d = livre ? direcao() : null;
  if (d) {
    const antes = { x: eu.x, z: eu.z };
    const passo = (role.alive ? NAVE_VEL : NAVE_VEL_FANTASMA) * s.ajustes.velocidade * dt;
    const p = role.alive
      ? anda(antes, d, passo, s.portas)
      : { x: Math.min(NAVE_W, Math.max(0, antes.x + d.x * passo)), z: Math.min(NAVE_H, Math.max(0, antes.z + d.z * passo)) };
    eu.x = p.x;
    eu.z = p.z;
    eu.fase += dist(antes, p) * 3.4;
    const lado = Math.abs(d.x) > 0.1 ? (d.x < 0 ? IMP_ESQUERDA : 0) : eu.f & IMP_ESQUERDA;
    eu.f = (dist(antes, p) > 1e-4 ? IMP_ANDANDO : 0) | lado;
  } else eu.f &= IMP_ESQUERDA;

  if (s.phase === "playing" && !role.duto && now - enviado.at >= 62 && (eu.x !== enviado.x || eu.z !== enviado.z || eu.f !== enviado.f)) {
    enviado = { x: eu.x, z: eu.z, f: eu.f, at: now };
    send("pos", { x: eu.x, z: eu.z, f: eu.f });
  }

  for (const [id, b] of nave.outros) {
    if (now - b.visto > 180) {
      nave.outros.delete(id);
      continue;
    }
    const longe = Math.hypot(b.tx - b.x, b.tz - b.z);
    const k = longe > 3 ? 1 : 1 - Math.exp(-dt * 16);
    b.x += (b.tx - b.x) * k;
    b.z += (b.tz - b.z) * k;
    if (b.f & IMP_ANDANDO) b.fase += dt * NAVE_VEL * s.ajustes.velocidade * 3.4;
  }

  const { visaoInfiltrado, visaoTripulacao } = s.ajustes;
  const cheio = NAVE_VISAO * (role.role === "impostor" ? visaoInfiltrado : visaoTripulacao);
  const alvo = role.role === "crew" && s.sabotagem?.tipo === "luz" ? Math.min(cheio, NAVE_VISAO_ESCURO) : cheio;
  nave.raio += (alvo - nave.raio) * (1 - Math.exp(-dt * 3));

  if (now - acoesAt > 80) {
    acoesAt = now;
    const a = acoes(s, now);
    const b = useAcoes.getState();
    if (JSON.stringify(a) !== JSON.stringify(b)) useAcoes.setState(a, true);
  }
}

/** Falta isto (ms) para poder congelar, sabotar. */
export const faltaCongelar = (now = performance.now()): number => {
  const r = useImpLocal.getState().role;
  return r ? Math.max(0, r.at + r.tagIn - now) : 0;
};
export const faltaSabotar = (now = performance.now()): number => {
  const r = useImpLocal.getState().role;
  return r ? Math.max(0, r.at + r.sabIn - now) : 0;
};
export const faltaEmergencia = (s: ImpState): number => Math.max(0, deadlineOf(s) - s.left + s.emergenciaEm - performance.now());

function acoes(s: ImpState, now: number): Acoes {
  const role = meuPapel(s);
  if (!role || s.phase !== "playing") return NADA;
  const { eu } = nave;
  const paredes = naveParedes(s.portas);
  const alcanca = (p: Vec2, r: number) => (role.alive ? impVe(eu, p, r, paredes) : dist(eu, p) <= r);
  if (role.duto) return { ...NADA, duto: role.duto };

  const lista: { uso: Uso; d: number }[] = [];
  const poe = (uso: Uso, p: Vec2, r: number, peso = 0) => {
    if (alcanca(p, r)) lista.push({ uso, d: dist(eu, p) + peso });
  };
  // Conserto primeiro: é o que não pode esperar.
  if (role.alive && s.sabotagem) for (const e of IMP_CONSERTO[s.sabotagem.tipo]) if (s.sabotagem.tipo === "nucleo" || !s.sabotagem.prontos.includes(e)) poe({ tipo: "conserto", e }, NAVE_ESTACOES[e], NAVE_USAR, -2);
  if (role.role === "crew")
    for (const t of role.tarefas) {
      const e = t.passos[t.feito];
      if (e) poe({ tipo: "tarefa", e }, NAVE_ESTACOES[e], NAVE_USAR);
    }
  poe({ tipo: "cameras" }, NAVE_ESTACOES["vi-cameras"], NAVE_USAR, 0.2);
  poe({ tipo: "mapa" }, NAVE_ESTACOES["co-mapa"], NAVE_USAR, 0.2);
  if (role.alive) poe({ tipo: "emergencia" }, NAVE_BOTAO, NAVE_BOTAO_ALCANCE, 0.2);
  const usar = lista.sort((a, b) => a.d - b.d)[0]?.uso ?? null;
  if (!role.alive) return { ...NADA, usar };

  const perto = (l: [string, Vec2][], r: number) => l.filter(([, p]) => alcanca(p, r)).sort((a, b) => dist(eu, a[1]) - dist(eu, b[1]))[0]?.[0] ?? null;
  const infiltrado = role.role === "impostor";
  return {
    usar,
    reportar: perto(
      nave.gelos.map(([id, x, z]) => [id, { x, z }]),
      IMP_REPORT_RANGE - 0.1,
    ),
    congelar: infiltrado && faltaCongelar(now) === 0 ? perto([...nave.outros].filter(([id]) => !role.partners.includes(id)), IMP_TAG_RANGE - 0.15) : null,
    duto: infiltrado
      ? perto(
          NAVE_DUTOS.map((v) => [v.id, v]),
          NAVE_DUTO_ALCANCE - 0.1,
        )
      : null,
  };
}

// ---- agir ---------------------------------------------------------------------------------------

export function usar(): void {
  const { usar: u } = useAcoes.getState();
  if (!u || useImpLocal.getState().jogo) return;
  if (u.tipo === "emergencia") send("emergency");
  else if (u.tipo === "cameras" || u.tipo === "mapa") {
    send("ver", { o: u.tipo });
    useImpLocal.setState({ tela: u.tipo });
  } else {
    // O servidor mede daqui o tempo do minijogo: a posição precisa ter chegado antes.
    send("pos", { x: nave.eu.x, z: nave.eu.z, f: 0 });
    send("abrir", { e: u.e });
    useImpLocal.setState({ jogo: u.e, tela: null });
  }
}

export function fechaTela(): void {
  const { tela } = useImpLocal.getState();
  if (tela === "cameras" || tela === "mapa") send("ver", { o: null });
  useImpLocal.setState({ tela: null });
}

export function reportar(): void {
  const { reportar: body } = useAcoes.getState();
  if (body) send("report", { body });
}

export function congelar(): void {
  const { congelar: target } = useAcoes.getState();
  if (target) send("tag", { target });
}

export function entraNoDuto(): void {
  const s = imp();
  const { duto } = useAcoes.getState();
  if (duto) send("duto", { id: meuPapel(s)?.duto ? null : duto });
}
