import { Component, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useApp } from "../state/store.ts";
import { connect, disconnect, sendInfo } from "../net/session.ts";
import { startMovement, stopMovement } from "../engine/movement.ts";
import { startInteract, stopInteract } from "../engine/interact.ts";
import { toast } from "./toasts.ts";
import { startEmoteKeys } from "../engine/emotes.ts";
import { self } from "../world/registry.ts";
import { placeName } from "../world/zoneLabel.ts";
import { GamesLayer } from "../games/GamesLayer.tsx";
import { Hud } from "./Hud.tsx";

// As duas lentes são carregadas sob demanda: a tela de entrada não baixa nenhum motor gráfico.
const Lens2D = lazy(() => import("../lens2d/LensIso.tsx"));
const Lens3D = lazy(() => import("../lens3d/Lens3D.tsx"));

/** O escritório: lente ativa + HUD. Conecta ao entrar e desconecta ao sair. */
export function WorldView() {
  const { t } = useTranslation();
  const lens = useApp((s) => s.lens);
  const conn = useApp((s) => s.conn);
  const error = useApp((s) => s.error);
  const scene = useSceneRecovery();

  useEffect(() => {
    connect();
    startMovement();
    startInteract();
    const stopEmotes = startEmoteKeys();
    return () => {
      stopEmotes();
      stopInteract();
      stopMovement();
      disconnect();
    };
  }, []);

  // Primeira visita neste navegador: aponta para o guia da estação (uma vez só).
  useEffect(() => {
    if (conn !== "open") return;
    // No atalho de desenvolvimento/testes (?nome=) a dica não aparece.
    if (import.meta.env.DEV && new URLSearchParams(location.search).has("nome")) return;
    let seen = true;
    try {
      seen = localStorage.getItem("infinity.dica.guia") === "1";
      if (!seen) localStorage.setItem("infinity.dica.guia", "1");
    } catch {
      seen = true;
    }
    if (seen) return;
    const id = window.setTimeout(() => toast("Dica: abra o mapa (canto inferior direito) para ver tudo o que dá para fazer na estação.", 9000), 2500);
    return () => window.clearTimeout(id);
  }, [conn]);

  // Avisa os outros sobre a lente em uso.
  useEffect(() => {
    sendInfo({ lens });
  }, [lens]);

  // Nome do lugar onde você está.
  useEffect(() => {
    const id = window.setInterval(() => useApp.getState().setZoneName(placeName(self)), 300);
    return () => window.clearInterval(id);
  }, []);

  // Atalhos: L troca a lente, Esc fecha painéis.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.code === "KeyL" && !e.ctrlKey && !e.metaKey) {
        const s = useApp.getState();
        s.setLens(s.lens === "2d" ? "3d" : "2d");
      }
      if (e.code === "Escape") useApp.getState().togglePeople(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div ref={scene.ref} className="relative h-full w-full overflow-hidden bg-deep">
      {/* Trocar a chave desmonta a lente e cria um contexto WebGL novo. */}
      <LensGuard key={scene.gen} onFail={scene.fail}>
        <Suspense fallback={<Splash text={lens === "3d" ? t("loading.world3d") : t("conn.connecting")} />}>
          {lens === "2d" ? <Lens2D /> : <Lens3D />}
        </Suspense>
      </LensGuard>
      {scene.lost && <SceneLost state={scene.lost} onRetry={scene.retry} />}
      <Hud />
      <GamesLayer />
      {conn !== "open" && <ConnectionOverlay conn={conn} error={error} />}
    </div>
  );
}

/** Espera antes de refazer a cena, para o navegador liberar a placa de vídeo. */
const REDO_MS = 1500;
/** Uma queda por minuto se refaz sozinha; mais que isso, a pessoa decide (evita laço de quedas). */
const AUTO_EVERY_MS = 60_000;

/**
 * O navegador às vezes derruba o desenho 3D da aba (perda do contexto WebGL: o PC dormiu, o driver
 * de vídeo reiniciou, abas demais com 3D). Sem isto a cena fica preta com os nomes por cima.
 */
function useSceneRecovery() {
  const ref = useRef<HTMLDivElement>(null);
  const [gen, setGen] = useState(0);
  const [lost, setLost] = useState<"redoing" | "failed" | null>(null);
  const lastAuto = useRef(-Infinity);
  const retry = () => {
    setLost(null);
    setGen((g) => g + 1);
  };
  const retryRef = useRef(retry);
  retryRef.current = retry;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer = 0;
    // O evento não sobe pela árvore: escuta na fase de captura para pegar o canvas de qualquer lente.
    const onLost = (e: Event) => {
      if (!(e.target instanceof HTMLCanvasElement)) return;
      const now = performance.now();
      if (now - lastAuto.current < AUTO_EVERY_MS) {
        setLost("failed");
        return;
      }
      lastAuto.current = now;
      setLost("redoing");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => retryRef.current(), REDO_MS);
    };
    el.addEventListener("webglcontextlost", onLost, true);
    return () => {
      el.removeEventListener("webglcontextlost", onLost, true);
      window.clearTimeout(timer);
    };
  }, []);

  return { ref, gen, lost, retry, fail: () => setLost("failed") };
}

/** Criar o contexto WebGL pode falhar (placa de vídeo ainda fora): mostra o botão em vez de derrubar o app. */
class LensGuard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.error("[cena] a lente quebrou:", error);
    this.props.onFail();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function SceneLost({ state, onRetry }: { state: "redoing" | "failed"; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="absolute inset-0 grid place-items-center bg-deep/80" role="status" aria-live="polite" data-scene-lost={state}>
      <div className="glass flex flex-col items-center gap-3 rounded-2xl px-5 py-4 text-sm">
        <span>{state === "redoing" ? t("sceneLost.redoing") : t("sceneLost.failed")}</span>
        {state === "failed" && (
          <button type="button" onClick={onRetry} className="rounded-full bg-offwhite/10 px-3 py-1 text-xs hover:bg-offwhite/20">
            {t("sceneLost.retry")}
          </button>
        )}
      </div>
    </div>
  );
}

function Splash({ text }: { text: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-deep">
      <div className="flex flex-col items-center gap-4">
        <img src="/brand/sparkle.svg" alt="" width={44} height={44} className="animate-pulse" />
        <p className="text-sm text-slate">{text}</p>
      </div>
    </div>
  );
}

function ConnectionOverlay({ conn, error }: { conn: string; error: string | null }) {
  const { t } = useTranslation();
  const failed = conn === "error";
  return (
    <div className="absolute inset-x-0 top-16 flex justify-center px-3" role="status" aria-live="polite">
      <div className="glass flex items-center gap-3 rounded-full px-4 py-2 text-sm">
        {!failed && <span className="size-2 animate-pulse rounded-full bg-warn" />}
        {failed && <span className="size-2 rounded-full bg-danger" />}
        <span>{failed ? (error ?? t("conn.error")) : conn === "reconnecting" ? t("conn.reconnecting") : t("conn.connecting")}</span>
        {failed && (
          <button type="button" onClick={() => connect()} className="rounded-full bg-offwhite/10 px-3 py-1 text-xs hover:bg-offwhite/20">
            {t("conn.retry")}
          </button>
        )}
      </div>
    </div>
  );
}
