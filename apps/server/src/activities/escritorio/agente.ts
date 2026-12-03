import {
  AGENTE_ID,
  AGENTE_KIND,
  AGENTE_POLL_MS,
  AGENTE_STALE_MS,
  agenteNewDone,
  agenteParse,
  type AgenteFila,
  type AgenteState,
  type AgenteTerminou,
} from "@infinity/world";
import type { Activity, ActivityHost } from "../types.ts";

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface AgenteOpts {
  /** O mesmo token de serviço só de leitura do painel; sem ele, o robô fica "sem notícias". */
  supremacy?: { url: string; token: string } | null;
  now?: () => number;
  fetch?: Fetch;
}

/**
 * Agente de deploy do Supremacy, o robô do Dev Lab. Pergunta ao Supremacy a cada 15 s o que a fila
 * de produção faz agora e repassa para todo mundo (o estado é pequeno: até 4 projetos subindo,
 * contagens e os 5 últimos que terminaram). Nada para pedir: a interação só abre o cartão no cliente.
 *
 * Evento para todos: `terminou` AgenteTerminou quando um deploy termina (o robô comemora ou lamenta).
 */
export class AgenteDeployActivity implements Activity {
  readonly id = AGENTE_ID;
  readonly kind = AGENTE_KIND;
  private state: AgenteState = { fila: null, at: null };
  private readonly now: () => number;
  private nextPoll = 0;
  private polling = false;
  private warned = false;
  /** Última resposta boa, mesmo depois de dar o Supremacy como sumido (para não comemorar de novo). */
  private last: AgenteFila | null = null;

  constructor(
    private readonly host: ActivityHost,
    private readonly opts: AgenteOpts = {},
  ) {
    this.now = opts.now ?? Date.now;
  }

  snapshot(): AgenteState {
    return this.state;
  }

  handle(): void {}

  tick(): void {
    const now = this.now();
    // Sem notícias há 2 min: o robô não finge que sabe.
    if (this.state.fila && this.state.at !== null && now - this.state.at > AGENTE_STALE_MS) {
      this.state = { fila: null, at: this.state.at };
      this.host.changed(this);
    }
    if (this.opts.supremacy && now >= this.nextPoll) {
      this.nextPoll = now + AGENTE_POLL_MS;
      void this.poll();
    }
  }

  async poll(): Promise<void> {
    const sup = this.opts.supremacy;
    if (!sup || this.polling) return;
    this.polling = true;
    try {
      const f = this.opts.fetch ?? (fetch as unknown as Fetch);
      const r = await f(`${sup.url}/api/deploys/agora`, { headers: { "X-Service-Token": sup.token }, signal: AbortSignal.timeout(10_000) });
      const fila = r.ok ? agenteParse(await r.json()) : null;
      if (!fila) {
        if (!this.warned) console.warn(`[agente] o Supremacy respondeu ${r.status} em /api/deploys/agora`);
        this.warned = true;
        return;
      }
      this.warned = false;
      for (const d of agenteNewDone(this.last, fila)) {
        this.host.event(this, "terminou", { client: d.client, project: d.project, ok: d.ok } satisfies AgenteTerminou);
      }
      this.last = fila;
      const changed = JSON.stringify(fila) !== JSON.stringify(this.state.fila);
      this.state = { fila, at: this.now() };
      // `at` muda a cada resposta, mas só vale mandar quando a fila mudou (ou voltou de "sem notícias").
      if (changed) this.host.changed(this);
    } catch {
      // Supremacy fora do ar: fica o último estado até virar "sem notícias".
    } finally {
      this.polling = false;
    }
  }
}
