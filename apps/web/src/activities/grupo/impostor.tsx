import { useEffect, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { clsx } from "clsx";
import { Play, Siren, Users } from "lucide-react";
import { IMP_AJUSTES, IMP_ID, IMP_KIND, IMP_MIN_PLAYERS, IMP_ZONE, type ImpAjuste, type ImpRoleEvent, type ImpState, type ImpVista, type MapObject, type Vec2 } from "@infinity/world";
import { actState, sendAct, useAct, type ActivityClient } from "../registry.ts";
import { useApp } from "../../state/store.ts";
import { useInteract } from "../../engine/interact.ts";
import { setNaveHearing } from "../../media/rtc.ts";
import { ChipDock, FloatChip, GamePanelShell, GhostButton, PrimaryButton, Segmented, closePanel, openPanel, playSfx, usePanel, useSelfId, useSelfZone } from "./shared.tsx";
import { estaNaNave, meuPapel, useImpLocal } from "./impostorStore.ts";
import { Nave, preparaNave } from "./nave/Nave.tsx";
import { IMP_CORES } from "./nave/cores.ts";
import { nave, recebePos, recebeVista } from "./nave/motor.ts";
import { T } from "./strings.ts";

/**
 * Impostor na Estação: a sala abre pelo terminal de missões do Átrio; a partida acontece na nave
 * (pasta nave/), que cobre a tela de quem joga. Papel, tarefas e quem está à vista chegam só para a
 * pessoa (eventos "role" e "v").
 */

const send = (op: string, data?: unknown) => sendAct(IMP_ID, op, data);

function inImp(s: ImpState | undefined, me: string | null): boolean {
  return !!s && !!me && s.players.some((p) => p.id === me && !p.away);
}

function joinImp(): void {
  send("join");
  openPanel("impostor", IMP_ID);
  playSfx("grupo-entrar", true, undefined, { volume: 0.5 });
}

// Na nave vale o volume que o servidor calculou; entre a nave e o escritório ninguém se ouve.
setNaveHearing((id) => {
  const s = actState<ImpState>(IMP_ID);
  const eu = estaNaNave(s, useApp.getState().selfId);
  const outro = estaNaNave(s, id);
  if (!eu && !outro) return undefined;
  return (eu && outro && nave.vozes.get(id)) || null;
});

// ---- cliente --------------------------------------------------------------------------------

export const impostorClient: ActivityClient = {
  name: "grupo/impostor",
  kinds: [IMP_KIND],
  objects: ["mission-console"],
  label: () => (inImp(actState<ImpState>(IMP_ID), useApp.getState().selfId) ? T.imp.chipBack : T.imp.action),
  use: (_o: MapObject) => (inImp(actState<ImpState>(IMP_ID), useApp.getState().selfId) ? openPanel("impostor", IMP_ID) : joinImp()),
  onEvent: (e) => {
    if (e.ev === "v") return recebeVista(e.data as ImpVista);
    if (e.ev === "pos") return recebePos(e.data as Vec2);
    const som = (nome: string, volume: number) => playSfx(nome, true, undefined, { volume });
    const mine = inImp(actState<ImpState>(IMP_ID), useApp.getState().selfId);
    switch (e.ev) {
      case "role": {
        const r = e.data as ImpRoleEvent;
        const prev = useImpLocal.getState().role;
        useImpLocal.setState({ role: { ...r, at: performance.now() } });
        if (prev?.game !== r.game) {
          closePanel();
          som("imp-teletransporte", 0.5);
          window.setTimeout(() => som("imp-papel", 0.5), 1300);
        } else if (prev.duto !== r.duto) som("imp-duto", 0.4);
        else if (prev.alive && r.alive && r.tagIn > prev.tagIn - (performance.now() - prev.at) + 2000 && actState<ImpState>(IMP_ID)?.phase === "playing") som("imp-congelar", 0.4);
        break;
      }
      case "feito":
        som("desenho-acerto", 0.45);
        break;
      case "fantasmas":
        useImpLocal.setState((l) => ({ fantasmas: [...l.fantasmas, e.data as { name: string; text: string }].slice(-40) }));
        break;
      case "tagged":
        useImpLocal.setState({ jogo: null, tela: null });
        som("imp-congelar", 0.6);
        break;
      case "meeting":
        useImpLocal.setState({ jogo: null, tela: null });
        if (mine) som("imp-reuniao", 0.55);
        break;
      case "result":
        if (mine) som("imp-expulso", 0.45);
        break;
      case "final":
        useImpLocal.setState({ jogo: null, tela: null });
        if (mine) som("grupo-fanfarra", 0.55);
        break;
    }
  },
  Overlay: ImpOverlay,
};

// ---- camada de interface --------------------------------------------------------------------

function ImpOverlay() {
  const s = useAct<ImpState>(IMP_ID);
  const panel = usePanel("impostor");
  const me = useSelfId();
  const zone = useSelfZone();
  const atConsole = useInteract((i) => i.target?.object?.type === "mission-console");
  const mine = inImp(s, me);
  const naNave = estaNaNave(s, me);
  const asked = useImpLocal((l) => l.asked);
  const lobby = s?.phase === "lobby";

  // A página recarregou a atividade no meio da partida: pede o papel de novo.
  useEffect(() => {
    if (!s || !naNave || meuPapel(s) || asked === s.game) return;
    const t = window.setTimeout(() => {
      useImpLocal.setState({ asked: s.game });
      send("sync");
    }, 1200);
    return () => window.clearTimeout(t);
  }, [s, naNave, asked]);

  // Sala aberta comigo dentro (inclusive depois de "Jogar de novo"): painel à vista.
  useEffect(() => {
    if (!lobby || !mine) return;
    openPanel("impostor", IMP_ID);
    const t = window.setTimeout(preparaNave, 300);
    return () => window.clearTimeout(t);
  }, [lobby, mine]);

  const portas = s?.portas.length ?? 0;
  useEffect(() => {
    if (portas && naNave) playSfx("imp-porta", true, undefined, { volume: 0.4 });
  }, [portas, naNave]);

  if (naNave) return <Nave />;

  let chip: ReactNode = null;
  if (!panel && lobby && !atConsole) {
    if (mine)
      chip = (
        <FloatChip key="imp-back" onClick={() => openPanel("impostor", IMP_ID)} label={T.imp.chipBack}>
          <span className="grid size-7 place-items-center rounded-full bg-signal/15 text-signal">
            <Siren className="size-3.5" />
          </span>
          <span className="font-medium">{T.imp.chipBack}</span>
        </FloatChip>
      );
    else if (zone === IMP_ZONE)
      chip = (
        <FloatChip key="imp-join" onClick={joinImp} label={T.imp.chipJoin}>
          <span className="grid size-7 place-items-center rounded-full bg-orange text-offwhite">
            <Siren className="size-3.5" />
          </span>
          <span className="font-medium">{T.imp.chipJoin}</span>
          <span className="text-signal">· {T.imp.join}</span>
        </FloatChip>
      );
  }
  return (
    <>
      <AnimatePresence>{panel && <ImpPanel key="imp-panel" />}</AnimatePresence>
      <ChipDock>
        <AnimatePresence>{chip}</AnimatePresence>
      </ChipDock>
    </>
  );
}

// ---- painel da sala -------------------------------------------------------------------------

function ImpPanel() {
  const s = useAct<ImpState>(IMP_ID);
  const me = useSelfId();
  if (!s) return null;
  const sub = (
    <>
      <span>Átrio</span>
      {s.phase !== "idle" && (
        <span className="inline-flex items-center gap-1">
          · <Users className="size-3" aria-hidden /> {s.players.filter((p) => !p.away).length}
        </span>
      )}
    </>
  );
  return (
    <GamePanelShell title={T.imp.title} sub={sub} icon={<Siren className="size-4" />} medium onClose={closePanel}>
      {s.phase === "lobby" && inImp(s, me) ? <Lobby s={s} me={me!} /> : <Outside s={s} />}
    </GamePanelShell>
  );
}

const vezes = (v: number) => `${String(v).replace(".", ",")}x`;
const segundos = (v: number) => `${v}s`;
const simNao = (v: number) => (v ? "Sim" : "Não");
const FORMATO: Partial<Record<ImpAjuste, (v: number) => string>> = {
  infiltrados: (v) => (v ? String(v) : "Auto"),
  velocidade: vezes,
  visaoTripulacao: vezes,
  visaoInfiltrado: vezes,
  recarga: segundos,
  esperaEmergencia: segundos,
  discussao: segundos,
  votacao: segundos,
  revelar: simNao,
  anonimo: simNao,
};

function Ajustes({ s, dono }: { s: ImpState; dono: boolean }) {
  return (
    <details className="rounded-xl bg-offwhite/[0.035] px-3 py-2 ring-1 ring-offwhite/8">
      <summary className="cursor-pointer py-1 text-[13px] font-medium">{T.imp.ajustes}</summary>
      <div className="flex flex-col gap-2 pb-1 pt-2">
        {!dono && <p className="text-xs text-slate">{T.imp.ajustesDono(s.players.find((p) => p.id === s.owner)?.name ?? "")}</p>}
        {(Object.keys(IMP_AJUSTES) as ImpAjuste[]).map((k) => (
          <Segmented<number> key={k} label={T.imp.ajuste[k]} value={s.ajustes[k]} options={IMP_AJUSTES[k].opcoes} disabled={!dono} format={FORMATO[k]} onChange={(v) => send("ajuste", { k, v })} />
        ))}
      </div>
    </details>
  );
}

function Rules() {
  return (
    <ul className="flex flex-col gap-1 text-[13px] leading-snug text-offwhite/85">
      {T.imp.rules.map((r) => (
        <li key={r} className="flex gap-2">
          <span className="mt-[7px] size-1 shrink-0 rounded-full bg-offwhite/50" aria-hidden />
          {r}
        </li>
      ))}
    </ul>
  );
}

function Outside({ s }: { s: ImpState }) {
  const zone = useSelfZone();
  return (
    <>
      <Rules />
      {s.phase === "idle" || s.phase === "lobby" ? (
        zone === IMP_ZONE ? (
          <PrimaryButton onClick={joinImp} className="self-start">
            {T.imp.action}
          </PrimaryButton>
        ) : (
          <p className="text-xs text-slate">{T.imp.lobbyHint}</p>
        )
      ) : (
        <p className="text-xs text-slate">{T.imp.inProgress}</p>
      )}
    </>
  );
}

function Lobby({ s, me }: { s: ImpState; me: string }) {
  const owner = s.owner === me;
  return (
    <>
      <Rules />
      <section className="flex flex-col gap-1.5">
        <span className="label-caps">{T.players(s.players.length)}</span>
        <ul className="flex flex-wrap gap-1.5">
          {s.players.map((p) => (
            <li key={p.id} className={clsx("rounded-full px-2.5 py-1 text-xs ring-1", p.id === me ? "bg-signal/15 ring-signal/40" : "bg-offwhite/[0.06] ring-offwhite/10")}>
              <span className="mr-1.5 inline-block size-2.5 rounded-full align-[-1px]" style={{ background: IMP_CORES[p.cor % IMP_CORES.length]!.base }} aria-hidden />
              {p.name}
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate">{T.imp.lobbyHint}</p>
      </section>
      <Ajustes s={s} dono={owner} />
      <div className="flex items-center gap-2">
        <GhostButton
          onClick={() => {
            send("leave");
            closePanel();
          }}
        >
          {T.leave}
        </GhostButton>
        {owner && (
          <PrimaryButton className="ml-auto" onClick={() => send("start")} disabled={s.players.length < IMP_MIN_PLAYERS}>
            <Play className="size-4" />
            {T.imp.start}
          </PrimaryButton>
        )}
      </div>
      {owner && s.players.length < IMP_MIN_PLAYERS && <p className="-mt-1 text-right text-[11px] text-slate">{T.imp.needPlayers(IMP_MIN_PLAYERS)}</p>}
    </>
  );
}
