import { escClean } from "./common.ts";

/**
 * Agente de deploy do Supremacy no Dev Lab: o robô na janela norte (objeto `deploy-agent`, ao lado
 * do berço do foguete) mostra o que a fila de produção faz agora. O servidor do Space pergunta ao
 * Supremacy (`/api/deploys/agora`, token de serviço só de leitura) e repassa. Vai só cliente, projeto,
 * horário e contagem: quem pediu o deploy não entra (presença, não vigilância).
 */

export const AGENTE_ID = "agente-deploy";
export const AGENTE_KIND = "deploy-agent";
/** De quanto em quanto tempo o servidor pergunta ao Supremacy. */
export const AGENTE_POLL_MS = 15_000;
/** Sem resposta boa do Supremacy há este tempo, o robô diz que está sem notícias. */
export const AGENTE_STALE_MS = 2 * 60_000;
/** Quanto tempo o robô comemora (ou lamenta) um deploy que acabou de terminar. */
export const AGENTE_REACT_MS = 6000;
/** Projetos subindo juntos que o robô lista (o Supremacy sobe até 4). */
export const AGENTE_JOBS_MAX = 4;
const NAME_MAX = 40;

export interface AgenteJob {
  client: string;
  project: string;
  /** Quando começou a subir (ms), ou null se o Supremacy não disse. */
  since: number | null;
}

export interface AgenteDone {
  id: string;
  client: string;
  project: string;
  ok: boolean;
  at: number;
}

export interface AgenteFila {
  /** A sessão do agente de deploy bateu no Supremacy nos últimos 2 minutos. */
  online: boolean;
  jobs: AgenteJob[];
  /** Pedidos esperando a vez. */
  queue: number;
  /** Pedidos parados esperando a liberação do gestor. */
  waiting: number;
  /** Fila pausada (VPS sem folga). */
  paused: boolean;
  /** O agente parou numa pergunta e espera resposta de gente. */
  question: boolean;
  /** Últimos que terminaram, do mais novo para o mais antigo. */
  done: AgenteDone[];
}

export interface AgenteState {
  /** null: o Space não tem o Supremacy (sem configuração, fora do ar ou sem notícias há 2 min). */
  fila: AgenteFila | null;
  /** Quando chegou a última resposta boa (ms). */
  at: number | null;
}

/** Evento "terminou" (para todos): um deploy acabou de terminar. */
export interface AgenteTerminou {
  client: string;
  project: string;
  ok: boolean;
}

export type AgentePhase = "offline" | "off" | "question" | "paused" | "working" | "waiting" | "idle";

const time = (v: unknown): number | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};
const count = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? Math.min(v, 999) : 0);

/** Valida a resposta do Supremacy (`/api/deploys/agora`). Resposta sem a forma esperada vira null. */
export function agenteParse(data: unknown): AgenteFila | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const agente = d.agente as { ligado?: unknown } | undefined;
  if (!agente || typeof agente !== "object" || !Array.isArray(d.subindo) || !Array.isArray(d.ultimos)) return null;
  const jobs = (d.subindo as Array<Record<string, unknown> | null>)
    .map((j) => ({ client: escClean(j?.client, NAME_MAX), project: escClean(j?.project, NAME_MAX), since: time(j?.desde) }))
    .filter((j) => j.client || j.project)
    .slice(0, AGENTE_JOBS_MAX);
  const done = (d.ultimos as Array<Record<string, unknown> | null>)
    .map((u) => ({
      id: escClean(u?.id, 40),
      client: escClean(u?.client, NAME_MAX),
      project: escClean(u?.project, NAME_MAX),
      ok: u?.status === "no_ar",
      at: time(u?.terminadoEm) ?? NaN,
    }))
    .filter((u) => u.id && Number.isFinite(u.at) && (u.client || u.project))
    .slice(0, 5);
  return {
    online: agente.ligado === true,
    jobs,
    queue: count(d.naFila),
    waiting: count(d.aguardaGestor),
    paused: d.pausada === true,
    question: d.pergunta === true,
    done,
  };
}

/**
 * Deploys que terminaram desde a consulta anterior (para o robô reagir). Sem consulta anterior,
 * nenhum: religar o servidor não comemora de novo o que já tinha subido.
 */
export function agenteNewDone(prev: AgenteFila | null, next: AgenteFila): AgenteDone[] {
  if (!prev) return [];
  const seen = new Set(prev.done.map((d) => d.id));
  const newest = prev.done[0]?.at ?? -Infinity;
  return next.done.filter((d) => !seen.has(d.id) && d.at >= newest).reverse();
}

/** O que o robô está fazendo, na ordem do que mais importa para quem olha. */
export function agentePhase(s: AgenteState | undefined): AgentePhase {
  const f = s?.fila;
  if (!f) return "offline";
  if (!f.online) return "off";
  if (f.question) return "question";
  if (f.jobs.length) return "working";
  if (f.paused) return "paused";
  if (f.queue || f.waiting) return "waiting";
  return "idle";
}

/** "Kupper · CRM" (sem o separador quando falta um dos dois). */
export function agenteJobName(j: { client: string; project: string }): string {
  return [j.client, j.project].filter(Boolean).join(" · ");
}
