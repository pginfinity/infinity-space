import { create } from "zustand";
import { IMP_ID, type EstacaoId, type ImpRoleEvent, type ImpState } from "@infinity/world";
import { useAct } from "../registry.ts";
import { useApp } from "../../state/store.ts";

/** Estado só desta pessoa no Impostor: papel, o que está aberto na tela e a conversa dos congelados. */
export interface ImpLocal {
  role: (ImpRoleEvent & { at: number }) | null;
  /** Já pedi o papel nesta partida (a página recarregou a atividade no meio). */
  asked: number;
  /** Minijogo aberto, pela estação. */
  jogo: EstacaoId | null;
  tela: "cameras" | "mapa" | "planta" | "sabotar" | null;
  fantasmas: { name: string; text: string }[];
}
export const useImpLocal = create<ImpLocal>(() => ({ role: null, asked: -1, jogo: null, tela: null, fantasmas: [] }));

/** A pessoa está na nave agora? (da largada até sair da tela final) */
export function estaNaNave(s: ImpState | undefined, id: string | null | undefined): boolean {
  return !!s && !!id && s.phase !== "idle" && s.phase !== "lobby" && s.players.some((p) => p.id === id && !p.away);
}

export function useNaNave(): boolean {
  const s = useAct<ImpState>(IMP_ID);
  return estaNaNave(
    s,
    useApp((a) => a.selfId),
  );
}

export function meuPapel(s: ImpState | undefined): (ImpRoleEvent & { at: number }) | null {
  const r = useImpLocal.getState().role;
  return r && s && r.game === s.game ? r : null;
}
