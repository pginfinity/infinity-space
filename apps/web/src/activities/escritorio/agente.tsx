import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { AnimatePresence, motion } from "motion/react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ServerCog, X } from "lucide-react";
import {
  AGENTE_ID,
  AGENTE_KIND,
  AGENTE_REACT_MS,
  agenteJobName,
  agentePhase,
  agenteStaysHome,
  agenteWalkAt,
  type AgentePhase,
  type AgentePose,
  type AgenteState,
  type AgenteTerminou,
  type Lens,
  type MapObject,
  type Vec2,
} from "@infinity/world";
import { actState, useAct, type ActivityClient, type DynamicTarget } from "../registry.ts";
import { Html } from "../../scene/Html.tsx";
import { Builder, C, T as Tones, lit, mix } from "../../scene/furniture/core.ts";
import { registerSynth, sfx } from "../../audio/sfx.ts";
import { useApp } from "../../state/store.ts";
import { self } from "../../world/registry.ts";
import { world } from "../../world/world.ts";
import { burst } from "../grupo/fx.tsx";
import { serverNow } from "../vivo/clock.ts";
import { deferScene, focusSoon, selfNear, timeAgo, useEscape } from "./shared.tsx";
import { tone } from "./synth.ts";
import { T } from "./strings.ts";

/**
 * Agente de deploy do Supremacy, o robô que anda pelo Dev Lab (a base fica na janela norte, ao lado do berço do foguete).
 * O servidor repassa o que a fila de produção faz agora; aqui o robô mostra num balão, trabalha
 * numa tela holográfica enquanto algo sobe, comemora quando termina e cochila quando está desligado.
 * E perto dele abre o cartão da fila. Também aparece no minimapa (AgenteMapLayer).
 */

const useAgenteUi = create<{ open: boolean }>(() => ({ open: false }));
/** Reação ao último deploy que terminou (lida pela cena, fora do React). */
const react = { at: -Infinity, ok: true, name: "" };

let spotObj: MapObject | null | undefined;
function spot(): MapObject | null {
  if (spotObj === undefined) spotObj = world().map.objects.find((o) => o.type === "deploy-agent") ?? null;
  return spotObj;
}

/** Onde o robô está agora (escrito pela cena a cada quadro; null antes de ela montar). */
let where: AgentePose | null = null;
/** Posição do robô, ou a base enquanto a cena não montou. */
const robotPos = (): Vec2 | undefined => where ?? spot()?.pos;

/** Linha curta do balão: o que o robô faz agora. */
export function agenteLine(s: AgenteState | undefined): string {
  const ph = agentePhase(s);
  const f = s?.fila;
  if (ph === "working" && f) return T.agente.working(agenteJobName(f.jobs[0]!), f.jobs.length - 1);
  if (ph === "waiting" && f) return T.agente.waitingLine(f.queue, f.waiting);
  return T.agente.line[ph] ?? "";
}

const openCard = () => {
  useApp.getState().togglePeople(false);
  useAgenteUi.setState({ open: true });
};
const robotTarget: DynamicTarget = { key: "agente-deploy", point: { x: 0, z: 0 }, radius: 2, label: T.agente.action, run: openCard };

export const agenteDeploy: ActivityClient = {
  name: "escritorio/agente",
  kinds: [AGENTE_KIND],
  objects: ["deploy-agent"],
  label: () => T.agente.action,
  use: openCard,
  // Fora da base, o E vale ao lado do robô (na base, vale o objeto do mapa).
  targets: () => {
    if (!where || where.home) return [];
    robotTarget.point = { x: where.x, z: where.z };
    return [robotTarget];
  },
  onEvent: (e) => {
    if (e.ev !== "terminou") return;
    const d = e.data as AgenteTerminou;
    react.at = performance.now();
    react.ok = d.ok;
    react.name = agenteJobName(d);
    const p = robotPos();
    if (!p) return;
    const at = { x: p.x, z: p.z };
    sfx(d.ok ? "agente-ok" : "agente-falhou", { at, range: 12, volume: 0.45 });
    // Confete só para quem está vendo o robô (o painel do Átrio já avisa todo mundo).
    if (d.ok && selfNear(at, 10)) burst(at, 2.2, 1.1);
  },
  Overlay: AgenteOverlay,
  Scene: deferScene(AgenteScene, 1300),
};

// ---- cartão da fila -----------------------------------------------------------------------

function AgenteOverlay() {
  const open = useAgenteUi((s) => s.open);
  return <AnimatePresence>{open && <AgenteDialog />}</AnimatePresence>;
}

function AgenteDialog() {
  const state = useAct<AgenteState>(AGENTE_ID);
  const [now, setNow] = useState(() => Date.now());
  const closeBtn = useRef<HTMLButtonElement>(null);
  const close = () => useAgenteUi.setState({ open: false });

  useEffect(() => focusSoon(closeBtn.current), []);
  useEscape(close);
  // Fecha quando a pessoa sai de onde abriu (o robô continua andando enquanto ela lê).
  useEffect(() => {
    const from = { x: self.x, z: self.z };
    const id = window.setInterval(() => {
      setNow(Date.now());
      if (!selfNear(from, 3)) close();
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  const ph = agentePhase(state);
  const f = state?.fila ?? null;
  const notice = ph === "off" ? T.agente.off : ph === "offline" ? T.agente.offline : ph === "question" ? T.agente.question : f?.paused ? T.agente.paused : null;

  return (
    <motion.aside
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="glass pointer-events-auto absolute right-3 top-16 z-20 flex max-h-[calc(100%-260px)] w-[min(360px,calc(100vw-24px))] flex-col overflow-hidden rounded-[var(--radius-panel)]"
      role="dialog"
      aria-label={T.agente.title}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
        e.stopPropagation();
      }}
    >
      <header className="flex items-center justify-between border-b border-offwhite/8 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <ServerCog className="size-4 text-slate" aria-hidden />
          <h2 className="font-display text-sm font-medium uppercase tracking-[0.1em]">{T.agente.title}</h2>
        </div>
        <button ref={closeBtn} type="button" onClick={close} className="rounded-lg p-2 text-slate hover:bg-offwhite/8 hover:text-offwhite" aria-label={T.close}>
          <X className="size-4" />
        </button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <div className="flex items-center gap-2.5" role="status" aria-live="polite">
          <span className={`size-2.5 shrink-0 rounded-full ${DOT[ph]}`} aria-hidden />
          <p className="text-sm font-semibold">{agenteLine(state)}</p>
        </div>
        {notice && <p className="rounded-xl bg-offwhite/5 px-3 py-2 text-xs text-offwhite/85">{notice}</p>}

        {f && (
          <>
            <section aria-label={T.agente.up}>
              <h3 className="label-caps mb-1.5">{T.agente.up}</h3>
              {f.jobs.length ? (
                <ul className="space-y-1 text-sm">
                  {f.jobs.map((j) => (
                    <li key={agenteJobName(j)} className="flex items-center justify-between gap-3">
                      <span className="truncate">{agenteJobName(j)}</span>
                      {j.since !== null && <span className="shrink-0 text-xs text-slate">{T.agente.since(timeAgo(j.since, now))}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate">{T.agente.upEmpty}</p>
              )}
            </section>

            <section aria-label={T.agente.queue}>
              <h3 className="label-caps mb-1.5">{T.agente.queue}</h3>
              <p className="text-sm">{T.agente.queueCount(f.queue)}</p>
              {f.waiting > 0 && <p className="mt-1 text-xs text-slate">{T.agente.waiting(f.waiting)}</p>}
            </section>

            {f.done.length > 0 && (
              <section aria-label={T.agente.done}>
                <h3 className="label-caps mb-1.5">{T.agente.done}</h3>
                <ul className="space-y-1 text-sm">
                  {f.done.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-3">
                      <span className="truncate">{agenteJobName(d)}</span>
                      <span className={`shrink-0 text-xs ${d.ok ? "text-slate" : "text-offwhite"}`}>
                        {d.ok ? T.agente.ok : T.agente.failed} · {timeAgo(d.at, now)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        <p className="text-[11px] text-slate">{T.agente.hint}</p>
      </div>
    </motion.aside>
  );
}

/** Cor do pontinho de estado (no cartão). Laranja só para a pergunta: é o que pede gente. */
const DOT: Record<AgentePhase, string> = {
  offline: "bg-slate/60",
  off: "bg-slate",
  question: "bg-orange",
  paused: "bg-[#E8B44A]",
  working: "bg-signal animate-pulse",
  waiting: "bg-sky",
  idle: "bg-[#3FAE7A]",
};

// ---- minimapa -----------------------------------------------------------------------------

/** Cor da borda do robô no minimapa, pelo estado (a mesma lógica da luz da antena). */
const MAP_EDGE: Record<AgentePhase, string> = {
  offline: C.slate,
  off: C.slate,
  question: C.orange,
  paused: C.gold,
  waiting: C.gold,
  working: C.signal,
  idle: C.green,
};

/**
 * O robô no minimapa: uma telinha escura de borda acesa (as pessoas são bolinhas, e a sua é azul),
 * com a cor do estado; pisca quando sobe algo.
 */
export function AgenteMapLayer({ rim, parchment }: { rim: string; parchment?: boolean }) {
  const state = useAct<AgenteState>(AGENTE_ID);
  const ref = useRef<SVGGElement>(null);
  const o = spot();
  // Acompanha o robô fora do React, como os pontinhos das pessoas.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const p = robotPos();
      if (p) ref.current?.setAttribute("transform", `translate(${p.x} ${p.z})`);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  if (!o) return null;
  const ph = agentePhase(state);
  return (
    <g ref={ref} pointerEvents="none">
      <title>{`${T.agente.name}: ${agenteLine(state)}`}</title>
      <rect x={-0.75} y={-0.6} width={1.5} height={1.2} rx={0.28} fill={parchment ? rim : C.navyDeep} stroke={parchment ? "#5B3A1E" : MAP_EDGE[ph]} strokeWidth={0.34}>
        {ph === "working" && !parchment && <animate attributeName="stroke-opacity" values="1;0.35;1" dur="1.4s" repeatCount="indefinite" />}
      </rect>
    </g>
  );
}

// ---- modelo -------------------------------------------------------------------------------

interface AgenteModel {
  root: THREE.Group;
  /** Corpo que flutua sobre a base. */
  body: THREE.Group;
  head: THREE.Group;
  eyes: THREE.Group;
  eyeMat: THREE.MeshBasicMaterial;
  bulb: THREE.Mesh;
  arms: [THREE.Group, THREE.Group];
  holo: THREE.Group;
  bar: THREE.Mesh;
  dispose(): void;
}

const HOVER = 0.22;
const SCALE = 1.2;

function buildAgente(): AgenteModel {
  const owned: Array<THREE.BufferGeometry | THREE.Material> = [];
  const keep = (b: Builder, into: THREE.Object3D) => {
    for (const p of b.finish().parts) {
      owned.push(p.geometry);
      into.add(new THREE.Mesh(p.geometry, p.material));
    }
  };
  const root = new THREE.Group();
  root.name = "agente-deploy";
  // Modelo feito em ~1 m; um pouco maior, para não sumir ao lado dos avatares.
  root.scale.setScalar(SCALE);
  const body = new THREE.Group();
  root.add(body);

  // tronco: cápsula azul-marinho com peito claro e a faixa azul do "deploy"
  const torso = new Builder();
  torso.lathe(C.navy, [[0, 0], [0.1, 0.005], [0.17, 0.05], [0.2, 0.16], [0.2, 0.36], [0.17, 0.46], [0.08, 0.5], [0, 0.5]], 0, 0, 0, { seg: 26 });
  torso.box(C.offwhite, 0.24, 0.2, 0.06, 0, 0.27, 0.17, { r: 0.04 });
  torso.box(lit(C.signal), 0.16, 0.022, 0.01, 0, 0.33, 0.2, { r: 0 });
  torso.box(Tones.steelDark, 0.12, 0.05, 0.01, 0, 0.23, 0.2, { r: 0.01 });
  // propulsor embaixo (é o que o faz flutuar)
  torso.cyl(Tones.steel, 0.07, 0.08, 0, -0.02, 0, { rt: 0.1, seg: 16 });
  torso.cyl(lit(mix(C.signal, C.offwhite, 0.3)), 0.055, 0.012, 0, -0.065, 0, { seg: 16 });
  keep(torso, body);

  // cabeça: tela larga (o rosto) num capacete de quina arredondada
  const head = new THREE.Group();
  head.position.set(0, 0.62, 0);
  body.add(head);
  const helm = new Builder();
  helm.box(C.offwhite, 0.36, 0.25, 0.27, 0, 0, 0, { r: 0.07 });
  helm.box(C.navyDeep, 0.3, 0.17, 0.02, 0, -0.005, 0.13, { r: 0.04 });
  for (const s of [-1, 1]) helm.cyl(C.navy, 0.045, 0.03, s * 0.19, 0, 0, { rz: Math.PI / 2, seg: 14 });
  helm.cyl(C.graphite, 0.008, 0.12, 0.1, 0.18, -0.03, { seg: 8 });
  keep(helm, head);
  // olhos (barrinhas acesas na tela)
  const eyeMat = new THREE.MeshBasicMaterial({ color: C.signal, toneMapped: false });
  const eyeGeo = new THREE.CapsuleGeometry(0.018, 0.035, 4, 8);
  owned.push(eyeMat, eyeGeo);
  const eyes = new THREE.Group();
  eyes.position.set(0, 0, 0.142);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.position.set(s * 0.065, 0, 0);
    eyes.add(e);
  }
  head.add(eyes);
  // luz de estado na ponta da antena
  const bulbGeo = new THREE.SphereGeometry(0.026, 12, 10);
  const bulbMat = new THREE.MeshBasicMaterial({ color: C.sky, toneMapped: false });
  owned.push(bulbGeo, bulbMat);
  const bulb = new THREE.Mesh(bulbGeo, bulbMat);
  bulb.position.set(0.1, 0.25, -0.03);
  head.add(bulb);

  // braços (giram no ombro) com mãos redondas
  const arms: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  arms.forEach((g, i) => {
    const s = i === 0 ? 1 : -1;
    g.position.set(s * 0.215, 0.38, 0);
    const a = new Builder();
    a.sph(C.navy, 0.05, 0, 0, 0, { seg: 12 });
    a.rod(Tones.steel, 0.022, 0, 0, 0, s * 0.03, -0.2, 0.02, { seg: 8 });
    a.sph(C.offwhite, 0.045, s * 0.03, -0.23, 0.02, { seg: 12 });
    keep(a, g);
    body.add(g);
  });

  // tela holográfica de trabalho, na frente do peito (só aparece quando sobe algo)
  const holo = new THREE.Group();
  holo.position.set(0, 0.3, 0.34);
  holo.rotation.x = -0.55;
  const panelGeo = new THREE.PlaneGeometry(0.46, 0.26);
  const panelMat = new THREE.MeshBasicMaterial({ color: C.signal, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  const lineMat = new THREE.MeshBasicMaterial({ color: mix(C.signal, C.offwhite, 0.5), transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false });
  const lineGeo = new THREE.PlaneGeometry(1, 0.016);
  owned.push(panelGeo, panelMat, lineMat, lineGeo);
  holo.add(new THREE.Mesh(panelGeo, panelMat));
  for (let i = 0; i < 4; i++) {
    const l = new THREE.Mesh(lineGeo, lineMat);
    l.scale.x = [0.3, 0.22, 0.34, 0.16][i]!;
    l.position.set(-0.2 + l.scale.x / 2, 0.08 - i * 0.04, 0.002);
    holo.add(l);
  }
  const bar = new THREE.Mesh(lineGeo, lineMat);
  bar.position.set(-0.2, -0.09, 0.002);
  bar.scale.y = 1.6;
  holo.add(bar);
  holo.visible = false;
  body.add(holo);

  return { root, body, head, eyes, eyeMat, bulb, arms, holo, bar, dispose: () => owned.forEach((o) => o.dispose()) };
}

// ---- no mundo -----------------------------------------------------------------------------

const COLORS = {
  signal: new THREE.Color(C.signal),
  sky: new THREE.Color(C.sky),
  slate: new THREE.Color(C.slate),
  dim: new THREE.Color(mix(C.slate, C.navyDeep, 0.6)),
  gold: new THREE.Color(C.gold),
  orange: new THREE.Color(C.orange),
  green: new THREE.Color(C.green),
  red: new THREE.Color(C.red),
};

function AgenteScene({ lens }: { lens: Lens }) {
  const state = useAct<AgenteState>(AGENTE_ID);
  const model = useMemo(buildAgente, []);
  const label = useRef<HTMLDivElement>(null);
  const anim = useRef({ lean: 0, sleep: 0, look: 0, yaw: 0, y: 0 });
  /** Parado na base; null até chegar o primeiro estado do servidor. */
  const resting = useRef<boolean | null>(null);
  const o = spot();
  // Reação: o balão diz o que terminou durante a comemoração.
  const [reacting, setReacting] = useState<string | null>(null);

  useEffect(
    () => () => {
      model.dispose();
      where = null;
    },
    [model],
  );

  useFrame((_, dt) => {
    const s = actState<AgenteState>(AGENTE_ID);
    const ph = agentePhase(s);
    const t = performance.now() / 1000;
    const since = performance.now() - react.at;
    const cheering = since < AGENTE_REACT_MS;
    const happy = cheering && react.ok;
    const sad = cheering && !react.ok;
    const a = anim.current;

    // Ronda: só para (ou volta a andar) quando a volta passa pela base, para nunca dar salto.
    // shortcut: quem entra no meio de uma parada pode ver o robô em outro ponto por até uma volta;
    // se incomodar, o servidor passa a mandar a hora em que a ronda parou.
    const first = !where;
    where = agenteWalkAt(serverNow(), where ?? undefined);
    if (s && (resting.current === null || where.home)) resting.current = agenteStaysHome(ph);
    if (o && resting.current !== false) Object.assign(where, { x: o.pos.x, z: o.pos.z, yaw: o.rot, moving: false, home: true });
    const k = first ? 1 : 1 - Math.exp(-dt * 6);
    a.yaw += Math.atan2(Math.sin(where.yaw - a.yaw), Math.cos(where.yaw - a.yaw)) * k;
    // sobe na base (6,6 cm) ao chegar perto
    a.y += ((o && Math.hypot(where.x - o.pos.x, where.z - o.pos.z) < 0.6 ? 0.066 : 0) - a.y) * k;
    model.root.position.set(where.x, a.y, where.z);
    model.root.rotation.y = Math.PI - a.yaw;

    const asleep = where.home && (ph === "off" || ph === "offline");
    const working = ph === "working" && !cheering;
    a.sleep += ((asleep || sad ? 1 : 0) - a.sleep) * (1 - Math.exp(-dt * 2));

    // flutua (mais baixo e quase parado quando cochila); pula de alegria quando sobe
    const jump = happy ? Math.abs(Math.sin((since / 1000) * Math.PI * 2.2)) * 0.18 * (1 - since / AGENTE_REACT_MS) : 0;
    model.body.position.y = HOVER - a.sleep * 0.1 + Math.sin(t * 2) * 0.025 * (1 - a.sleep * 0.8) + jump;
    // curva para a tela quando trabalha e para a frente quando anda; cabeça baixa quando cochila ou não subiu
    a.lean += ((working ? 0.12 : where.moving ? 0.08 : 0) - a.lean) * (1 - Math.exp(-dt * 4));
    model.body.rotation.x = a.lean;
    model.head.rotation.x = a.sleep * 0.45 + (working ? 0.2 : 0);
    // olha em volta quando está livre
    if (ph === "idle" || ph === "waiting") a.look = Math.sin(t * 0.5) * 0.45 + Math.sin(t * 1.3) * 0.12;
    else a.look *= 1 - Math.min(1, dt * 3);
    model.head.rotation.y = a.look;

    // olhos: piscam; fecham (risquinho) quando cochila; viram para cima na alegria
    const blink = t % 4.1 < 0.12;
    model.eyes.scale.y = asleep ? 0.12 : blink ? 0.15 : happy ? 0.55 : 1;
    model.eyes.position.y = happy ? 0.015 : sad ? -0.02 : 0;
    model.eyeMat.color.copy(asleep ? COLORS.dim : sad ? COLORS.slate : COLORS.signal);

    // braços: digitam na tela, vibram para cima na alegria, caem no sono
    const [r, l] = model.arms;
    if (happy) {
      r.rotation.set(0, 0, 2.6 + Math.sin(t * 14) * 0.2);
      l.rotation.set(0, 0, -2.6 - Math.sin(t * 14 + 1) * 0.2);
    } else if (working) {
      r.rotation.set(-1.05 + Math.sin(t * 17) * 0.12, 0, 0.25);
      l.rotation.set(-1.05 + Math.sin(t * 17 + 1.7) * 0.12, 0, -0.25);
    } else {
      const sway = Math.sin(t * 2) * 0.05 * (1 - a.sleep);
      r.rotation.set(sway, 0, 0.12 - a.sleep * 0.08);
      l.rotation.set(-sway, 0, -0.12 + a.sleep * 0.08);
    }

    // tela holográfica: barra de progresso que enche e recomeça
    model.holo.visible = working;
    if (working) {
      const p = (t * 0.25) % 1;
      model.bar.scale.x = 0.4 * p;
      model.bar.position.x = -0.2 + model.bar.scale.x / 2;
    }

    // luz da antena: a cor diz o estado de longe
    const bulb = (model.bulb.material as THREE.MeshBasicMaterial).color;
    const pulse = (k: number) => 0.55 + 0.45 * Math.sin(t * k);
    if (happy) bulb.copy(COLORS.green).multiplyScalar(pulse(12));
    else if (sad) bulb.copy(COLORS.red).multiplyScalar(0.8);
    else if (ph === "question") bulb.copy(COLORS.orange).multiplyScalar(Math.floor(t * 2.5) % 2 ? 1 : 0.3);
    else if (ph === "working") bulb.copy(COLORS.signal).multiplyScalar(pulse(9));
    else if (ph === "paused" || ph === "waiting") bulb.copy(COLORS.gold).multiplyScalar(pulse(2));
    else if (ph === "idle") bulb.copy(COLORS.green).multiplyScalar(pulse(1.5));
    else bulb.copy(COLORS.dim);

    // balão com nome e linha: aparece para quem está perto (sem re-render do React)
    if (label.current) {
      const show = Math.hypot(where.x - self.x, where.z - self.z) < (lens === "2d" ? 12 : 9);
      if (label.current.dataset.show !== String(show)) {
        label.current.dataset.show = String(show);
        label.current.style.opacity = show ? "1" : "0";
      }
    }
    const want = cheering ? (react.ok ? T.agente.rose(react.name) : T.agente.fell(react.name)) : null;
    if (want !== reacting) setReacting(want);
  });

  if (!o) return null;
  return (
    <primitive object={model.root}>
      <Html position={[0, 1.24, 0]} center zIndexRange={[7, 0]} style={{ pointerEvents: "none" }}>
        <div ref={label} className="flex max-w-[260px] flex-col items-center rounded-2xl bg-space/85 px-2.5 py-1 text-center shadow-md transition-opacity duration-300" style={{ opacity: 0 }}>
          <span className="flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-offwhite">
            <ServerCog className="size-3 text-sky" aria-hidden />
            {T.agente.name}
          </span>
          <span className="truncate text-[11px] text-offwhite/80" style={{ maxWidth: 240 }}>
            {reacting ?? agenteLine(state)}
          </span>
        </div>
      </Html>
    </primitive>
  );
}

// ---- sons de reserva ----------------------------------------------------------------------

/** Subiu: dois bipes subindo. */
registerSynth("agente-ok", (c, out) => {
  tone(c, out, { freq: 660, dur: 0.12, type: "triangle", gain: 0.12 });
  tone(c, out, { freq: 990, dur: 0.18, type: "triangle", gain: 0.12, delay: 0.13 });
});
/** Não subiu: um bipe descendo, baixinho. */
registerSynth("agente-falhou", (c, out) => tone(c, out, { freq: 440, to: 260, dur: 0.35, type: "sine", gain: 0.1 }));
