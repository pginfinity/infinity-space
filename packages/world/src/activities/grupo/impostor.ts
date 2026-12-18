import type { Hearing } from "../../audio.ts";
import { SILENT, spatial, wallBetween } from "../../audio.ts";
import { dist, type Vec2 } from "../../geometry.ts";
import type { Wall } from "../../map/types.ts";
import type { EstacaoId } from "./nave.ts";

/**
 * Impostor na Estação: dedução social sem violência, jogada numa nave própria (nave.ts). A tripulação
 * faz tarefas (minijogos) pelas salas; os infiltrados "congelam" gente às escondidas, andam pelos dutos
 * e sabotam a nave. Quem acha alguém congelado reporta e começa uma reunião: conversa e votação.
 *
 * O que é segredo nunca vai no estado público: papel, tarefas, quem foi congelado e ainda não foi
 * achado e onde cada um está chegam só a quem pode saber (eventos "role" e "v").
 */

export const IMP_ID = "impostor";
export const IMP_KIND = "impostor";
/** Onde a sala abre (o terminal de missões fica no Átrio). */
export const IMP_ZONE = "atrio";
export const IMP_MIN_PLAYERS = 4;
export const IMP_MAX_PLAYERS = 10;
export const IMP_TAG_RANGE = 1.8;
export const IMP_REPORT_RANGE = 2.6;
/** Depois do início e de cada reunião, os infiltrados esperam isto antes de congelar. */
export const IMP_FIRST_TAG_MS = 15_000;
export const IMP_RESULT_MS = 7_000;
export const IMP_CHAT_MAX = 120;
export const IMP_CHAT_KEEP = 40;
/** Núcleo e oxigênio: tempo para consertar antes de a nave cair. */
export const IMP_CRITICO_MS = 45_000;
export const IMP_SAB_ESPERA_MS = 30_000;
export const IMP_PORTA_MS = 10_000;
export const IMP_PORTA_ESPERA_MS = 30_000;

export type ImpPhase = "idle" | "lobby" | "playing" | "meeting" | "result" | "final";
export type ImpRole = "crew" | "impostor";

// ---- ajustes da sala ----------------------------------------------------------------------------

/** Valores que quem abriu a sala pode escolher. */
export const IMP_AJUSTES = {
  /** 0 = conforme o número de pessoas. */
  infiltrados: { padrao: 0, opcoes: [0, 1, 2, 3] },
  tarefas: { padrao: 5, opcoes: [3, 4, 5, 6, 8] },
  velocidade: { padrao: 1, opcoes: [0.75, 1, 1.25, 1.5] },
  visaoTripulacao: { padrao: 1, opcoes: [0.5, 0.75, 1, 1.25, 1.5] },
  visaoInfiltrado: { padrao: 1.5, opcoes: [0.75, 1, 1.5, 2] },
  recarga: { padrao: 25, opcoes: [15, 20, 25, 30, 45] },
  emergencias: { padrao: 1, opcoes: [0, 1, 2, 3] },
  esperaEmergencia: { padrao: 30, opcoes: [15, 30, 45, 60] },
  discussao: { padrao: 15, opcoes: [0, 15, 30, 45] },
  votacao: { padrao: 60, opcoes: [30, 60, 90, 120] },
  /** 1 = ao expulsar alguém, dizer se era infiltrado. */
  revelar: { padrao: 1, opcoes: [0, 1] },
  /** 1 = não mostrar quem votou em quem. */
  anonimo: { padrao: 0, opcoes: [0, 1] },
} as const satisfies Record<string, { padrao: number; opcoes: readonly number[] }>;
export type ImpAjuste = keyof typeof IMP_AJUSTES;
export type ImpAjustes = Record<ImpAjuste, number>;

export function impAjustesPadrao(): ImpAjustes {
  return Object.fromEntries(Object.entries(IMP_AJUSTES).map(([k, v]) => [k, v.padrao])) as ImpAjustes;
}

export function impAjusteValido(chave: unknown, valor: unknown): chave is ImpAjuste {
  return typeof chave === "string" && Object.hasOwn(IMP_AJUSTES, chave) && (IMP_AJUSTES[chave as ImpAjuste].opcoes as readonly unknown[]).includes(valor);
}

// ---- tarefas ------------------------------------------------------------------------------------

/** Cada tipo é um minijogo. `passos`: em cada passo, a estação (ou as opções para sortear). */
export const IMP_TAREFAS = {
  cartao: { nome: "Passar o crachá", comum: true, passos: [["co-cartao"]] },
  fios: { nome: "Ligar os fios", comum: true, passos: [["en-fios", "ca-fios"], ["co-fios", "po-fios"], ["re-fios", "vi-fios"]] },
  dados: { nome: "Baixar e enviar dados", comum: false, passos: [["re-dados", "de-dados", "en-dados", "ra-dados", "po-dados"], ["co-dados"]] },
  desvio: { nome: "Desviar energia", comum: false, passos: [["en-desvio"], ["ox-desvio", "de-desvio", "es-desvio", "po-desvio", "ra-desvio", "mn-desvio", "ms-desvio", "vi-desvio"]] },
  asteroides: { nome: "Destruir asteroides", comum: false, passos: [["de-asteroides"]] },
  combustivel: { nome: "Abastecer os motores", comum: false, passos: [["ca-combustivel"], ["ms-combustivel"], ["ca-combustivel"], ["mn-combustivel"]] },
  lixo: { nome: "Esvaziar o lixo", comum: false, passos: [["re-lixo"], ["ca-lixo"]] },
  motores: { nome: "Alinhar os motores", comum: false, passos: [["mn-alinhar"], ["ms-alinhar"]] },
  escudos: { nome: "Ativar os escudos", comum: false, passos: [["es-escudos"]] },
  sequencia: { nome: "Destravar o núcleo", comum: false, passos: [["nu-sequencia"]] },
  memoria: { nome: "Reiniciar o núcleo", comum: false, passos: [["nu-memoria"]] },
  exame: { nome: "Fazer o exame médico", comum: false, passos: [["ef-exame"]] },
  rota: { nome: "Traçar a rota", comum: false, passos: [["po-rota"]] },
  direcao: { nome: "Estabilizar a direção", comum: false, passos: [["po-direcao"]] },
  disjuntor: { nome: "Calibrar o disjuntor", comum: false, passos: [["en-disjuntor"]] },
  filtro: { nome: "Limpar o filtro de ar", comum: false, passos: [["ox-filtro"]] },
} as const satisfies Record<string, { nome: string; comum: boolean; passos: readonly (readonly EstacaoId[])[] }>;
export type ImpTipoTarefa = keyof typeof IMP_TAREFAS;

/** Tempo mínimo que o servidor aceita entre abrir e terminar um passo (o exame é uma espera de verdade). */
export const impTempoMinimo = (t: ImpTipoTarefa): number => (t === "exame" ? 7_500 : 900);

export interface ImpTarefa {
  id: ImpTipoTarefa;
  passos: EstacaoId[];
  /** Passos prontos. Igual a `passos.length` = tarefa pronta. */
  feito: number;
}

const sorteia = <T>(l: readonly T[], rand: () => number): T => l[Math.floor(rand() * l.length)]!;
function embaralha<T>(l: readonly T[], rand: () => number): T[] {
  const out = [...l];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Tarefas de uma partida: uma comum, igual para todos, e o resto sorteado para cada pessoa. */
export function impSorteiaTarefas(pessoas: number, n: number, rand: () => number): ImpTarefa[][] {
  const tipos = Object.keys(IMP_TAREFAS) as ImpTipoTarefa[];
  const comum = sorteia(
    tipos.filter((t) => IMP_TAREFAS[t].comum),
    rand,
  );
  const resto = tipos.filter((t) => !IMP_TAREFAS[t].comum);
  return Array.from({ length: pessoas }, () =>
    [comum, ...embaralha(resto, rand).slice(0, n - 1)].map((id) => ({ id, passos: IMP_TAREFAS[id].passos.map((op) => sorteia<EstacaoId>(op, rand)), feito: 0 })),
  );
}

// ---- estado público -----------------------------------------------------------------------------

export interface ImpPlayer {
  id: string;
  name: string;
  /** Cor do traje (índice na paleta). */
  cor: number;
  /** O que todos sabem: quem foi congelado só aparece como fora na reunião seguinte. */
  alive: boolean;
  /** Já votou na reunião atual (sem dizer em quem). */
  voted: boolean;
  away?: boolean;
}

export type ImpSabotagem = "luz" | "radio" | "nucleo" | "oxigenio";
export const IMP_SABOTAGENS: readonly ImpSabotagem[] = ["luz", "radio", "nucleo", "oxigenio"];
export const impCritica = (t: ImpSabotagem | undefined): boolean => t === "nucleo" || t === "oxigenio";
/** Onde se conserta cada uma. Núcleo: as duas ao mesmo tempo. Oxigênio: as duas, em qualquer ordem. */
export const IMP_CONSERTO: Readonly<Record<ImpSabotagem, readonly EstacaoId[]>> = {
  luz: ["en-luz"],
  radio: ["ra-sinal"],
  nucleo: ["nu-a", "nu-b"],
  oxigenio: ["ox-o2", "co-o2"],
};

export type ImpMotivo = "tarefas" | "votos" | "congelados" | "nucleo" | "oxigenio";

export interface ImpState {
  phase: ImpPhase;
  game: number;
  owner: string | null;
  players: ImpPlayer[];
  ajustes: ImpAjustes;
  /** Quantos infiltrados há na partida. */
  impostors: number;
  progress: { done: number; total: number };
  /** Sabotagem em curso; `left` só nas que têm contagem. `prontos`: painéis já resolvidos ou segurados. */
  sabotagem: { tipo: ImpSabotagem; left: number; prontos: EstacaoId[] } | null;
  /** Salas com as portas fechadas. */
  portas: string[];
  /** Falta isto (ms) para o botão de emergência valer. */
  emergenciaEm: number;
  meeting: { by: string; reason: "report" | "emergency"; body: string | null; votando: boolean; chat: { name: string; text: string }[] } | null;
  result: { ejected: string | null; cor: number; wasImpostor: boolean | null; tie: boolean; restam: number | null; votos: { de: string; em: string }[] | null } | null;
  /** `impostors`: ids. */
  final: { winner: ImpRole; impostors: string[]; motivo: ImpMotivo } | null;
  left: number;
  duration: number;
}

// ---- eventos só para a pessoa -------------------------------------------------------------------

/** "role": tudo que é só meu. */
export interface ImpRoleEvent {
  game: number;
  role: ImpRole;
  /** Ids dos outros infiltrados (só para infiltrados). */
  partners: string[];
  tarefas: ImpTarefa[];
  alive: boolean;
  /** Reuniões de emergência que ainda posso chamar. */
  emergencias: number;
  /** Falta isto (ms) para congelar de novo, sabotar de novo. */
  tagIn: number;
  sabIn: number;
  /** Duto onde estou escondido. */
  duto: string | null;
}

/** Sinais de cada pessoa em "v": soma de bits. */
export const IMP_ANDANDO = 1;
export const IMP_ESQUERDA = 2;
export const IMP_FANTASMA = 4;

/** "v": o que eu vejo e ouço agora (15 vezes por segundo, só o que está à vista). */
export interface ImpVista {
  /** Pessoas: id, x, z, sinais. */
  p: [string, number, number, number][];
  /** Gente congelada: id, x, z. */
  b: [string, number, number][];
  /** Vozes: id, volume (0 a 1), abafada. */
  h: [string, number, boolean][];
  /** Alguém está olhando as câmeras (a luz delas pisca). */
  c: boolean;
  /** Só para quem está nas câmeras. */
  cam?: { p: [string, number, number, number][]; b: [string, number, number][] };
  /** Só para quem está no mapa do Controle: quantos por sala. */
  mapa?: Record<string, number>;
}

// ---- regras -------------------------------------------------------------------------------------

/** Quantos infiltrados para esse número de pessoas (`pedido` 0 = automático). Nunca metade ou mais. */
export function impImpostorCount(players: number, pedido = 0): number {
  return Math.max(1, Math.min(pedido || (players >= 7 ? 2 : 1), Math.floor((players - 1) / 2)));
}

/** Sorteia os infiltrados. */
export function impPickImpostors(ids: readonly string[], rand: () => number, pedido = 0): string[] {
  return embaralha(ids, rand).slice(0, Math.min(impImpostorCount(ids.length, pedido), Math.max(0, ids.length - 1)));
}

/**
 * Apuração: maioria simples dos votos dados ganha; empate (ou "pular" na frente) não tira ninguém.
 * `votes` mapeia quem votou → em quem ("skip" para pular).
 */
export function impTally(votes: ReadonlyMap<string, string>): { ejected: string | null; tie: boolean; counts: Map<string, number> } {
  const counts = new Map<string, number>();
  for (const v of votes.values()) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let bestN = 0;
  let tie = false;
  for (const [k, n] of counts) {
    if (n > bestN) {
      best = k;
      bestN = n;
      tie = false;
    } else if (n === bestN) tie = true;
  }
  if (!best || tie || best === "skip") return { ejected: null, tie, counts };
  return { ejected: best, tie: false, counts };
}

/** Quem venceu, se alguém venceu. */
export function impWinner(alive: { crew: number; impostors: number }, tasks: { done: number; total: number }): ImpRole | null {
  if (alive.impostors === 0) return "crew";
  if (tasks.total > 0 && tasks.done >= tasks.total) return "crew";
  if (alive.impostors >= alive.crew) return "impostor";
  return null;
}

/** Dá para ver `alvo` de `de`? */
export function impVe(de: Vec2, alvo: Vec2, raio: number, paredes: readonly Wall[]): boolean {
  return dist(de, alvo) <= raio && !wallBetween(paredes, de, alvo);
}

const CHEIO: Hearing = Object.freeze({ mode: "clear", gain: 1, muffled: false });

/**
 * Quanto `ouve` escuta `fala` dentro da nave. Congelado só é ouvido por congelado. Vivo é ouvido por
 * proximidade durante a partida e por todos na reunião.
 */
export function impVoz(ouve: Vec2 & { alive: boolean }, fala: Vec2 & { alive: boolean }, jogando: boolean, paredes: readonly Wall[]): Hearing {
  if (!fala.alive) return ouve.alive ? SILENT : CHEIO;
  return jogando ? spatial(paredes, ouve, fala) : CHEIO;
}
