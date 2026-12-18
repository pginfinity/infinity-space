import { beforeEach, describe, expect, it } from "vitest";
import { AGENTE_BASE, AGENTE_LOOP_MS, AGENTE_POLL_MS, AGENTE_STALE_MS, AGENTE_STOPS, NavGrid, agenteJobName, agenteNewDone, agenteParse, agentePhase, agenteStaysHome, agenteWalkAt, buildStationMap, type AgenteFila } from "@infinity/world";
import type { ActivityHost } from "../types.ts";
import { AgenteDeployActivity } from "./agente.ts";

/** Resposta do Supremacy no formato de `/api/deploys/agora`. */
const resposta = (over: Record<string, unknown> = {}) => ({
  agente: { ligado: true, vistoEm: "2026-12-03T15:00:00Z" },
  subindo: [],
  naFila: 0,
  aguardaGestor: 0,
  pausada: false,
  pergunta: false,
  ultimos: [{ id: "a1", client: "Grupo CHB", project: "chb-crm", status: "no_ar", terminadoEm: "2026-12-03T14:00:00Z" }],
  ...over,
});

describe("agente de deploy: regras", () => {
  it("valida a resposta do Supremacy e limpa os nomes", () => {
    const f = agenteParse(
      resposta({
        subindo: [{ id: "b1", client: "Kupper\n", project: "crm", desde: "2026-12-03T14:58:00Z" }, { client: "", project: "" }, null],
        naFila: 3,
        aguardaGestor: -1,
        ultimos: [{ id: "x", client: "Hollytec", project: "portal", status: "falhou", terminadoEm: "lixo" }, ...resposta().ultimos],
      }),
    )!;
    expect(f.jobs).toEqual([{ client: "Kupper", project: "crm", since: Date.parse("2026-12-03T14:58:00Z") }]);
    expect(f.queue).toBe(3);
    expect(f.waiting).toBe(0);
    expect(f.done.map((d) => [d.id, d.ok])).toEqual([["a1", true]]);
    expect(agenteParse({ clientes: [] })).toBeNull();
    expect(agenteParse(null)).toBeNull();
  });

  it("a fase segue o que mais importa para quem olha", () => {
    const f = agenteParse(resposta())!;
    const fase = (over: Partial<AgenteFila>) => agentePhase({ fila: { ...f, ...over }, at: 0 });
    expect(agentePhase({ fila: null, at: null })).toBe("offline");
    expect(agentePhase(undefined)).toBe("offline");
    expect(fase({ online: false, jobs: [{ client: "K", project: "crm", since: null }] })).toBe("off");
    expect(fase({ question: true, jobs: [{ client: "K", project: "crm", since: null }] })).toBe("question");
    expect(fase({ jobs: [{ client: "K", project: "crm", since: null }], paused: true })).toBe("working");
    expect(fase({ paused: true, queue: 2 })).toBe("paused");
    expect(fase({ waiting: 1 })).toBe("waiting");
    expect(fase({})).toBe("idle");
    expect(agenteJobName({ client: "Kupper", project: "" })).toBe("Kupper");
    expect(agenteJobName({ client: "Kupper", project: "crm" })).toBe("Kupper · crm");
  });

  it("só o que terminou depois da consulta anterior vira comemoração", () => {
    const antes = agenteParse(resposta())!;
    const depois = agenteParse(
      resposta({
        ultimos: [
          { id: "c3", client: "K", project: "p3", status: "falhou", terminadoEm: "2026-12-03T14:20:00Z" },
          { id: "c2", client: "K", project: "p2", status: "no_ar", terminadoEm: "2026-12-03T14:10:00Z" },
          ...resposta().ultimos,
        ],
      }),
    )!;
    expect(agenteNewDone(null, depois)).toEqual([]);
    expect(agenteNewDone(antes, depois).map((d) => [d.id, d.ok])).toEqual([
      ["c2", true],
      ["c3", false],
    ]);
    expect(agenteNewDone(depois, depois)).toEqual([]);
  });

  it("o robô fica no Dev Lab, num lugar livre e alcançável", () => {
    const map = buildStationMap();
    const o = map.objects.find((x) => x.type === "deploy-agent")!;
    expect(o.zoneId).toBe("dev");
    expect(o.interact?.action).toBe("use");
    const nav = NavGrid.fromMap(map);
    // A pessoa chega na frente dele (sul), vinda da porta do Dev Lab.
    const front = nav.nearestWalkable({ x: o.pos.x, z: o.pos.z + 1.1 }, 0.5);
    expect(front).not.toBeNull();
    expect(nav.findPath({ x: -19, z: -8 }, front!)).not.toBeNull();
  });
});

describe("agente de deploy: ronda", () => {
  const map = buildStationMap();
  const base = map.objects.find((x) => x.type === "deploy-agent")!;

  it("sai da base do mapa e o caminho fica em chão livre do Dev Lab", () => {
    expect(AGENTE_BASE).toEqual(base.pos);
    // A própria base bloqueia o chão; para o robô ela é a casa.
    const nav = NavGrid.fromMap({ ...map, objects: map.objects.filter((o) => o !== base) });
    const points = AGENTE_STOPS.flatMap((s) => s.path);
    let from = AGENTE_BASE;
    for (const to of points) {
      expect(nav.lineOfSight(from, to), `${JSON.stringify(from)} → ${JSON.stringify(to)}`).toBe(true);
      expect(to.x > -26 && to.x < -12 && to.z > -19 && to.z < -7).toBe(true);
      from = to;
    }
    expect(from).toEqual(AGENTE_BASE);
  });

  it("anda sem saltos a volta inteira, olha para onde deve e descansa na base", () => {
    const t0 = 1000 * AGENTE_LOOP_MS;
    let prev = agenteWalkAt(t0);
    let home = 0;
    for (let t = 100; t <= AGENTE_LOOP_MS; t += 100) {
      const p = agenteWalkAt(t0 + t);
      expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(0.1);
      if (p.home) {
        home += 100;
        expect(p).toMatchObject({ ...AGENTE_BASE, yaw: base.rot });
      }
      prev = p;
    }
    expect(home).toBeGreaterThan(11_000);
  });

  it("fica na base desligado, sem notícias, pausado ou numa pergunta; anda no resto", () => {
    expect((["off", "offline", "paused", "question"] as const).every(agenteStaysHome)).toBe(true);
    expect((["idle", "waiting", "working"] as const).some(agenteStaysHome)).toBe(false);
  });
});

describe("agente de deploy: atividade", () => {
  let now: number;
  let replies: unknown[];
  let urls: string[];
  let events: Array<{ ev: string; data: unknown }>;
  let dirty: number;
  const host = () =>
    ({
      changed: () => void dirty++,
      event: (_a: unknown, ev: string, data?: unknown) => void events.push({ ev, data }),
    }) as unknown as ActivityHost;
  const make = (supremacy: { url: string; token: string } | null = { url: "http://sup", token: "t" }) =>
    new AgenteDeployActivity(host(), {
      now: () => now,
      supremacy,
      fetch: async (url, init) => {
        urls.push(`${url} ${init.headers["X-Service-Token"]}`);
        const r = replies.shift();
        if (r instanceof Error) throw r;
        return { ok: r !== 401, status: r === 401 ? 401 : 200, json: async () => r };
      },
    });

  beforeEach(() => {
    now = Date.parse("2026-12-03T15:00:00Z");
    replies = [];
    urls = [];
    events = [];
    dirty = 0;
  });

  it("pergunta ao Supremacy a cada 15 s com o token de serviço e repassa a fila", async () => {
    const a = make();
    replies.push(resposta({ subindo: [{ id: "b1", client: "Kupper", project: "crm", desde: "2026-12-03T14:58:00Z" }], naFila: 2 }));
    a.tick();
    await Promise.resolve();
    await a.poll(); // o tique já está consultando: não pergunta duas vezes
    await new Promise((r) => setTimeout(r, 0));
    expect(urls).toEqual(["http://sup/api/deploys/agora t"]);
    expect(a.snapshot().fila?.jobs[0]?.client).toBe("Kupper");
    expect(a.snapshot().fila?.queue).toBe(2);
    expect(dirty).toBe(1);

    // mesma fila: não manda estado de novo
    now += AGENTE_POLL_MS - 1;
    a.tick();
    expect(urls).toHaveLength(1);
    now += 1;
    replies.push(resposta({ subindo: [{ id: "b1", client: "Kupper", project: "crm", desde: "2026-12-03T14:58:00Z" }], naFila: 2 }));
    a.tick();
    await new Promise((r) => setTimeout(r, 0));
    expect(urls).toHaveLength(2);
    expect(dirty).toBe(1);
  });

  it("comemora o que terminou entre uma consulta e outra, nunca na primeira", async () => {
    const a = make();
    replies.push(resposta());
    await a.poll();
    expect(events).toEqual([]);
    replies.push(resposta({ ultimos: [{ id: "n1", client: "Kupper", project: "crm", status: "no_ar", terminadoEm: "2026-12-03T14:59:00Z" }, ...resposta().ultimos] }));
    await a.poll();
    expect(events).toEqual([{ ev: "terminou", data: { client: "Kupper", project: "crm", ok: true } }]);
  });

  it("sem resposta boa há 2 min, fica sem notícias; e volta quando o Supremacy volta", async () => {
    const a = make();
    replies.push(resposta());
    await a.poll();
    expect(a.snapshot().fila).not.toBeNull();
    replies.push(new Error("fora do ar"), 401);
    await a.poll();
    await a.poll();
    expect(a.snapshot().fila).not.toBeNull();
    now += AGENTE_STALE_MS + 1;
    a.tick(); // dá como sumido e já pergunta de novo (sem resposta: nada muda)
    await new Promise((r) => setTimeout(r, 0));
    expect(a.snapshot().fila).toBeNull();
    const d = dirty;
    replies.push(resposta());
    await a.poll();
    expect(a.snapshot().fila).not.toBeNull();
    expect(dirty).toBe(d + 1);
    expect(events).toEqual([]);
  });

  it("sem Supremacy configurado, não pergunta nada", () => {
    const a = make(null);
    a.tick();
    expect(urls).toEqual([]);
    expect(a.snapshot()).toEqual({ fila: null, at: null });
  });
});
