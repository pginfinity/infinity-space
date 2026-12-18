import { wallBetween } from "../../audio.ts";
import { distToSegment, type Vec2 } from "../../geometry.ts";
import type { Wall } from "../../map/types.ts";

/**
 * A nave do Impostor: planta própria, separada da estação (as coordenadas não têm relação com o mapa
 * do escritório). Salas e corredores são retângulos em metros inteiros; as paredes saem sozinhas da
 * borda da união deles, então um corredor encostado numa sala já é a porta.
 */

export type Ret = readonly [x0: number, z0: number, x1: number, z1: number];

export interface NaveSala {
  id: string;
  nome: string;
  ret: Ret;
}

export const NAVE_W = 61;
export const NAVE_H = 34;
/** Raio do corpo de quem anda. */
export const NAVE_RAIO = 0.35;
export const NAVE_VEL = 4.5;
/** Congelado anda mais rápido (e atravessa parede). */
export const NAVE_VEL_FANTASMA = 7.5;
/** Alcance da visão com ajuste 1x, em metros. */
export const NAVE_VISAO = 5.5;
/** Visão da tripulação com a luz sabotada. */
export const NAVE_VISAO_ESCURO = 1.7;

export const NAVE_SALAS: readonly NaveSala[] = [
  { id: "refeitorio", nome: "Refeitório", ret: [26, 0, 40, 12] },
  { id: "defesa", nome: "Defesa", ret: [45, 2, 52, 9] },
  { id: "oxigenio", nome: "Oxigênio", ret: [42, 10, 46, 14] },
  { id: "ponte", nome: "Ponte de comando", ret: [55, 12, 61, 19] },
  { id: "escudos", nome: "Escudos", ret: [45, 23, 52, 30] },
  { id: "radio", nome: "Rádio", ret: [37, 29, 43, 34] },
  { id: "carga", nome: "Carga", ret: [26, 20, 34, 33] },
  { id: "controle", nome: "Controle", ret: [36, 15, 43, 21] },
  { id: "energia", nome: "Energia", ret: [17, 18, 24, 25] },
  { id: "motorsul", nome: "Motor sul", ret: [5, 23, 13, 31] },
  { id: "motornorte", nome: "Motor norte", ret: [5, 3, 13, 11] },
  { id: "nucleo", nome: "Núcleo", ret: [0, 12, 5, 22] },
  { id: "vigia", nome: "Vigia", ret: [12, 14, 16, 20] },
  { id: "enfermaria", nome: "Enfermaria", ret: [18, 10, 24, 16] },
];

export const NAVE_CORREDORES: readonly Ret[] = [
  [13, 5, 26, 8],
  [20, 8, 22, 10],
  [7, 11, 10, 23],
  [5, 16, 7, 18],
  [10, 16, 12, 18],
  [13, 27, 26, 30],
  [19, 25, 21, 27],
  [29, 12, 32, 20],
  [32, 17, 36, 19],
  [40, 4, 45, 7],
  [48, 9, 51, 23],
  [46, 11, 48, 13],
  [51, 14, 55, 17],
  [34, 24, 45, 27],
  [39, 27, 41, 29],
];

/** Móveis: bloqueiam o passo, não a visão. */
export type NaveMovel = { tipo: "mesa" | "botao" | "assento"; x: number; z: number; r: number } | { tipo: "motor" | "reator" | "caixas" | "bancada" | "maca" | "painel"; ret: Ret };
export const NAVE_MOVEIS: readonly NaveMovel[] = [
  { tipo: "botao", x: 33, z: 6, r: 1.5 },
  { tipo: "mesa", x: 29.5, z: 2.8, r: 1 },
  { tipo: "mesa", x: 36.5, z: 2.8, r: 1 },
  { tipo: "mesa", x: 29.5, z: 9.2, r: 1 },
  { tipo: "mesa", x: 36.5, z: 9.2, r: 1 },
  { tipo: "assento", x: 48.5, z: 5.5, r: 0.8 },
  { tipo: "assento", x: 58.8, z: 15.5, r: 0.7 },
  { tipo: "motor", ret: [7, 5, 10.5, 8.5] },
  { tipo: "motor", ret: [7, 25.5, 10.5, 29] },
  { tipo: "reator", ret: [1.5, 15.2, 3.4, 18.8] },
  { tipo: "caixas", ret: [28.5, 25, 31.5, 28.5] },
  { tipo: "bancada", ret: [38, 17, 41, 19] },
  { tipo: "painel", ret: [19.5, 21, 22, 22] },
  { tipo: "maca", ret: [18, 11, 19.8, 12] },
  { tipo: "maca", ret: [18, 13.5, 19.8, 14.5] },
];

/** Mesa com o botão de emergência. */
export const NAVE_BOTAO: Vec2 = { x: 33, z: 6 };
export const NAVE_BOTAO_ALCANCE = 2.6;

// ---- estações (onde se aperta "usar") -----------------------------------------------------------

export interface NaveEstacao extends Vec2 {
  sala: string;
}
const e = (sala: string, x: number, z: number): NaveEstacao => ({ sala, x, z });
export const NAVE_ESTACOES = {
  "en-fios": e("energia", 17.6, 18.5),
  "en-desvio": e("energia", 19.3, 18.5),
  "en-luz": e("energia", 21, 18.5),
  "en-disjuntor": e("energia", 23.4, 18.6),
  "en-dados": e("energia", 23.5, 22),
  "ca-fios": e("carga", 26.6, 21.5),
  "ca-lixo": e("carga", 30, 32.4),
  "ca-combustivel": e("carga", 26.6, 31.6),
  "co-fios": e("controle", 37, 15.5),
  "co-dados": e("controle", 39.5, 15.5),
  "co-o2": e("controle", 42.4, 16),
  "co-cartao": e("controle", 42.4, 20.2),
  "co-mapa": e("controle", 39.5, 19),
  "po-fios": e("ponte", 56, 12.5),
  "po-dados": e("ponte", 58.5, 12.5),
  "po-desvio": e("ponte", 56, 18.5),
  "po-rota": e("ponte", 60.4, 13.8),
  "po-direcao": e("ponte", 60.4, 17.2),
  "re-fios": e("refeitorio", 27, 0.6),
  "re-dados": e("refeitorio", 33, 0.6),
  "re-lixo": e("refeitorio", 39.4, 1.6),
  "vi-fios": e("vigia", 12.6, 19.4),
  "vi-desvio": e("vigia", 15.4, 19.4),
  "vi-cameras": e("vigia", 14, 14.6),
  "de-dados": e("defesa", 51.4, 3),
  "de-asteroides": e("defesa", 48.5, 4.7),
  "de-desvio": e("defesa", 46, 8.4),
  "ox-desvio": e("oxigenio", 42.6, 10.6),
  "ox-filtro": e("oxigenio", 42.6, 13.4),
  "ox-o2": e("oxigenio", 44.6, 10.5),
  "es-desvio": e("escudos", 51.4, 24),
  "es-escudos": e("escudos", 46, 29.4),
  "ra-dados": e("radio", 37.6, 30.2),
  "ra-desvio": e("radio", 42.4, 30.2),
  "ra-sinal": e("radio", 40, 33.4),
  "mn-alinhar": e("motornorte", 6.4, 6.8),
  "mn-combustivel": e("motornorte", 8.8, 9),
  "mn-desvio": e("motornorte", 12.4, 10.4),
  "ms-alinhar": e("motorsul", 6.4, 27.2),
  "ms-combustivel": e("motorsul", 8.8, 29.5),
  "ms-desvio": e("motorsul", 12.4, 23.6),
  "nu-sequencia": e("nucleo", 0.6, 14.2),
  "nu-memoria": e("nucleo", 0.6, 19.8),
  "nu-a": e("nucleo", 2.5, 12.6),
  "nu-b": e("nucleo", 2.5, 21.4),
  "ef-exame": e("enfermaria", 22.4, 14.6),
} as const satisfies Record<string, NaveEstacao>;
export type EstacaoId = keyof typeof NAVE_ESTACOES;
export const NAVE_USAR = 1.6;

export function estacao(id: unknown): NaveEstacao | undefined {
  return typeof id === "string" && Object.hasOwn(NAVE_ESTACOES, id) ? NAVE_ESTACOES[id as EstacaoId] : undefined;
}

// ---- dutos, portas e câmeras --------------------------------------------------------------------

export interface NaveDuto extends Vec2 {
  id: string;
  rede: string;
}
const d = (rede: string, id: string, x: number, z: number): NaveDuto => ({ id, rede, x, z });
export const NAVE_DUTOS: readonly NaveDuto[] = [
  d("a", "refeitorio", 39.2, 10.9),
  d("a", "controle", 36.8, 20.3),
  d("a", "corredor", 48.7, 20.5),
  d("b", "ponte-norte", 57.4, 13.4),
  d("b", "defesa", 51.2, 8.2),
  d("c", "ponte-sul", 57.4, 18),
  d("c", "escudos", 51.2, 29.2),
  d("d", "nucleo-norte", 4.2, 13.2),
  d("d", "motornorte", 12.2, 4),
  d("e", "nucleo-sul", 4.2, 21),
  d("e", "motorsul", 12.2, 30.2),
  d("f", "enfermaria", 23.2, 11),
  d("f", "vigia", 15.2, 15.8),
  d("f", "energia", 17.8, 24.2),
];
export const NAVE_DUTO_ALCANCE = 1.4;

/** Portas que a sabotagem fecha, por sala. */
export const NAVE_PORTAS: Readonly<Record<string, readonly (readonly [Vec2, Vec2])[]>> = {
  refeitorio: [seg(26, 5, 26, 8), seg(40, 4, 40, 7), seg(29, 12, 32, 12)],
  enfermaria: [seg(20, 10, 22, 10)],
  motornorte: [seg(13, 5, 13, 8), seg(7, 11, 10, 11)],
  motorsul: [seg(7, 23, 10, 23), seg(13, 27, 13, 30)],
  vigia: [seg(12, 16, 12, 18)],
  energia: [seg(19, 25, 21, 25)],
  carga: [seg(29, 20, 32, 20), seg(26, 27, 26, 30), seg(34, 24, 34, 27)],
};
function seg(ax: number, az: number, bx: number, bz: number): readonly [Vec2, Vec2] {
  return [
    { x: ax, z: az },
    { x: bx, z: bz },
  ];
}

/** O que cada câmera da Vigia mostra (só os corredores). */
export const NAVE_CAMERAS: readonly { id: string; nome: string; ret: Ret }[] = [
  { id: "norte", nome: "Corredor norte", ret: [15, 3.5, 25, 9.5] },
  { id: "oeste", nome: "Corredor oeste", ret: [3.5, 14, 13.5, 20] },
  { id: "central", nome: "Corredor central", ret: [27.5, 13, 37.5, 19] },
  { id: "leste", nome: "Corredor leste", ret: [45.5, 12, 55.5, 18] },
];

// ---- piso, paredes e colisão --------------------------------------------------------------------

export const dentro = (r: Ret, p: Vec2): boolean => p.x >= r[0] && p.x < r[2] && p.z >= r[1] && p.z < r[3];

const piso = new Uint8Array(NAVE_W * NAVE_H);
for (const [x0, z0, x1, z1] of [...NAVE_SALAS.map((s) => s.ret), ...NAVE_CORREDORES]) for (let z = z0; z < z1; z++) piso.fill(1, z * NAVE_W + x0, z * NAVE_W + x1);

export function naveTemPiso(x: number, z: number): boolean {
  return x >= 0 && z >= 0 && x < NAVE_W && z < NAVE_H && piso[Math.floor(z) * NAVE_W + Math.floor(x)] === 1;
}

/** Paredes: borda entre piso e vazio, com os trechos seguidos juntados. */
export const NAVE_PAREDES: readonly Wall[] = (() => {
  const out: Wall[] = [];
  const parede = (ax: number, az: number, bx: number, bz: number) => out.push({ a: { x: ax, z: az }, b: { x: bx, z: bz }, kind: "solid", height: 2.4 });
  for (let z = 0; z <= NAVE_H; z++)
    for (let x = 0, ini = -1; x <= NAVE_W; x++) {
      const borda = x < NAVE_W && naveTemPiso(x, z) !== naveTemPiso(x, z - 1);
      if (borda && ini < 0) ini = x;
      if (!borda && ini >= 0) {
        parede(ini, z, x, z);
        ini = -1;
      }
    }
  for (let x = 0; x <= NAVE_W; x++)
    for (let z = 0, ini = -1; z <= NAVE_H; z++) {
      const borda = z < NAVE_H && naveTemPiso(x, z) !== naveTemPiso(x - 1, z);
      if (borda && ini < 0) ini = z;
      if (!borda && ini >= 0) {
        parede(x, ini, x, z);
        ini = -1;
      }
    }
  return out;
})();

/** Paredes mais as portas fechadas agora. */
export function naveParedes(fechadas: readonly string[]): readonly Wall[] {
  if (!fechadas.length) return NAVE_PAREDES;
  return [...NAVE_PAREDES, ...fechadas.flatMap((s) => (NAVE_PORTAS[s] ?? []).map(([a, b]): Wall => ({ a, b, kind: "solid", height: 2.4 })))];
}

const VOLTA = Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), z: Math.sin((i * Math.PI) / 4) }));

/** Um corpo de raio `r` cabe aqui? (piso, móveis e portas fechadas) */
export function naveLivre(p: Vec2, fechadas: readonly string[] = [], r = NAVE_RAIO): boolean {
  if (!naveTemPiso(p.x, p.z)) return false;
  for (const v of VOLTA) if (!naveTemPiso(p.x + v.x * r, p.z + v.z * r)) return false;
  for (const m of NAVE_MOVEIS) {
    if ("ret" in m) {
      const dx = Math.max(m.ret[0] - p.x, 0, p.x - m.ret[2]);
      const dz = Math.max(m.ret[1] - p.z, 0, p.z - m.ret[3]);
      if (dx * dx + dz * dz < r * r) return false;
    } else if (Math.hypot(p.x - m.x, p.z - m.z) < m.r + r) return false;
  }
  for (const s of fechadas) for (const [a, b] of NAVE_PORTAS[s] ?? []) if (distToSegment(p, a, b) < r) return false;
  return true;
}

/** Quem está vivo pode ir de `de` a `para`? Se a porta fechou em cima da pessoa, ela consegue sair do vão. */
export function navePasso(de: Vec2, para: Vec2, fechadas: readonly string[] = []): boolean {
  if (!naveLivre(para) || wallBetween(naveParedes(fechadas), de, para)) return false;
  return !fechadas.length || naveLivre(para, fechadas) || !naveLivre(de, fechadas);
}

export function naveSala(p: Vec2): NaveSala | undefined {
  return NAVE_SALAS.find((s) => dentro(s.ret, p));
}

/** Lugares em volta da mesa do botão (início da partida e depois de cada reunião). */
export function naveLugar(i: number, n: number): Vec2 {
  const a = (i / Math.max(1, n)) * Math.PI * 2;
  return { x: NAVE_BOTAO.x + Math.cos(a) * 2.3, z: NAVE_BOTAO.z + Math.sin(a) * 2.3 };
}

/**
 * Contorno do que se vê de `o` até `raio`, cortado pelas paredes: um raio para cada ponta de parede
 * (e um fio de cada lado) e mais alguns em volta para a borda ficar redonda.
 */
export function naveVisao(o: Vec2, raio: number, paredes: readonly Wall[]): Vec2[] {
  const perto = paredes.filter((w) => distToSegment(o, w.a, w.b) <= raio);
  const angulos: number[] = [];
  for (let i = 0; i < 64; i++) angulos.push((i / 64) * Math.PI * 2 - Math.PI);
  for (const w of perto)
    for (const q of [w.a, w.b]) {
      const a = Math.atan2(q.z - o.z, q.x - o.x);
      angulos.push(a - 1e-4, a, a + 1e-4);
    }
  angulos.sort((a, b) => a - b);
  return angulos.map((a) => {
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let t = raio;
    for (const w of perto) {
      const ex = w.b.x - w.a.x;
      const ez = w.b.z - w.a.z;
      const det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const ax = w.a.x - o.x;
      const az = w.a.z - o.z;
      const ti = (ax * ez - az * ex) / det;
      const u = (ax * dz - az * dx) / det;
      if (ti > 0 && ti < t && u >= -1e-6 && u <= 1 + 1e-6) t = ti;
    }
    return { x: o.x + dx * t, z: o.z + dz * t };
  });
}
