import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { AlertTriangle, Check, DoorClosed, Hand, LogOut, Map as MapIcon, Megaphone, MessageCircle, Mic, MicOff, Send, Snowflake, Wind, X, Zap } from "lucide-react";
import {
  IMP_CHAT_MAX,
  IMP_CONSERTO,
  IMP_ID,
  IMP_PORTA_ESPERA_MS,
  IMP_SABOTAGENS,
  IMP_TAREFAS,
  NAVE_CAMERAS,
  NAVE_CORREDORES,
  NAVE_DUTOS,
  NAVE_ESTACOES,
  NAVE_H,
  NAVE_PORTAS,
  NAVE_SALAS,
  NAVE_W,
  impCritica,
  naveSala,
  type ImpRoleEvent,
  type ImpState,
} from "@infinity/world";
import { actState, sendAct, useAct } from "../../registry.ts";
import { cancelWalk } from "../../../engine/movement.ts";
import { setMic, useMedia } from "../../../media/rtc.ts";
import { useApp } from "../../../state/store.ts";
import { GhostButton, PrimaryButton, Seconds, TimeBar, playSfx, useLeft, useSelfId } from "../shared.tsx";
import { meuPapel, useImpLocal } from "../impostorStore.ts";
import { T } from "../strings.ts";
import { desenhaCamera, desenhaCena, mapaFixo, pintaPessoa, pseudo, pxPorMetro, type Visual } from "./desenho.ts";
import { Minijogo } from "./minijogos.tsx";
import { congelar, entraNoDuto, faltaCongelar, faltaEmergencia, faltaSabotar, fechaTela, limpaNave, nave, passoDaNave, reportar, usar, useAcoes, useTelas } from "./motor.ts";

/**
 * Tela da nave: cobre o escritório inteiro enquanto dura a partida. O mapa é um canvas com laço
 * próprio; o React cuida só do que fica por cima (tarefas, botões, reunião, resultado).
 */

type Papel = ImpRoleEvent & { at: number };
const send = (op: string, data?: unknown) => sendAct(IMP_ID, op, data);
const INTRO_MS = 4600;

function visualDe(s: ImpState): (id: string) => Visual {
  const { players } = useApp.getState();
  return (id) => ({
    cor: s.players.find((p) => p.id === id)?.cor ?? 0,
    pele: players[id]?.look?.skin ?? "#C99A72",
    cabelo: players[id]?.look?.hairColor ?? "#3B2A20",
  });
}

/** Redesenha a cada `ms` (contagens). */
function usePulso(ms: number): void {
  const [, force] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => force((n) => n + 1), ms);
    return () => window.clearInterval(t);
  }, [ms]);
}

const digitando = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || el.tagName === "TEXTAREA" || (el instanceof HTMLInputElement && el.type !== "range"));

/** Uma tecla aperta o quê. Devolve true quando a tecla é da nave. */
function atalho(code: string, alvo: EventTarget | null): boolean {
  const l = useImpLocal.getState();
  const s = actState<ImpState>(IMP_ID);
  const role = meuPapel(s);
  if (code === "Escape") {
    if (l.jogo) useImpLocal.setState({ jogo: null });
    else if (l.tela) fechaTela();
    return true;
  }
  if (s?.phase !== "playing" || l.jogo) return false;
  const noBotao = alvo instanceof HTMLButtonElement;
  if (/^(KeyW|KeyA|KeyS|KeyD|Arrow(Up|Down|Left|Right))$/.test(code)) {
    nave.teclas.add(code);
    return true;
  }
  switch (code) {
    case "Space":
      if (noBotao) return false;
      usar();
      return true;
    case "KeyE":
      usar();
      return true;
    case "KeyR":
      reportar();
      return true;
    case "KeyQ":
      congelar();
      return true;
    case "KeyF":
      entraNoDuto();
      return true;
    case "KeyN":
      if (l.tela) fechaTela();
      else useImpLocal.setState({ tela: "planta" });
      return true;
    case "KeyX":
      if (role?.role !== "impostor") return false;
      if (l.tela) fechaTela();
      else useImpLocal.setState({ tela: "sabotar" });
      return true;
  }
  return false;
}

export function Nave() {
  const s = useAct<ImpState>(IMP_ID);
  const me = useSelfId();
  const role = useImpLocal((l) => (l.role && s && l.role.game === s.game ? l.role : null));
  const [intro, setIntro] = useState(-1);

  useEffect(() => {
    cancelWalk();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || digitando(e.target)) return;
      if (e.repeat ? nave.teclas.has(e.code) : atalho(e.code, e.target)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => nave.teclas.delete(e.code);
    const solta = () => nave.teclas.clear();
    // O escritório está coberto: as teclas não chegam nele (só o microfone continua valendo).
    const barra = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey && (e.code !== "KeyM" || digitando(e.target))) e.stopPropagation();
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", solta);
    document.body.addEventListener("keydown", barra);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", solta);
      document.body.removeEventListener("keydown", barra);
      limpaNave();
    };
  }, []);

  // Revelação do papel, uma vez por partida (quem recarrega a página no meio não vê de novo).
  const game = role?.game;
  const jogando = s?.phase === "playing";
  useEffect(() => {
    if (game === undefined || !jogando || useImpLocal.getState().asked === game) return;
    setIntro(game);
    const t = window.setTimeout(() => setIntro(-1), INTRO_MS);
    return () => window.clearTimeout(t);
    // só quando começa uma partida nova
  }, [game]);

  if (!s || !me) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] overflow-hidden bg-deep text-offwhite" role="application" aria-label={T.nave.label} data-nave={s.phase} data-imp-role={role?.role}>
      {s.phase === "playing" && <Mundo />}
      {role && s.phase === "playing" && <Hud s={s} role={role} />}
      {s.phase === "meeting" && s.meeting && <Reuniao s={s} me={me} role={role} />}
      {s.phase === "result" && s.result && <Resultado s={s} />}
      {s.phase === "final" && s.final && <Fim s={s} me={me} role={role} />}
      {role && intro === role.game && s.phase === "playing" && <Intro s={s} me={me} role={role} />}
    </div>,
    document.body,
  );
}

// ---- mapa ---------------------------------------------------------------------------------------

function Mundo() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const c = cv.getContext("2d")!;
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const ajusta = () => {
      w = cv.clientWidth;
      h = cv.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    };
    ajusta();
    const ro = new ResizeObserver(ajusta);
    ro.observe(cv);
    let last = performance.now();
    let raf = requestAnimationFrame(function quadro(now) {
      raf = requestAnimationFrame(quadro);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      passoDaNave(dt, now);
      const s = actState<ImpState>(IMP_ID);
      const role = meuPapel(s);
      const eu = useApp.getState().selfId;
      if (!s || !role || !eu) return;
      const acoes = useAcoes.getState();
      desenhaCena(
        c,
        w,
        h,
        dpr,
        {
          s,
          eu,
          vivo: role.alive,
          duto: role.duto,
          infiltrado: role.role === "impostor",
          parceiros: role.partners,
          alvos: role.tarefas.flatMap((t) => t.passos[t.feito] ?? []),
          visual: visualDe(s),
          nomes: new Map(s.players.map((p) => [p.id, p.name])),
          falando: useMedia.getState().speaking,
          foco: acoes.congelar ?? acoes.reportar,
        },
        now,
      );
    });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      nave.toque = null;
    };
  }, []);
  // Segurar o dedo (ou o mouse) anda naquela direção.
  const mira = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const m = pxPorMetro(r.width, r.height);
    const x = (e.clientX - r.left - r.width / 2) / m;
    const z = (e.clientY - r.top - r.height / 2) / m + 0.6;
    const d = Math.hypot(x, z);
    nave.toque = d < 0.35 ? null : { x: x / d, z: z / d };
  };
  const solta = () => (nave.toque = null);
  return (
    <canvas
      ref={ref}
      className="absolute inset-0 size-full touch-none"
      aria-hidden
      onPointerDown={(e) => {
        (document.activeElement as HTMLElement | null)?.blur?.();
        e.currentTarget.setPointerCapture(e.pointerId);
        mira(e);
      }}
      onPointerMove={(e) => e.buttons > 0 && mira(e)}
      onPointerUp={solta}
      onPointerCancel={solta}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}

// ---- por cima do mapa ---------------------------------------------------------------------------

const painel = "rounded-2xl bg-space/85 ring-1 ring-offwhite/12";

function Hud({ s, role }: { s: ImpState; role: Papel }) {
  const { jogo, tela } = useImpLocal();
  return (
    <>
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-3">
        <Tarefas s={s} role={role} />
        <div className="pointer-events-auto flex shrink-0 items-center gap-2">
          <BotaoMic vivo={role.alive} />
          <BotaoRedondo label={T.nave.planta} tecla="N" onClick={() => (tela ? fechaTela() : useImpLocal.setState({ tela: "planta" }))}>
            <MapIcon className="size-4" />
          </BotaoRedondo>
          <Sair />
        </div>
      </div>
      {s.sabotagem && <Alarme s={s} sab={s.sabotagem} />}
      {!role.alive && <Fantasmas />}
      <Acoes s={s} role={role} />
      {role.duto && <Duto atual={role.duto} />}
      {tela === "planta" && <Planta titulo={T.nave.planta} role={role} s={s} />}
      {tela === "sabotar" && <Sabotar s={s} />}
      {tela === "mapa" && <MapaPessoas s={s} />}
      {tela === "cameras" && <Cameras s={s} />}
      {jogo && <Minijogo key={jogo} s={s} e={jogo} />}
      <AvisoCongelado key={String(role.alive)} role={role} />
    </>
  );
}

function BotaoRedondo({ label, tecla, onClick, children, ativo }: { label: string; tecla?: string; onClick: () => void; children: ReactNode; ativo?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={ativo} title={tecla ? `${label} (${tecla})` : label} className={clsx("grid size-11 place-items-center transition-colors hover:bg-card-2", painel)}>
      {children}
    </button>
  );
}

function BotaoMic({ vivo }: { vivo: boolean }) {
  const on = useMedia((m) => m.mic);
  const status = useMedia((m) => m.status);
  if (status === "off") return null;
  return (
    <>
      {!vivo && <span className={clsx("hidden items-center gap-1.5 px-3 py-2 text-xs text-sky sm:flex", painel)}>{T.nave.micFantasma}</span>}
      <BotaoRedondo label={on ? T.nave.micLigado : T.nave.micDesligado} tecla="M" ativo={on} onClick={() => void setMic(!on)}>
        {on ? <Mic className="size-4 text-ok" /> : <MicOff className="size-4 text-slate" />}
      </BotaoRedondo>
    </>
  );
}

function Sair() {
  const [certeza, setCerteza] = useState(false);
  return (
    <div className="relative">
      <BotaoRedondo label={T.nave.sair} onClick={() => setCerteza(!certeza)}>
        <LogOut className="size-4" />
      </BotaoRedondo>
      {certeza && (
        <div className={clsx("absolute right-0 top-[52px] z-10 w-60 p-3", painel)} role="alertdialog" aria-label={T.nave.sair}>
          <p className="text-[13px]">{T.nave.sairCerteza}</p>
          <div className="mt-3 flex justify-end gap-2">
            <GhostButton onClick={() => setCerteza(false)}>{T.nave.ficar}</GhostButton>
            <button type="button" onClick={() => send("leave")} className="rounded-xl bg-danger px-3 py-2 text-xs font-semibold text-space">
              {T.nave.sair}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Progresso({ s }: { s: ImpState }) {
  const { done, total } = s.progress;
  return (
    <div className="h-3 overflow-hidden rounded-full bg-offwhite/12" role="progressbar" aria-label={T.nave.progresso} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      <div className="h-full rounded-full bg-ok transition-[width] duration-500 ease-out" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
    </div>
  );
}

function Tarefas({ s, role }: { s: ImpState; role: Papel }) {
  const semRadio = s.sabotagem?.tipo === "radio";
  return (
    <section className={clsx("pointer-events-auto w-[min(290px,58vw)] p-3", painel)} aria-label={T.nave.tarefas}>
      {semRadio ? (
        <p className="text-[13px] text-danger">{T.nave.semRadio}</p>
      ) : (
        <>
          <Progresso s={s} />
          {role.role === "impostor" && <p className="mt-2 text-[12px] leading-snug text-orange">{T.nave.fachada}</p>}
          <ul className="mt-2 flex flex-col gap-1 text-[13px] leading-snug">
            {role.tarefas.map((t) => {
              const pronta = t.feito >= t.passos.length;
              const e = t.passos[Math.min(t.feito, t.passos.length - 1)]!;
              const sala = NAVE_SALAS.find((x) => x.id === NAVE_ESTACOES[e].sala)!.nome;
              return (
                <li key={t.id} data-imp-task={t.id} data-estacao={pronta ? undefined : e} data-done={pronta || undefined} className={pronta ? "text-ok" : t.feito > 0 ? "text-warn" : "text-offwhite"}>
                  {pronta && <Check className="mr-1 inline size-3.5" aria-hidden />}
                  {sala}: {IMP_TAREFAS[t.id].nome}
                  {t.passos.length > 1 && ` (${t.feito}/${t.passos.length})`}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function Alarme({ s, sab }: { s: ImpState; sab: NonNullable<ImpState["sabotagem"]> }) {
  const critica = impCritica(sab.tipo);
  const left = useLeft(useMemo(() => ({ left: critica ? sab.left : 0 }), [sab, critica]));
  const ultimo = Math.ceil(left / 1000);
  useEffect(() => {
    if (critica && ultimo > 0 && ultimo % 2 === 0) playSfx("imp-alarme", true, undefined, { volume: 0.3 });
  }, [critica, ultimo]);
  const n = IMP_CONSERTO[sab.tipo].length;
  return (
    <>
      {critica && <div className="nave-alarme pointer-events-none absolute inset-0" aria-hidden />}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex justify-center max-md:top-auto max-md:bottom-32" role="alert">
        <p className={clsx("flex max-w-md items-center gap-2 px-4 py-2.5 text-[13px] text-danger", painel)} data-sabotagem={sab.tipo}>
          <AlertTriangle className="size-4 shrink-0" />
          <span>{T.nave.alarme[sab.tipo]}</span>
          {n > 1 && <span className="shrink-0 text-offwhite">{T.nave.painel(s.sabotagem?.prontos.length ?? 0, n)}</span>}
          {critica && <Seconds left={left} className="shrink-0 text-base" />}
        </p>
      </div>
    </>
  );
}

function Acao({ label, tecla, on, resto, onClick, children, destaque }: { label: string; tecla: string; on: boolean; resto?: number; onClick: () => void; children: ReactNode; destaque?: boolean }) {
  return (
    <button
      type="button"
      disabled={!on}
      onClick={onClick}
      aria-label={label}
      title={`${label} (${tecla})`}
      className={clsx("relative grid size-[76px] place-items-center rounded-2xl ring-1 transition-[transform,opacity] active:scale-95 sm:size-[84px]", on ? (destaque ? "bg-orange text-offwhite ring-orange" : "bg-offwhite text-space ring-offwhite") : "bg-space/85 text-offwhite/45 ring-offwhite/12")}
    >
      <span className="flex flex-col items-center gap-1">
        {resto ? <span className="font-display text-2xl font-bold tabular-nums leading-7">{resto}</span> : children}
        <span className="max-w-[72px] text-center text-[11px] font-semibold leading-tight">{label}</span>
      </span>
      <kbd className="absolute right-1.5 top-1 hidden text-[10px] opacity-60 sm:block">{tecla}</kbd>
    </button>
  );
}

const seg = (ms: number) => Math.ceil(ms / 1000);

function Acoes({ s, role }: { s: ImpState; role: Papel }) {
  usePulso(250);
  const a = useAcoes();
  const infiltrado = role.role === "impostor";
  const emergencia = a.usar?.tipo === "emergencia";
  const espera = emergencia ? seg(faltaEmergencia(s)) : 0;
  const motivo = !emergencia ? null : s.sabotagem ? T.nave.emergenciaBloqueada : role.emergencias <= 0 ? T.nave.emergenciaUsada : espera > 0 ? T.nave.emergenciaEspera(espera) : null;
  return (
    <div className="absolute bottom-4 right-4 flex flex-col items-end gap-2">
      {motivo && (
        <p className={clsx("px-3 py-2 text-xs", painel)} role="status">
          {motivo}
        </p>
      )}
      <div className="flex max-w-[280px] flex-wrap-reverse justify-end gap-2 sm:max-w-none">
        {infiltrado && (
          <Acao label={T.nave.sabotar} tecla="X" on onClick={() => useImpLocal.setState({ tela: "sabotar" })}>
            <Zap className="size-6" />
          </Acao>
        )}
        {infiltrado && role.alive && (
          <>
            <Acao label={role.duto ? T.nave.sairDuto : T.nave.duto} tecla="F" on={!!a.duto} onClick={entraNoDuto}>
              <Wind className="size-6" />
            </Acao>
            <Acao label={T.nave.congelar} tecla="Q" on={!!a.congelar} resto={seg(faltaCongelar())} onClick={congelar} destaque>
              <Snowflake className="size-6" />
            </Acao>
          </>
        )}
        {role.alive && (
          <Acao label={T.nave.reportar} tecla="R" on={!!a.reportar} onClick={reportar} destaque>
            <Megaphone className="size-6" />
          </Acao>
        )}
        <Acao label={emergencia ? T.nave.emergencia : a.usar?.tipo === "cameras" ? T.nave.cameras : T.nave.usar} tecla="E" on={!!a.usar && !motivo} onClick={usar}>
          <Hand className="size-6" />
        </Acao>
      </div>
    </div>
  );
}

function Duto({ atual }: { atual: string }) {
  const rede = NAVE_DUTOS.find((d) => d.id === atual)?.rede;
  return (
    <div className="absolute inset-x-0 bottom-32 flex flex-wrap justify-center gap-2 px-3">
      {NAVE_DUTOS.filter((d) => d.rede === rede && d.id !== atual).map((d) => (
        <button
          key={d.id}
          type="button"
          className={clsx("flex items-center gap-2 px-4 py-3 text-sm font-medium hover:bg-card-2", painel)}
          onClick={() => {
            playSfx("imp-duto", true, undefined, { volume: 0.4 });
            send("duto", { id: d.id });
          }}
        >
          <Wind className="size-4" /> {T.nave.dutoPara(naveSala(d)?.nome ?? T.nave.corredor)}
        </button>
      ))}
    </div>
  );
}

function AvisoCongelado({ role }: { role: Papel }) {
  const [some, setSome] = useState(role.alive);
  useEffect(() => {
    const t = window.setTimeout(() => setSome(true), 6500);
    return () => window.clearTimeout(t);
  }, []);
  if (some) return null;
  return (
    <div className="nave-abre pointer-events-none absolute inset-x-3 top-[24%] flex justify-center" role="status" data-congelado>
      <div className={clsx("flex max-w-md items-center gap-4 p-4", painel)}>
        <Snowflake className="size-10 shrink-0 text-sky" />
        <div>
          <p className="font-display text-lg font-bold uppercase tracking-[0.06em] text-sky">{T.nave.congelado}</p>
          <p className="text-[13px] leading-snug text-offwhite/85">{role.role === "crew" ? T.nave.congeladoDica : T.nave.congeladoDicaInfiltrado}</p>
        </div>
      </div>
    </div>
  );
}

function CampoChat({ placeholder }: { placeholder: string }) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        send("chat", { text: text.trim() });
        setText("");
      }}
    >
      <input
        value={text}
        maxLength={IMP_CHAT_MAX}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => nave.teclas.clear()}
        onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
        placeholder={placeholder}
        aria-label={T.imp.chatLabel}
        className="min-w-0 flex-1 rounded-xl border border-offwhite/10 bg-deep px-3 py-2 text-sm placeholder:text-slate focus:border-signal focus:outline-none"
      />
      <button type="submit" aria-label={T.imp.send} className="rounded-xl bg-offwhite px-3 text-space hover:bg-offwhite/90">
        <Send className="size-4" />
      </button>
    </form>
  );
}

function Mensagens({ lista, className }: { lista: readonly { name: string; text: string }[]; className?: string }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Com chaves: nos Chrome novos o scrollTo devolve uma Promise, e o React quebra se ela sair daqui.
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [lista]);
  return (
    <ol ref={ref} className={clsx("flex flex-col gap-1 overflow-y-auto text-[13px]", className)} aria-live="polite">
      {lista.map((c, i) => (
        <li key={i} className="leading-snug text-offwhite/85 [overflow-wrap:anywhere]">
          <span className="font-semibold text-offwhite">{c.name}:</span> {c.text}
        </li>
      ))}
    </ol>
  );
}

/** Conversa só dos congelados, no canto. */
function Fantasmas() {
  const lista = useImpLocal((l) => l.fantasmas);
  const [aberto, setAberto] = useState(false);
  return (
    <div className="absolute bottom-4 left-4 w-[min(280px,50vw)]">
      {aberto ? (
        <div className={clsx("flex flex-col gap-2 p-3", painel)}>
          <div className="flex items-center justify-between text-xs font-semibold text-sky">
            {T.nave.chat}
            <button type="button" aria-label={T.close} onClick={() => setAberto(false)} className="p-1">
              <X className="size-3.5" />
            </button>
          </div>
          <Mensagens lista={lista} className="max-h-32" />
          <CampoChat placeholder={T.imp.chatFantasma} />
        </div>
      ) : (
        <button type="button" onClick={() => setAberto(true)} className={clsx("flex items-center gap-2 px-4 py-3 text-sm text-sky hover:bg-card-2", painel)}>
          <MessageCircle className="size-4" /> {T.nave.chat}
          {lista.length > 0 && <span className="tabular-nums">({lista.length})</span>}
        </button>
      )}
    </div>
  );
}

// ---- mapas e câmeras ----------------------------------------------------------------------------

function Janela({ titulo, children, className }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <div className="nave-abre pointer-events-none absolute inset-0 z-10 grid place-items-center p-3">
      <section role="dialog" aria-label={titulo} className={clsx("pointer-events-auto flex max-h-full w-[min(880px,100%)] flex-col gap-3 overflow-y-auto p-4", painel, "bg-space/90", className)}>
        <header className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.08em]">{titulo}</h2>
          <button type="button" onClick={fechaTela} aria-label={T.close} className="rounded-lg p-2 text-slate hover:bg-offwhite/8 hover:text-offwhite">
            <X className="size-4" />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

/** Planta em SVG, 1 unidade = 1 metro. */
function Mapa({ children, cor = "#1B4C72" }: { children?: ReactNode; cor?: string }) {
  return (
    <svg viewBox={`-1 -1 ${NAVE_W + 2} ${NAVE_H + 2}`} className="w-full">
      <g fill={cor} stroke="#46AFE3" strokeWidth={0.5} strokeLinejoin="round">
        {[...NAVE_CORREDORES, ...NAVE_SALAS.map((x) => x.ret)].map(([x0, z0, x1, z1], i) => (
          <rect key={i} x={x0} y={z0} width={x1 - x0} height={z1 - z0} />
        ))}
      </g>
      <g fill={cor}>
        {[...NAVE_CORREDORES, ...NAVE_SALAS.map((x) => x.ret)].map(([x0, z0, x1, z1], i) => (
          <rect key={i} x={x0} y={z0} width={x1 - x0} height={z1 - z0} />
        ))}
      </g>
      <g fill="#F2F0EF" fontSize={1.15} fontWeight={600} textAnchor="middle">
        {NAVE_SALAS.map(({ id, nome, ret }) => {
          const palavras = nome.length > 9 && ret[2] - ret[0] < 8 ? nome.split(" ") : [nome];
          return palavras.map((p, i) => (
            <text key={id + i} x={(ret[0] + ret[2]) / 2} y={ret[1] + 1.7 + i * 1.3}>
              {p}
            </text>
          ));
        })}
      </g>
      {children}
    </svg>
  );
}

function EuNoMapa() {
  usePulso(100);
  return <circle cx={nave.eu.x} cy={nave.eu.z} r={0.75} fill="#00B7FF" stroke="#F2F0EF" strokeWidth={0.3} />;
}

function Planta({ titulo, role, s }: { titulo: string; role: Papel; s: ImpState }) {
  return (
    <Janela titulo={titulo}>
      <Mapa>
        {s.sabotagem?.tipo !== "radio" &&
          role.tarefas.map((t) => {
            const e = t.passos[t.feito];
            if (!e) return null;
            const { x, z } = NAVE_ESTACOES[e];
            return (
              <g key={t.id}>
                <circle cx={x} cy={z} r={0.95} fill="#F2B134" />
                <text x={x} y={z + 0.55} textAnchor="middle" fontSize={1.6} fontWeight={800} fill="#00112A">
                  !
                </text>
              </g>
            );
          })}
        {s.sabotagem && IMP_CONSERTO[s.sabotagem.tipo].filter((e) => !s.sabotagem!.prontos.includes(e)).map((e) => <circle key={e} cx={NAVE_ESTACOES[e].x} cy={NAVE_ESTACOES[e].z} r={1.1} fill="#FF5A4E" />)}
        <EuNoMapa />
      </Mapa>
      <p className="text-center text-xs text-slate max-sm:hidden">{T.nave.teclas}</p>
    </Janela>
  );
}

function Sabotar({ s }: { s: ImpState }) {
  usePulso(250);
  // A espera de cada porta vive aqui (o servidor confere de novo).
  const portas = usePortas();
  const falta = seg(faltaSabotar());
  const pode = !s.sabotagem && falta === 0;
  return (
    <Janela titulo={T.nave.sabotar}>
      <Mapa cor="#4A2530">
        <EuNoMapa />
      </Mapa>
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-slate">{s.sabotagem ? T.nave.sabAtiva : falta > 0 ? T.nave.sabEspera(falta) : T.nave.sabotagens}</h3>
          <div className="flex flex-wrap gap-2">
            {IMP_SABOTAGENS.map((t) => (
              <PrimaryButton
                key={t}
                disabled={!pode}
                onClick={() => {
                  send("sabotar", { tipo: t });
                  fechaTela();
                }}
              >
                <Zap className="size-4" /> {T.nave.sab[t]}
              </PrimaryButton>
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-slate">{T.nave.portas}</h3>
          <div className="flex flex-wrap gap-2">
            {Object.keys(NAVE_PORTAS).map((sala) => {
              const resto = seg(Math.max(0, (portas.get(sala) ?? 0) - performance.now()));
              return (
                <GhostButton
                  key={sala}
                  disabled={resto > 0}
                  onClick={() => {
                    portas.set(sala, performance.now() + IMP_PORTA_ESPERA_MS);
                    send("porta", { sala });
                  }}
                >
                  <DoorClosed className="size-3.5" /> {NAVE_SALAS.find((x) => x.id === sala)!.nome}
                  {resto > 0 && ` ${resto}s`}
                </GhostButton>
              );
            })}
          </div>
        </section>
      </div>
    </Janela>
  );
}

let portasDe = { game: -1, espera: new Map<string, number>() };
function usePortas(): Map<string, number> {
  const game = useImpLocal((l) => l.role?.game ?? -1);
  if (portasDe.game !== game) portasDe = { game, espera: new Map() };
  return portasDe.espera;
}

function SemSinal() {
  return (
    <p className="grid h-40 place-items-center font-display text-sm uppercase tracking-[0.12em] text-danger" role="status">
      {T.nave.semSinal}
    </p>
  );
}

function MapaPessoas({ s }: { s: ImpState }) {
  const mapa = useTelas((t) => t.mapa);
  return (
    <Janela titulo={T.nave.mapaPessoas}>
      {s.sabotagem?.tipo === "radio" ? (
        <SemSinal />
      ) : (
        <Mapa cor="#1D5A3C">
          {NAVE_SALAS.map(({ id, ret }) =>
            Array.from({ length: mapa?.[id] ?? 0 }, (_, i) => <circle key={id + i} data-gente={id} cx={(ret[0] + ret[2]) / 2 + ((i % 4) - Math.min(3, (mapa![id] ?? 1) - 1) / 2) * 1.3} cy={ret[1] + 3.2 + Math.floor(i / 4) * 1.3} r={0.5} fill="#F2C230" />),
          )}
        </Mapa>
      )}
      <p className="text-center text-xs text-slate">{T.nave.mapaDica}</p>
    </Janela>
  );
}

function Cameras({ s }: { s: ImpState }) {
  return (
    <Janela titulo={T.nave.cameras}>
      {s.sabotagem?.tipo === "radio" ? (
        <SemSinal />
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {NAVE_CAMERAS.map((c) => (
            <figure key={c.id} className="relative overflow-hidden rounded-lg ring-1 ring-offwhite/15">
              <Camera ret={c.ret} />
              <figcaption className="absolute left-2 top-2 rounded bg-space/85 px-1.5 py-0.5 text-[11px] font-semibold text-ok">{c.nome}</figcaption>
            </figure>
          ))}
        </div>
      )}
    </Janela>
  );
}

function Camera({ ret }: { ret: (typeof NAVE_CAMERAS)[number]["ret"] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!.getContext("2d")!;
    const t = window.setInterval(() => {
      const s = actState<ImpState>(IMP_ID);
      const cam = useTelas.getState().cam;
      if (s) desenhaCamera(c, 420, 252, ret, cam?.p ?? [], cam?.b ?? [], visualDe(s));
    }, 66);
    return () => window.clearInterval(t);
  }, [ret]);
  return <canvas ref={ref} width={420} height={252} className="block w-full" aria-hidden />;
}

// ---- telas cheias -------------------------------------------------------------------------------

/** Retrato de uma pessoa com o traje. */
function Retrato({ s, id, px = 44, gelo }: { s: ImpState; id: string; px?: number; gelo?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const v = visualDe(s)(id);
  useEffect(() => {
    const c = ref.current!.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 160, 160);
    c.scale(92, 92);
    pintaPessoa(c, 0.87, 1.58, v, { gelo });
  }, [v.cor, v.pele, v.cabelo, gelo]);
  return <canvas ref={ref} width={160} height={160} style={{ width: px, height: px }} className="shrink-0" aria-hidden />;
}

const ESTRELAS = Array.from({ length: 70 }, (_, i) => ({ x: pseudo(i) * 100, y: pseudo(i + 500) * 100, r: 1 + (i % 3) * 0.6 }));
function Espaco({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("absolute inset-0 isolate grid place-items-center overflow-y-auto bg-[#01060F] p-4", className)}>
      <div className="nave-estrelas pointer-events-none absolute inset-0 -z-10" aria-hidden>
        {ESTRELAS.map((e, i) => (
          <span key={i} className="absolute rounded-full bg-offwhite/70" style={{ left: `${e.x}%`, top: `${e.y}%`, width: e.r, height: e.r }} />
        ))}
      </div>
      {children}
    </div>
  );
}

function Intro({ s, me, role }: { s: ImpState; me: string; role: Papel }) {
  const imp = role.role === "impostor";
  const time = imp ? [me, ...role.partners] : [me, ...s.players.filter((p) => p.id !== me && !p.away).map((p) => p.id)];
  return (
    <div className="absolute inset-0 z-30" data-imp-intro={role.role}>
      <Espaco>
        <div className="nave-papel relative flex flex-col items-center gap-4 text-center">
          <p className={clsx("font-display text-4xl font-bold uppercase tracking-[0.06em] sm:text-6xl", imp ? "text-orange" : "text-signal")}>{imp ? T.imp.impostor : T.imp.crew}</p>
          <p className="text-sm text-offwhite/85">{imp ? T.imp.impostorHint : T.imp.crewHint}</p>
          <div className="flex max-w-3xl flex-wrap items-end justify-center">
            {time.map((id, i) => (
              <figure key={id} className="flex flex-col items-center">
                <Retrato s={s} id={id} px={i === 0 ? 150 : 96} />
                <figcaption className="text-xs">{s.players.find((p) => p.id === id)?.name}</figcaption>
              </figure>
            ))}
          </div>
          {!imp && <p className="text-sm text-orange">{T.imp.quantos(s.impostors)}</p>}
        </div>
      </Espaco>
      <div className="nave-teletransporte absolute inset-0 grid place-items-center bg-[#9BE4FF]" aria-hidden>
        <p className="font-display text-sm font-bold uppercase tracking-[0.12em] text-space">{T.nave.teletransporte}</p>
      </div>
    </div>
  );
}

function Reuniao({ s, me, role }: { s: ImpState; me: string; role: Papel | null }) {
  const left = useLeft(s);
  const m = s.meeting!;
  const fantasmas = useImpLocal((l) => l.fantasmas);
  const falando = useMedia((x) => x.speaking);
  const [voto, setVoto] = useState<string | null>(null);
  const eu = s.players.find((p) => p.id === me);
  const vivo = !!role?.alive;
  const vivos = s.players.filter((p) => p.alive && !p.away);
  const podeVotar = vivo && m.votando && !eu?.voted;
  const vota = (target: string) => send("vote", { target });
  return (
    <Espaco>
      <div className="nave-abre relative grid max-h-full w-[min(1000px,100%)] gap-4 overflow-y-auto rounded-2xl bg-card p-4 ring-1 ring-offwhite/15 md:grid-cols-[1.6fr_1fr]" data-reuniao={m.votando ? "votacao" : "discussao"}>
        <section className="flex min-w-0 flex-col gap-3">
          <header className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-xl font-bold uppercase tracking-[0.04em]">{m.votando ? T.imp.quem : T.imp.meeting}</h2>
              <p className="text-[13px] text-orange">{T.imp.meetingBy(m.by, m.body)}</p>
            </div>
            <BotaoMic vivo={vivo} />
            <Seconds left={left} className="text-xl" />
          </header>
          <TimeBar left={left} total={s.duration} />
          <div className="grid gap-2 sm:grid-cols-2">
            {s.players.map((p) => {
              const dentro = p.alive && !p.away;
              const pode = podeVotar && dentro;
              const marcado = voto === p.id;
              return (
                <div key={p.id} className={clsx("flex min-h-14 items-center gap-2 rounded-xl pr-2 ring-1", marcado ? "bg-orange/15 ring-orange" : "bg-card-2 ring-offwhite/12", !dentro && "opacity-45")}>
                  <button type="button" disabled={!pode} onClick={() => setVoto(marcado ? null : p.id)} aria-label={T.imp.voteFor(p.name)} aria-pressed={marcado} className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-2 text-left enabled:cursor-pointer">
                    <Retrato s={s} id={p.id} gelo={!p.alive} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">
                        {p.name}
                        {p.id === me && <span className="font-normal text-slate"> ({T.you})</span>}
                      </span>
                      {!dentro && <span className="text-xs text-slate">{T.imp.frozenTag}</span>}
                      {role?.partners.includes(p.id) && <span className="text-xs text-orange">{T.imp.impostor}</span>}
                    </span>
                    {falando[p.id] && <Mic className="size-4 shrink-0 text-ok" aria-hidden />}
                  </button>
                  {p.voted && <Check className="size-4 shrink-0 text-ok" aria-label={T.imp.votedTag} />}
                  {marcado && pode && (
                    <button type="button" onClick={() => vota(p.id)} className="rounded-lg bg-orange px-3 py-2 text-xs font-semibold">
                      {T.imp.confirma}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <footer className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate" role="status">
              {!vivo ? T.imp.ghostNoVote : !m.votando ? T.imp.discutam : eu?.voted ? T.imp.voted : T.imp.votedCount(vivos.filter((p) => p.voted).length, vivos.length)}
            </p>
            {podeVotar && <GhostButton onClick={() => vota("skip")}>{T.imp.skip}</GhostButton>}
          </footer>
        </section>
        <section className="flex min-h-40 min-w-0 flex-col gap-2 rounded-xl bg-space/70 p-3" aria-label={T.imp.meeting}>
          <Mensagens lista={m.chat} className="max-h-72 flex-1" />
          {!vivo && fantasmas.length > 0 && <Mensagens lista={fantasmas} className="max-h-32 border-t border-sky/40 pt-2 text-sky" />}
          <CampoChat placeholder={vivo ? T.imp.chatPlaceholder : T.imp.chatFantasma} />
        </section>
      </div>
    </Espaco>
  );
}

function Resultado({ s }: { s: ImpState }) {
  const r = s.result!;
  const fora = s.players.find((p) => p.cor === r.cor && r.ejected);
  const texto = !r.ejected ? T.imp.nobody(r.tie) : r.wasImpostor === null ? T.imp.ejected(r.ejected) : r.wasImpostor ? T.imp.wasImpostor(r.ejected) : T.imp.wasNot(r.ejected);
  const votos = [...new Set(r.votos?.map((v) => v.em) ?? [])].map((em) => ({ em, de: r.votos!.filter((v) => v.em === em).map((v) => v.de) })).sort((a, b) => b.de.length - a.de.length);
  return (
    <Espaco>
      {fora && (
        <div className="nave-expulso pointer-events-none absolute left-0 top-[12%]" aria-hidden>
          <Retrato s={s} id={fora.id} px={130} />
        </div>
      )}
      <div className="relative flex flex-col items-center gap-3 text-center" role="status" data-imp-result>
        <p className="nave-texto font-display text-2xl font-bold sm:text-4xl">{texto}</p>
        {r.restam !== null && <p className="text-sm text-offwhite/80">{T.imp.restam(r.restam)}</p>}
        {votos.length > 0 && (
          <ul className="mt-6 flex flex-col gap-2 rounded-2xl bg-card/80 p-4 text-left text-[13px]" aria-label={T.imp.votos}>
            {votos.map(({ em, de }) => (
              <li key={em} className="flex items-center gap-2">
                <span className="w-28 truncate font-semibold">{em === "skip" ? T.imp.pulou : s.players.find((p) => p.id === em)?.name}</span>
                {de.map((id) => (
                  <Retrato key={id} s={s} id={id} px={30} />
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Espaco>
  );
}

function Fim({ s, me, role }: { s: ImpState; me: string; role: Papel | null }) {
  const f = s.final!;
  const venci = role?.role === f.winner;
  return (
    <Espaco>
      <div className="nave-abre relative flex flex-col items-center gap-5 text-center" data-imp-final={f.winner}>
        {venci && <img src="/brand/sparkle.svg" alt="" aria-hidden className="size-12" />}
        <p className={clsx("font-display text-5xl font-bold uppercase tracking-[0.04em] sm:text-7xl", venci ? "text-signal" : "text-danger")}>{venci ? T.imp.venceu : T.imp.perdeu}</p>
        <p className="text-base">{T.imp.motivo[f.motivo]}</p>
        <div>
          <p className="text-xs text-slate">{T.imp.impostorsWere}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            {f.impostors.map((id) => (
              <figure key={id} className="flex flex-col items-center">
                <Retrato s={s} id={id} px={120} />
                <figcaption className="text-sm font-semibold">{s.players.find((p) => p.id === id)?.name}</figcaption>
              </figure>
            ))}
          </div>
        </div>
        <div className="flex gap-3">
          <GhostButton onClick={() => send("leave")}>{T.leave}</GhostButton>
          {s.players.some((p) => p.id === me) && <PrimaryButton onClick={() => send("again")}>{T.playAgain}</PrimaryButton>}
        </div>
      </div>
    </Espaco>
  );
}

/** Pinta o mapa antes de precisar (enquanto a sala espera), para a chegada não engasgar. */
export const preparaNave = (): void => void mapaFixo();
