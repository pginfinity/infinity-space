import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointer, type ReactNode } from "react";
import { clsx } from "clsx";
import { Check, X } from "lucide-react";
import { IMP_CONSERTO, IMP_ID, IMP_TAREFAS, type EstacaoId, type ImpState, type ImpTipoTarefa } from "@infinity/world";
import { sendAct } from "../../registry.ts";
import { useApp } from "../../../state/store.ts";
import { PrimaryButton, playSfx } from "../shared.tsx";
import { useImpLocal } from "../impostorStore.ts";
import { T } from "../strings.ts";
import { pseudo } from "./desenho.ts";

/**
 * Minijogos da nave: um por tipo de tarefa e um por sabotagem. Cada um só avisa que terminou
 * (`fim`); quem vale é o servidor, que confere posição e tempo mínimo.
 */

const G = T.nave.jogos;
type Jogo = (p: { fim: () => void; e: EstacaoId }) => ReactNode;

const sortear = <X,>(l: readonly X[]): X[] => {
  const out = [...l];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};
const entre = (a: number, b: number) => a + Math.random() * (b - a);
const tique = () => playSfx("imp-tique", true, undefined, { volume: 0.35 });
const erro = () => playSfx("imp-erro", true, undefined, { volume: 0.35 });

/** Chama `fn` a cada quadro com o tempo passado em segundos. */
function useQuadro(fn: (dt: number) => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let last = performance.now();
    let id = requestAnimationFrame(function passo(now) {
      ref.current(Math.min(0.5, (now - last) / 1000)); // teto só para a volta de uma aba escondida
      last = now;
      id = requestAnimationFrame(passo);
    });
    return () => cancelAnimationFrame(id);
  }, []);
}

/** Ponto do mouse nas unidades do desenho. */
function ponto(e: RPointer<SVGElement>): { x: number; y: number } {
  const svg = e.currentTarget.ownerSVGElement ?? (e.currentTarget as SVGSVGElement);
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: p.x, y: p.y };
}

const Dica = ({ children }: { children: ReactNode }) => (
  <p className="min-h-5 text-center text-[13px] text-offwhite/85" role="status">
    {children}
  </p>
);
const tela = "w-full touch-none select-none rounded-xl bg-deep ring-1 ring-offwhite/10";

/** Barra que enche. */
const Barra = ({ f, cor = "bg-signal" }: { f: number; cor?: string }) => (
  <div className="h-3 overflow-hidden rounded-full bg-offwhite/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(f * 100)}>
    <div className={clsx("h-full rounded-full", cor)} style={{ width: `${Math.min(1, f) * 100}%` }} />
  </div>
);

/** Segurar para encher: mouse, dedo, Espaço ou Enter. */
function useSegura(segundos: number, fim: () => void, esvazia = 0) {
  const [on, setOn] = useState(false);
  const [f, setF] = useState(0);
  const pronto = useRef(false);
  useQuadro((dt) => {
    if (pronto.current) return;
    const n = Math.max(0, Math.min(1, f + (on ? dt / segundos : -dt * esvazia)));
    if (n !== f) setF(n);
    if (n >= 1) {
      pronto.current = true;
      fim();
    }
  });
  useEffect(() => {
    const solta = () => setOn(false);
    for (const ev of ["pointerup", "pointercancel", "blur"]) window.addEventListener(ev, solta);
    return () => {
      for (const ev of ["pointerup", "pointercancel", "blur"]) window.removeEventListener(ev, solta);
    };
  }, []);
  const tecla = (v: boolean) => (e: React.KeyboardEvent) => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    setOn(v);
  };
  return { f, on, props: { onPointerDown: () => setOn(true), onKeyDown: tecla(true), onKeyUp: tecla(false), onBlur: () => setOn(false) } };
}

const botaoSegura = "touch-none select-none rounded-xl bg-orange px-5 py-4 text-sm font-semibold text-offwhite transition-transform active:scale-[0.97]";

// ---- tarefas ------------------------------------------------------------------------------------

const Cartao: Jogo = ({ fim }) => {
  const [v, setV] = useState(0);
  const [msg, setMsg] = useState<string>(G.cartao.inicio);
  const inicio = useRef(0);
  const ok = useRef(false);
  const solte = useRef(false); // errou: só vale de novo depois de soltar o crachá
  const volta = (m: string) => {
    setMsg(m);
    setV(0);
    inicio.current = 0;
    solte.current = true;
    erro();
  };
  const passa = (n: number) => {
    if (ok.current || solte.current) return;
    if (!inicio.current) inicio.current = performance.now();
    setV(n);
    if (n < 100) return;
    const t = performance.now() - inicio.current;
    if (t < 350) return volta(G.cartao.rapido);
    if (t > 1600) return volta(G.cartao.devagar);
    ok.current = true;
    setMsg(G.cartao.aceito);
    fim();
  };
  return (
    <>
      <div className="relative h-44 overflow-hidden rounded-xl bg-deep ring-1 ring-offwhite/10">
        <div className="absolute inset-x-0 top-4 h-9 bg-card-2 text-center font-display text-xs uppercase leading-9 tracking-[0.12em] text-signal">{msg}</div>
        <div className="absolute inset-x-3 top-[74px] h-1.5 rounded-full bg-black/60" />
        <div className="pointer-events-none absolute top-[66px] h-[92px] w-[140px] rounded-xl bg-offwhite p-3 text-space shadow-lg" style={{ left: `calc(12px + (100% - 164px) * ${v / 100})` }}>
          <div className="h-3 rounded-sm bg-space/85" />
          <div className="mt-3 flex items-center gap-2">
            <img src="/brand/sparkle.svg" alt="" aria-hidden className="size-7" />
            <span className="font-display text-[10px] uppercase tracking-[0.1em]">{G.cartao.cracha}</span>
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={v}
          aria-label={G.cartao.dica}
          onChange={(e) => passa(Number(e.target.value))}
          onKeyDown={() => (solte.current = false)}
          onPointerUp={() => {
            if (!ok.current && v > 0) volta(G.cartao.ateOFim);
            solte.current = false;
          }}
          className="mini-cartao absolute inset-x-3 top-[66px] h-[92px] cursor-grab touch-none opacity-0 active:cursor-grabbing"
        />
      </div>
      <Dica>{G.cartao.dica}</Dica>
    </>
  );
};

const FIOS = [
  { cor: "#FF5A4E", s: "▲" },
  { cor: "#2F8BFF", s: "●" },
  { cor: "#F2C230", s: "■" },
  { cor: "#F07AB8", s: "◆" },
];
const Fios: Jogo = ({ fim }) => {
  const [esq, dir] = useMemo(() => [sortear([0, 1, 2, 3]), sortear([0, 1, 2, 3])], []);
  const [ligados, setLigados] = useState<number[]>([]);
  const [pega, setPega] = useState<{ cor: number; x: number; y: number } | null>(null);
  const y = (i: number) => 34 + i * 44;
  const liga = (cor: number) => {
    if (!pega) return;
    setPega(null);
    if (pega.cor !== cor) return erro();
    tique();
    const n = [...ligados, cor];
    setLigados(n);
    if (n.length === 4) fim();
  };
  const fio = (x: number, yy: number, i: number) => `M 34 ${y(i)} C ${(34 + x) / 2} ${y(i)}, ${(34 + x) / 2} ${yy}, ${x} ${yy}`;
  const tecla = (fn: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fn();
    }
  };
  return (
    <>
      <svg
        viewBox="0 0 320 200"
        className={tela}
        onPointerMove={(e) => pega && setPega({ ...pega, ...ponto(e) })}
        onPointerUp={(e) => {
          const p = ponto(e);
          const i = dir.findIndex((_, k) => Math.abs(p.y - y(k)) < 20);
          if (pega && p.x > 250 && i >= 0) liga(dir[i]!);
          // Soltou longe do lado esquerdo: o fio volta. Tocou e soltou no mesmo lugar: segue na mão.
          else if (p.x > 80) setPega(null);
        }}
      >
        {esq.map((c, i) => (
          <g key={c}>
            {ligados.includes(c) && <path d={fio(286, y(dir.indexOf(c)), i)} stroke={FIOS[c]!.cor} strokeWidth={10} fill="none" strokeLinecap="round" />}
            {pega?.cor === c && <path d={fio(Math.max(40, pega.x), pega.y, i)} stroke={FIOS[c]!.cor} strokeWidth={10} fill="none" strokeLinecap="round" pointerEvents="none" />}
            <g
              role="button"
              tabIndex={0}
              aria-label={G.fios.saida(i + 1)}
              data-fio={c}
              className="cursor-grab"
              onPointerDown={(e) => {
                if (ligados.includes(c)) return;
                e.currentTarget.releasePointerCapture?.(e.pointerId);
                setPega({ cor: c, ...ponto(e) });
              }}
              onKeyDown={tecla(() => !ligados.includes(c) && setPega({ cor: c, x: 60, y: y(i) }))}
            >
              <rect x={0} y={y(i) - 15} width={40} height={30} rx={6} fill={FIOS[c]!.cor} />
              <text x={20} y={y(i) + 6} textAnchor="middle" fontSize={16} fill="#00112A">
                {FIOS[c]!.s}
              </text>
            </g>
          </g>
        ))}
        {dir.map((c, i) => (
          <g key={c} role="button" tabIndex={0} aria-label={G.fios.entrada(i + 1)} data-entrada={c} onKeyDown={tecla(() => liga(c))}>
            <rect x={280} y={y(i) - 15} width={40} height={30} rx={6} fill={FIOS[c]!.cor} />
            <text x={300} y={y(i) + 6} textAnchor="middle" fontSize={16} fill="#00112A">
              {FIOS[c]!.s}
            </text>
          </g>
        ))}
      </svg>
      <Dica>{G.fios.dica}</Dica>
    </>
  );
};

const Dados: Jogo = ({ fim, e }) => {
  const envia = e === "co-dados";
  const [f, setF] = useState<number | null>(null);
  const pronto = useRef(false);
  useQuadro((dt) => {
    if (f === null || pronto.current) return;
    // Anda aos trancos, como toda transferência.
    const n = Math.min(1, f + (dt / 5.5) * (Math.sin(f * 21) > 0.2 ? 1.8 : 0.8));
    setF(n);
    if (n >= 1) {
      pronto.current = true;
      fim();
    }
  });
  return (
    <>
      <svg viewBox="0 0 320 130" className={tela} aria-hidden>
        {[50, 270].map((x, i) => (
          <g key={x}>
            <rect x={x - 32} y={42} width={64} height={46} rx={6} fill={i ? "#46AFE3" : "#8A93A3"} />
            <rect x={x - 32} y={34} width={28} height={14} rx={4} fill={i ? "#46AFE3" : "#8A93A3"} />
            <rect x={x - 26} y={52} width={52} height={5} rx={2} fill="rgb(255 255 255 / 0.5)" />
          </g>
        ))}
        {f !== null &&
          [0, 1, 2, 3].map((i) => {
            const t = (f * 9 + i / 4) % 1;
            return <rect key={i} x={84 + t * 144} y={62 - Math.sin(t * Math.PI) * 34} width={12} height={15} rx={2} fill="#F2F0EF" opacity={Math.sin(t * Math.PI)} />;
          })}
      </svg>
      {f === null ? (
        <PrimaryButton onClick={() => setF(0)} className="self-center">
          {envia ? G.dados.enviar : G.dados.baixar}
        </PrimaryButton>
      ) : (
        <>
          <Barra f={f} cor="bg-ok" />
          <Dica>
            {Math.round(f * 100)}% · {G.dados.espere}
          </Dica>
        </>
      )}
    </>
  );
};

const Desvio: Jogo = ({ fim, e }) => {
  const alvo = useMemo(() => Math.floor(Math.random() * 7), []);
  const [v, setV] = useState(0);
  const [girou, setGirou] = useState(false);
  const pronto = useRef(false);
  if (e !== "en-desvio")
    return (
      <>
        <button
          type="button"
          aria-label={G.desvio.girar}
          className="mx-auto rounded-full p-3"
          onClick={() => {
            if (girou) return;
            setGirou(true);
            tique();
            fim();
          }}
        >
          <svg viewBox="0 0 200 200" className="size-48">
            <path d="M0 100H200" stroke={girou ? "#F2C230" : "#33435F"} strokeWidth={18} />
            <circle cx={100} cy={100} r={66} fill="#0D2D55" stroke="#8A93A3" strokeWidth={8} />
            <path d="M48 100H152" stroke={girou ? "#F2C230" : "#8A93A3"} strokeWidth={20} strokeLinecap="round" style={{ transform: `rotate(${girou ? 0 : 90}deg)`, transformOrigin: "100px 100px", transition: "transform .35s ease-out" }} />
          </svg>
        </button>
        <Dica>{G.desvio.girar}</Dica>
      </>
    );
  return (
    <>
      <div className="flex h-48 justify-between gap-1 rounded-xl bg-deep px-4 py-3 ring-1 ring-offwhite/10">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className={clsx("flex flex-col items-center gap-2", i !== alvo && "opacity-35")}>
            <span className={clsx("h-1.5 w-6 rounded-full", i === alvo && v >= 100 ? "bg-ok" : "bg-slate/60")} />
            <input
              type="range"
              min={0}
              max={100}
              value={i === alvo ? v : 30}
              disabled={i !== alvo}
              aria-label={i === alvo ? G.desvio.subir : G.desvio.travada}
              data-alvo={i === alvo || undefined}
              onChange={(ev) => {
                const n = Number(ev.target.value);
                setV(n);
                if (n >= 98 && !pronto.current) {
                  pronto.current = true;
                  tique();
                  fim();
                }
              }}
              className="min-h-0 w-8 flex-1 touch-none accent-[#F2C230]"
              style={{ writingMode: "vertical-lr", direction: "rtl" }}
            />
          </div>
        ))}
      </div>
      <Dica>{G.desvio.subir}</Dica>
    </>
  );
};

interface Pedra {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  g: number;
}
const PEDRAS = 16;
const Asteroides: Jogo = ({ fim }) => {
  const [n, setN] = useState(0);
  const [tiro, setTiro] = useState<{ x: number; y: number; at: number } | null>(null);
  const pedras = useRef<Pedra[]>([]);
  const seq = useRef(0);
  const prox = useRef(0);
  const [, redesenha] = useState(0);
  useQuadro((dt) => {
    prox.current -= dt;
    if (prox.current <= 0 && pedras.current.length < 8) {
      prox.current = 0.4;
      pedras.current.push({ id: seq.current++, x: 340, y: entre(20, 200), vx: -entre(50, 105), vy: entre(-14, 14), r: entre(13, 21), g: entre(0, 360) });
    }
    for (const p of pedras.current) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.g += dt * 40;
    }
    pedras.current = pedras.current.filter((p) => p.x > -30);
    redesenha((k) => k + 1);
  });
  return (
    <>
      <svg
        viewBox="0 0 320 220"
        className={clsx(tela, "cursor-crosshair")}
        onPointerDown={(e) => {
          if (n >= PEDRAS) return;
          const p = ponto(e);
          setTiro({ ...p, at: performance.now() });
          tique();
          const alvo = pedras.current.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < q.r + 7);
          if (!alvo) return;
          pedras.current = pedras.current.filter((q) => q !== alvo);
          setN(n + 1);
          if (n + 1 === PEDRAS) fim();
        }}
      >
        {Array.from({ length: 30 }, (_, i) => (
          <circle key={i} cx={(i * 97) % 320} cy={(i * 53) % 220} r={0.8} fill="#C9DDF2" opacity={0.6} />
        ))}
        {pedras.current.map((p) => (
          <path key={p.id} data-pedra d="M-10 -6 -3 -10 6 -8 10 0 7 8 -2 10 -9 5Z" fill="#7C8AA5" stroke="#4B566F" strokeWidth={1.5} transform={`translate(${p.x} ${p.y}) rotate(${p.g}) scale(${p.r / 10})`} />
        ))}
        {tiro && performance.now() - tiro.at < 130 && <path d={`M0 220 L${tiro.x} ${tiro.y} L320 220`} stroke="#2BC48A" strokeWidth={3} fill="none" />}
        {tiro && <path d={`M${tiro.x - 14} ${tiro.y}h28M${tiro.x} ${tiro.y - 14}v28`} stroke="#2BC48A" strokeWidth={1.5} />}
      </svg>
      <Dica>{G.asteroides(n, PEDRAS)}</Dica>
    </>
  );
};

const Combustivel: Jogo = ({ fim, e }) => {
  const { f, props } = useSegura(3.2, fim);
  const galao = e === "ca-combustivel";
  return (
    <>
      <svg viewBox="0 0 320 170" className={tela} aria-hidden>
        <defs>
          <clipPath id="tanque">{galao ? <path d="M110 40H190L210 62V150H110Z" /> : <rect x={90} y={26} width={140} height={124} rx={30} />}</clipPath>
        </defs>
        <g clipPath="url(#tanque)">
          <rect width={320} height={170} fill="#16243F" />
          <rect y={150 - f * 126} width={320} height={170} fill="#F2B134" />
          <path d={`M0 ${150 - f * 126}q20 -7 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0`} fill="#F2B134" />
        </g>
        {galao ? <path d="M110 40H190L210 62V150H110ZM124 40V24H168V40" fill="none" stroke="#8A93A3" strokeWidth={6} strokeLinejoin="round" /> : <rect x={90} y={26} width={140} height={124} rx={30} fill="none" stroke="#8A93A3" strokeWidth={6} />}
      </svg>
      <button type="button" className={botaoSegura} {...props}>
        {galao ? G.combustivel.galao : G.combustivel.motor}
      </button>
    </>
  );
};

const Lixo: Jogo = ({ fim }) => {
  const { f, on, props } = useSegura(2.4, fim);
  const itens = useMemo(() => Array.from({ length: 16 }, (_, i) => ({ x: 42 + pseudo(i + 40) * 128, y: 70 + pseudo(i + 80) * 78, g: i * 40, c: ["#8A93A3", "#F2B134", "#46AFE3", "#2BA866"][i % 4]! })), []);
  return (
    <>
      <svg viewBox="0 0 320 180" className={tela} aria-hidden>
        <rect x={26} y={14} width={160} height={150} rx={10} fill="#16243F" stroke="#8A93A3" strokeWidth={5} />
        {itens.map((it, i) => (
          <rect key={i} x={-8} y={-6} width={16} height={12} rx={3} fill={it.c} opacity={f >= 1 ? 0 : 1} transform={`translate(${it.x + (on ? Math.sin(performance.now() / 30 + i) * 2 : 0)} ${it.y + f * f * 130}) rotate(${it.g + f * 200})`} clipPath="none" />
        ))}
        <rect x={20} y={167} width={172} height={13} fill="#020B18" />
        <rect x={240} y={20} width={16} height={140} rx={8} fill="#16243F" />
        <g style={{ transform: `translateY(${on ? 92 : 0}px)`, transition: "transform .18s ease-out" }}>
          <rect x={216} y={24} width={64} height={22} rx={11} fill="#FF5A4E" />
        </g>
      </svg>
      <button type="button" className={botaoSegura} {...props}>
        {G.lixo}
      </button>
    </>
  );
};

const Motores: Jogo = ({ fim }) => {
  const [v, setV] = useState(() => (Math.random() < 0.5 ? entre(4, 22) : entre(78, 96)));
  const ok = useRef(false);
  const confere = () => {
    if (ok.current || Math.abs(v - 50) > 3) return;
    ok.current = true;
    setV(50);
    fim();
  };
  const certo = Math.abs(v - 50) <= 3;
  return (
    <>
      <div className="flex gap-3">
        <svg viewBox="0 0 260 180" className={tela} aria-hidden>
          <path d="M0 90H260" stroke={certo ? "#2BC48A" : "#FF5A4E"} strokeWidth={2} strokeDasharray="8 6" />
          <g transform={`translate(40 90) rotate(${(v - 50) * 0.7})`}>
            <path d="M-20 -40H70L120 -26V26L70 40H-20Z" fill="#5A6782" stroke="#8A93A3" strokeWidth={4} />
            <path d="M120 -20L170 -34V34L120 20Z" fill="#46AFE3" />
            <path d="M170 0H230" stroke={certo ? "#2BC48A" : "#F2F0EF"} strokeWidth={2} />
          </g>
        </svg>
        <input type="range" min={0} max={100} step={0.5} value={v} aria-label={G.motores} onChange={(e) => setV(Number(e.target.value))} onPointerUp={confere} onKeyUp={confere} className="w-10 touch-none accent-[#00B7FF]" style={{ writingMode: "vertical-lr" }} />
      </div>
      <Dica>{G.motores}</Dica>
    </>
  );
};

const HEX = [
  [0, 0],
  [0, -1],
  [0.87, -0.5],
  [0.87, 0.5],
  [0, 1],
  [-0.87, 0.5],
  [-0.87, -0.5],
] as const;
const Escudos: Jogo = ({ fim }) => {
  const [on, setOn] = useState(() => {
    const apagados = new Set(sortear(HEX.map((_, i) => i)).slice(0, 4));
    return HEX.map((_, i) => !apagados.has(i));
  });
  return (
    <>
      <svg viewBox="-110 -100 220 200" className={clsx(tela, "max-h-64")}>
        {HEX.map(([x, y], i) => (
          <path
            key={i}
            role="button"
            tabIndex={0}
            aria-pressed={on[i]}
            aria-label={G.escudos.placa(i + 1)}
            d="M-32 0 -16 -28H16L32 0 16 28H-16Z"
            transform={`translate(${x * 61} ${y * 61})`}
            fill={on[i] ? "#9BE4FF" : "#7A2A2A"}
            stroke={on[i] ? "#FFFFFF" : "#FF5A4E"}
            strokeWidth={3}
            className="cursor-pointer"
            onPointerDown={() => troca(i)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && troca(i)}
          />
        ))}
      </svg>
      <Dica>{G.escudos.dica}</Dica>
    </>
  );
  function troca(i: number) {
    if (on.every(Boolean)) return;
    tique();
    const n = on.map((v, k) => (k === i ? !v : v));
    setOn(n);
    if (n.every(Boolean)) fim();
  }
};

const Sequencia: Jogo = ({ fim }) => {
  const ordem = useMemo(() => sortear(Array.from({ length: 10 }, (_, i) => i + 1)), []);
  const [n, setN] = useState(0);
  return (
    <>
      <div className="grid grid-cols-5 gap-2 rounded-xl bg-deep p-3 ring-1 ring-offwhite/10">
        {ordem.map((k) => (
          <button
            key={k}
            type="button"
            className={clsx("aspect-square rounded-lg font-display text-lg font-bold ring-1", k <= n ? "bg-ok/25 text-ok ring-ok/50" : "bg-card-2 text-offwhite ring-offwhite/15 hover:bg-offwhite/15")}
            onClick={() => {
              if (n >= 10) return;
              if (k !== n + 1) {
                erro();
                return setN(0);
              }
              tique();
              setN(k);
              if (k === 10) fim();
            }}
          >
            {k}
          </button>
        ))}
      </div>
      <Dica>{G.sequencia}</Dica>
    </>
  );
};

const RODADAS = 4;
const Memoria: Jogo = ({ fim }) => {
  // Sem repetir a casa anterior: duas piscadas seguidas no mesmo lugar parecem uma só.
  const seq = useMemo(() => Array.from({ length: RODADAS }).reduce<number[]>((l) => [...l, sortear([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((k) => k !== l.at(-1)))[0]!], []), []);
  const [rodada, setRodada] = useState(1);
  const [mostra, setMostra] = useState(0); // passo da demonstração; -1 = sua vez
  const [feitos, setFeitos] = useState(0);
  const [ruim, setRuim] = useState(false);
  useEffect(() => {
    if (mostra < 0) return;
    const t = window.setTimeout(() => setMostra(mostra >= rodada * 2 ? -1 : mostra + 1), mostra === 0 ? 650 : mostra % 2 ? 420 : 160);
    return () => window.clearTimeout(t);
  }, [mostra, rodada]);
  const acesa = mostra > 0 && mostra % 2 === 1 ? seq[(mostra - 1) / 2] : null;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid aspect-square grid-cols-3 gap-1.5 rounded-xl bg-deep p-2.5 ring-1 ring-offwhite/10" aria-hidden>
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} data-acesa={acesa === i || undefined} className={clsx("rounded-md", acesa === i ? "bg-signal" : "bg-card-2")} />
          ))}
        </div>
        <div className={clsx("grid aspect-square grid-cols-3 gap-1.5 rounded-xl p-2.5 ring-1", ruim ? "bg-danger/20 ring-danger" : "bg-deep ring-offwhite/10")}>
          {Array.from({ length: 9 }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={G.memoria.tecla(i + 1)}
              disabled={mostra >= 0}
              className="rounded-md bg-offwhite/80 transition-colors hover:bg-offwhite active:bg-signal disabled:bg-offwhite/20"
              onClick={() => {
                if (seq[feitos] !== i) {
                  erro();
                  setRuim(true);
                  setFeitos(0);
                  return setMostra(0);
                }
                tique();
                setRuim(false);
                if (feitos + 1 < rodada) return setFeitos(feitos + 1);
                setFeitos(0);
                if (rodada === RODADAS) {
                  setMostra(-2);
                  return fim();
                }
                setRodada(rodada + 1);
                setMostra(0);
              }}
            />
          ))}
        </div>
      </div>
      <Dica>{mostra >= 0 ? G.memoria.olhe : G.memoria.repita(rodada, RODADAS)}</Dica>
    </>
  );
};

const Exame: Jogo = ({ fim }) => {
  const [f, setF] = useState(0);
  const pronto = useRef(false);
  const look = useApp((s) => (s.selfId ? s.players[s.selfId]?.look : undefined));
  useQuadro((dt) => {
    if (pronto.current) return;
    const n = Math.min(1, f + dt / 8);
    setF(n);
    if (n >= 1) {
      pronto.current = true;
      fim();
    }
  });
  return (
    <>
      <div className="grid grid-cols-[1fr_1.3fr] gap-3">
        <svg viewBox="0 0 120 170" className={tela} aria-hidden>
          <circle cx={60} cy={44} r={21} fill={look?.skin ?? "#C99A72"} />
          <path d="M28 130V92q0-20 20-20h24q20 0 20 20v38Z" fill="#46AFE3" />
          <ellipse cx={60} cy={146} rx={44} ry={10} fill="none" stroke="#2BC48A" strokeWidth={3} />
          <rect x={10} y={20 + (Math.sin(f * 24) * 0.5 + 0.5) * 112} width={100} height={4} rx={2} fill="#2BC48A" opacity={0.9} />
        </svg>
        <ul className="flex flex-col justify-center gap-2 text-[13px]">
          {G.exame.itens.map((t, i) => (
            <li key={t} className={clsx("flex items-center gap-2", f < (i + 1) / G.exame.itens.length && "text-slate")}>
              <Check className={clsx("size-3.5", f < (i + 1) / G.exame.itens.length ? "opacity-0" : "text-ok")} />
              {t}
            </li>
          ))}
        </ul>
      </div>
      <Barra f={f} cor="bg-ok" />
      <Dica>{G.exame.dica}</Dica>
    </>
  );
};

const Rota: Jogo = ({ fim }) => {
  const pts = useMemo(() => Array.from({ length: 5 }, (_, i) => ({ x: 30 + i * 65, y: entre(35, 165) })), []);
  const [p, setP] = useState(pts[0]!);
  const [n, setN] = useState(1);
  const pega = useRef(false);
  const move = (q: { x: number; y: number }) => {
    if (n >= 5) return;
    setP(q);
    const alvo = pts[n]!;
    if (Math.hypot(q.x - alvo.x, q.y - alvo.y) > 13) return;
    tique();
    setN(n + 1);
    if (n + 1 === 5) {
      pega.current = false;
      setP(alvo);
      fim();
    }
  };
  const solta = () => {
    if (!pega.current) return;
    pega.current = false;
    setP(pts[n - 1]!);
  };
  return (
    <>
      <svg
        viewBox="0 0 320 200"
        className={clsx(tela, "cursor-grab")}
        onPointerDown={(e) => {
          const q = ponto(e);
          if (Math.hypot(q.x - p.x, q.y - p.y) < 28) {
            pega.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => pega.current && move(ponto(e))}
        onPointerUp={solta}
        onPointerCancel={solta}
      >
        <polyline points={pts.map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke="#33557F" strokeWidth={3} strokeDasharray="6 6" />
        <polyline points={[...pts.slice(0, n), p].map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke="#00B7FF" strokeWidth={4} />
        {pts.map((q, i) => (
          <circle key={i} data-ponto cx={q.x} cy={q.y} r={9} fill={i < n ? "#00B7FF" : "#0D2D55"} stroke="#46AFE3" strokeWidth={3} />
        ))}
        <path d="M-12 -10 14 0 -12 10 -6 0Z" fill="#F2F0EF" transform={`translate(${p.x} ${p.y}) rotate(${n < 5 ? (Math.atan2(pts[n]!.y - p.y, pts[n]!.x - p.x) * 180) / Math.PI : 0})`} />
      </svg>
      <Dica>{G.rota}</Dica>
    </>
  );
};

const Direcao: Jogo = ({ fim }) => {
  const [p, setP] = useState(() => {
    const a = entre(0, 6.28);
    return { x: 160 + Math.cos(a) * 75, y: 100 + Math.sin(a) * 65 };
  });
  const pega = useRef(false);
  const ok = useRef(false);
  return (
    <>
      <svg
        viewBox="0 0 320 200"
        className={clsx(tela, "cursor-crosshair")}
        onPointerDown={(e) => {
          if (ok.current) return;
          pega.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setP(ponto(e));
        }}
        onPointerMove={(e) => pega.current && setP(ponto(e))}
        onPointerUp={() => {
          if (!pega.current) return;
          pega.current = false;
          if (Math.hypot(p.x - 160, p.y - 100) > 9) return erro();
          ok.current = true;
          setP({ x: 160, y: 100 });
          fim();
        }}
      >
        <circle cx={160} cy={100} r={88} fill="#0A2547" stroke="#46AFE3" strokeWidth={3} />
        <circle cx={160} cy={100} r={44} fill="none" stroke="#33557F" strokeWidth={2} />
        <circle cx={160} cy={100} r={9} fill="none" stroke="#F2B134" strokeWidth={2.5} />
        <path d={`M72 ${p.y}H248M${p.x} 12V188`} stroke="#F2F0EF" strokeWidth={2} />
        <circle data-mira cx={p.x} cy={p.y} r={14} fill="none" stroke="#F2F0EF" strokeWidth={3} />
      </svg>
      <Dica>{G.direcao}</Dica>
    </>
  );
};

const ANEIS = [
  { cor: "#F2C230", v: 150 },
  { cor: "#2F8BFF", v: -190 },
  { cor: "#35C9E0", v: 235 },
];
const Disjuntor: Jogo = ({ fim }) => {
  const [n, setN] = useState(0);
  const ang = useRef([entre(60, 300), entre(60, 300), entre(60, 300)]);
  const [, redesenha] = useState(0);
  useQuadro((dt) => {
    if (n < 3) ang.current[n] = ang.current[n]! + ANEIS[n]!.v * dt;
    redesenha((k) => k + 1);
  });
  const para = () => {
    if (n >= 3) return;
    const a = (((ang.current[n]! % 360) + 540) % 360) - 180;
    if (Math.abs(a) > 22) {
      erro();
      return setN(0);
    }
    tique();
    ang.current[n] = 0;
    setN(n + 1);
    if (n === 2) fim();
  };
  return (
    <>
      <svg viewBox="0 0 320 190" className={tela} data-anel={n} data-ang={Math.round((((ang.current[n] ?? 0) % 360) + 540) % 360) - 180} aria-hidden>
        {ANEIS.map((a, i) => (
          <g key={a.cor} transform={`translate(${60 + i * 95} 95)`} opacity={i <= n ? 1 : 0.4}>
            <path d="M36 0H48" stroke={i < n ? "#2BC48A" : "#8A93A3"} strokeWidth={14} />
            <circle r={30} fill="none" stroke={a.cor} strokeWidth={7} strokeDasharray="150 38.5" transform={`rotate(${ang.current[i]! + 36})`} />
            <circle r={6} cx={30} fill="#F2F0EF" transform={`rotate(${ang.current[i]})`} />
          </g>
        ))}
      </svg>
      <button type="button" className={botaoSegura} onPointerDown={para} onKeyDown={(e) => !e.repeat && (e.key === " " || e.key === "Enter") && para()}>
        {G.disjuntor.parar}
      </button>
      <Dica>{G.disjuntor.dica}</Dica>
    </>
  );
};

const Filtro: Jogo = ({ fim }) => {
  const [folhas, setFolhas] = useState(() => Array.from({ length: 6 }, (_, i) => ({ id: i, x: entre(110, 290), y: 30 + i * 28, g: entre(0, 360) })));
  const pega = useRef<number | null>(null);
  return (
    <>
      <svg
        viewBox="0 0 320 200"
        className={tela}
        onPointerMove={(e) => {
          const id = pega.current;
          if (id === null) return;
          const p = ponto(e);
          if (p.x >= 42) return setFolhas(folhas.map((f) => (f.id === id ? { ...f, ...p } : f)));
          pega.current = null;
          tique();
          const n = folhas.filter((f) => f.id !== id);
          setFolhas(n);
          if (!n.length) fim();
        }}
        onPointerUp={() => (pega.current = null)}
        onPointerLeave={() => (pega.current = null)}
      >
        <rect x={0} y={14} width={38} height={172} rx={6} fill="#16243F" stroke="#8A93A3" strokeWidth={3} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <path key={i} d={`M8 ${34 + i * 26}H30`} stroke="#8A93A3" strokeWidth={5} strokeLinecap="round" />
        ))}
        {folhas.map((f) => (
          <path key={f.id} data-folha d="M-18 0Q-4 -15 18 0Q-4 15 -18 0ZM-18 0H14" fill="#2BA866" stroke="#156239" strokeWidth={2} className="cursor-grab" transform={`translate(${f.x} ${f.y}) rotate(${f.g})`} onPointerDown={() => (pega.current = f.id)} />
        ))}
      </svg>
      <Dica>{G.filtro}</Dica>
    </>
  );
};

// ---- consertos ----------------------------------------------------------------------------------

const Luz: Jogo = ({ fim }) => {
  const [on, setOn] = useState(() => {
    const apagadas = new Set(sortear([0, 1, 2, 3, 4]).slice(0, 3));
    return [0, 1, 2, 3, 4].map((i) => !apagadas.has(i));
  });
  return (
    <>
      <div className="flex justify-between rounded-xl bg-deep p-4 ring-1 ring-offwhite/10">
        {on.map((v, i) => (
          <button
            key={i}
            type="button"
            role="switch"
            aria-checked={v}
            aria-label={G.luz.chave(i + 1)}
            className="flex flex-col items-center gap-3"
            onClick={() => {
              if (on.every(Boolean)) return;
              tique();
              const n = on.map((x, k) => (k === i ? !x : x));
              setOn(n);
              if (n.every(Boolean)) fim();
            }}
          >
            <span className={clsx("size-4 rounded-full", v ? "bg-ok shadow-[0_0_10px_#2BC48A]" : "bg-offwhite/15")} />
            <span className="relative h-20 w-9 rounded-lg bg-card-2 ring-1 ring-offwhite/20">
              <span className={clsx("absolute inset-x-1 h-9 rounded-md bg-offwhite transition-[top]", v ? "top-1" : "top-10")} />
            </span>
          </button>
        ))}
      </div>
      <Dica>{G.luz.dica}</Dica>
    </>
  );
};

const Sinal: Jogo = ({ fim }) => {
  const alvo = useMemo(() => Math.round(entre(15, 85)), []);
  const [v, setV] = useState(50 - Math.sign(alvo - 50) * 40);
  const ok = useRef(false);
  const ruido = Math.min(1, Math.abs(v - alvo) / 30);
  const certo = Math.abs(v - alvo) <= 2;
  const [t, setT] = useState(0);
  useQuadro((dt) => setT(t + dt));
  // Fica no lugar certo por um instante: só passar por cima não vale.
  useEffect(() => {
    if (!certo || ok.current) return;
    const h = window.setTimeout(() => {
      ok.current = true;
      fim();
    }, 700);
    return () => window.clearTimeout(h);
  }, [certo, fim]);
  const onda = Array.from({ length: 81 }, (_, i) => `${i * 4},${60 + Math.sin(i * 0.35 + t * 5) * 26 * (1 - ruido) + Math.sin(i * 12.9 + t * 60) * 38 * ruido}`).join(" ");
  return (
    <>
      <svg viewBox="0 0 320 120" className={tela} data-alvo={alvo} aria-hidden>
        <polyline points={onda} fill="none" stroke={certo ? "#2BC48A" : "#F2B134"} strokeWidth={2.5} />
      </svg>
      <input type="range" min={0} max={100} value={v} disabled={ok.current} aria-label={G.sinal} onChange={(e) => setV(Number(e.target.value))} className="w-full touch-none accent-[#00B7FF]" />
      <Dica>{G.sinal}</Dica>
    </>
  );
};

const Oxigenio: Jogo = ({ fim }) => {
  const codigo = useMemo(() => String(Math.floor(entre(10000, 99999))), []);
  const [v, setV] = useState("");
  const [ruim, setRuim] = useState(false);
  const tecla = (k: string) => {
    if (v === codigo) return;
    tique();
    setRuim(false);
    if (k === "C") return setV("");
    const n = v + k;
    if (n === codigo) {
      setV(n);
      return fim();
    }
    if (n.length < 5) return setV(n);
    erro();
    setRuim(true);
    setV("");
  };
  return (
    <div className="grid grid-cols-[1.2fr_1fr] gap-4">
      <div className="flex flex-col gap-2">
        <output className={clsx("rounded-lg bg-deep px-3 py-2 text-center font-display text-lg tracking-[0.3em] ring-1", ruim ? "text-danger ring-danger" : "text-signal ring-offwhite/10")}>{v.padEnd(5, "·")}</output>
        <div className="grid grid-cols-3 gap-1.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0"].map((k) => (
            <button key={k} type="button" onClick={() => tecla(k)} aria-label={k === "C" ? G.oxigenio.limpar : k} className="rounded-lg bg-card-2 py-2.5 font-display font-bold ring-1 ring-offwhite/15 hover:bg-offwhite/15">
              {k}
            </button>
          ))}
        </div>
      </div>
      <div className="self-center rounded-md bg-[#F6E7A1] p-4 text-center text-space -rotate-2">
        <p className="text-xs">{G.oxigenio.codigo}</p>
        <p className="font-display text-xl font-bold tracking-[0.12em]" data-codigo>
          {codigo}
        </p>
      </div>
    </div>
  );
};

const Nucleo: Jogo = ({ e }) => {
  const [on, setOn] = useState(false);
  const segura = (v: boolean) => {
    if (v === on) return;
    setOn(v);
    sendAct(IMP_ID, "segurar", { e, on: v });
  };
  const ref = useRef(on);
  ref.current = on;
  useEffect(() => {
    const solta = () => {
      if (!ref.current) return;
      setOn(false);
      sendAct(IMP_ID, "segurar", { e, on: false });
    };
    for (const ev of ["pointerup", "pointercancel", "blur"]) window.addEventListener(ev, solta);
    return () => {
      for (const ev of ["pointerup", "pointercancel", "blur"]) window.removeEventListener(ev, solta);
      solta();
    };
  }, [e]);
  return (
    <>
      <button
        type="button"
        aria-label={G.nucleo.segure}
        aria-pressed={on}
        onPointerDown={() => segura(true)}
        onKeyDown={(ev) => (ev.key === " " || ev.key === "Enter") && segura(true)}
        onKeyUp={() => segura(false)}
        className={clsx("mx-auto touch-none select-none rounded-2xl p-5 ring-2 transition-colors", on ? "bg-signal/25 ring-signal" : "bg-deep ring-danger")}
      >
        <svg viewBox="0 0 120 140" className="h-44" aria-hidden>
          <path
            d="M36 128C22 104 12 92 8 78c-2-9 9-12 14-4l10 14V30c0-11 14-11 14 0v32V18c0-11 15-11 15 0v44V22c0-11 15-11 15 0v42V36c0-11 14-11 14 0v56c0 16-8 24-12 36Z"
            fill={on ? "#00B7FF" : "#33435F"}
            stroke={on ? "#DFF6FF" : "#8A93A3"}
            strokeWidth={4}
          />
        </svg>
      </button>
      <Dica>{on ? G.nucleo.esperando : G.nucleo.segure}</Dica>
    </>
  );
};

// ---- moldura ------------------------------------------------------------------------------------

const TAREFA: Record<ImpTipoTarefa, Jogo> = {
  cartao: Cartao,
  fios: Fios,
  dados: Dados,
  desvio: Desvio,
  asteroides: Asteroides,
  combustivel: Combustivel,
  lixo: Lixo,
  motores: Motores,
  escudos: Escudos,
  sequencia: Sequencia,
  memoria: Memoria,
  exame: Exame,
  rota: Rota,
  direcao: Direcao,
  disjuntor: Disjuntor,
  filtro: Filtro,
};
const CONSERTO = { luz: Luz, radio: Sinal, nucleo: Nucleo, oxigenio: Oxigenio } as const;

const fecha = () => useImpLocal.setState({ jogo: null });

/** Minijogo aberto: descobre qual é pela estação e pela tarefa (ou sabotagem) da vez. */
export function Minijogo({ s, e }: { s: ImpState; e: EstacaoId }) {
  const role = useImpLocal((l) => l.role);
  // Decidido ao abrir: quando o servidor confirma, a tarefa já aponta para o próximo passo.
  const [qual] = useState<{ sab: boolean; nome: string; Jogo: Jogo; id: string } | null>(() => {
    const sab = s.sabotagem;
    if (sab && IMP_CONSERTO[sab.tipo].includes(e)) return { sab: true, nome: T.nave.conserto[sab.tipo], Jogo: CONSERTO[sab.tipo], id: sab.tipo };
    const t = role?.tarefas.find((x) => x.passos[x.feito] === e);
    return t ? { sab: false, nome: IMP_TAREFAS[t.id].nome, Jogo: TAREFA[t.id], id: t.id } : null;
  });
  const [pronto, setPronto] = useState(false);
  const aberto = useRef(performance.now());
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);

  // Conserto que outra pessoa terminou (ou sem nada para jogar aqui): fecha.
  const acabou = !qual || (qual.sab && !s.sabotagem);
  useEffect(() => {
    if (acabou) fecha();
  }, [acabou]);

  useEffect(() => {
    if (!pronto) return;
    // O servidor não aceita terminar antes de 0,9 s.
    const envia = window.setTimeout(() => sendAct(IMP_ID, "feito", { e }), Math.max(0, aberto.current + 1050 - performance.now()));
    const sai = window.setTimeout(fecha, Math.max(700, aberto.current + 1150 - performance.now()));
    return () => {
      window.clearTimeout(envia);
      window.clearTimeout(sai);
    };
  }, [pronto, e]);
  const fim = useRef(() => setPronto(true)).current;

  if (!qual) return null;
  return (
    <div className="absolute inset-0 z-20 grid place-items-center bg-space/55 p-3" onPointerDown={(ev) => ev.target === ev.currentTarget && fecha()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-label={qual.nome} data-minijogo={qual.id} className="nave-abre relative flex max-h-full w-[min(460px,100%)] flex-col gap-3 overflow-y-auto rounded-2xl bg-card p-4 text-offwhite shadow-2xl outline-none ring-1 ring-offwhite/15">
        <header className="flex items-center gap-2">
          <h2 className="flex-1 font-display text-sm font-bold uppercase tracking-[0.08em]">{qual.nome}</h2>
          <button type="button" onClick={fecha} aria-label={T.close} className="rounded-lg p-2 text-slate hover:bg-offwhite/8 hover:text-offwhite">
            <X className="size-4" />
          </button>
        </header>
        <qual.Jogo fim={fim} e={e} />
        {pronto && (
          <div className="nave-abre absolute inset-0 grid place-items-center bg-card/80" role="status">
            <span className="flex items-center gap-2 font-display text-xl font-bold uppercase tracking-[0.08em] text-ok">
              <Check className="size-7" /> {T.nave.pronto}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
