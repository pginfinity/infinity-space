import {
  IMP_ANDANDO,
  IMP_CONSERTO,
  IMP_ESQUERDA,
  IMP_FANTASMA,
  NAVE_BOTAO,
  NAVE_CORREDORES,
  NAVE_DUTOS,
  NAVE_ESTACOES,
  NAVE_H,
  NAVE_MOVEIS,
  NAVE_PAREDES,
  NAVE_PORTAS,
  NAVE_SALAS,
  NAVE_W,
  naveParedes,
  naveTemPiso,
  naveVisao,
  type EstacaoId,
  type ImpState,
  type Ret,
} from "@infinity/world";
import { IMP_CORES } from "./cores.ts";
import { nave } from "./motor.ts";

/**
 * Desenho da nave em canvas 2D, visto de cima. O que não muda (casco, piso, móveis, consoles) é
 * pintado uma vez num canvas à parte; por quadro só vão portas, gente e a sombra do que não se vê.
 */

type C2 = CanvasRenderingContext2D;

const ESCALA = 40;
const BORDA = 2;
/** Altura da face das paredes do norte, em metros. */
const FACE = 0.55;

/** Piso de cada sala. */
const PISO: Record<string, string> = {
  refeitorio: "#27415F",
  defesa: "#2B3A55",
  oxigenio: "#1F4A4E",
  ponte: "#223A66",
  escudos: "#2A3F63",
  radio: "#2C3A5E",
  carga: "#39405A",
  controle: "#2F3D5B",
  energia: "#34384F",
  motorsul: "#3A3B50",
  motornorte: "#3A3B50",
  nucleo: "#1B3D5F",
  vigia: "#28334F",
  enfermaria: "#2A4F5E",
};

export const pseudo = (i: number) => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

function caixa(c: C2, x: number, z: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, z, w, h, r);
}

function pintaPiso(c: C2, r: Ret, cor: string): void {
  c.fillStyle = cor;
  c.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
  c.strokeStyle = "rgb(0 17 42 / 0.28)";
  c.lineWidth = 0.04;
  c.beginPath();
  for (let x = r[0] + 1; x < r[2]; x++) {
    c.moveTo(x, r[1]);
    c.lineTo(x, r[3]);
  }
  for (let z = r[1] + 1; z < r[3]; z++) {
    c.moveTo(r[0], z);
    c.lineTo(r[2], z);
  }
  c.stroke();
}

function sombra(c: C2, x: number, z: number, rx: number, rz: number): void {
  c.fillStyle = "rgb(0 8 22 / 0.4)";
  c.beginPath();
  c.ellipse(x, z, rx, rz, 0, 0, 7);
  c.fill();
}

function pintaMovel(c: C2, m: (typeof NAVE_MOVEIS)[number]): void {
  if ("r" in m) {
    sombra(c, m.x + 0.08, m.z + 0.22, m.r, m.r);
    if (m.tipo === "assento") {
      c.fillStyle = "#101B33";
      caixa(c, m.x - m.r, m.z - m.r, m.r * 2, m.r * 2, 0.35);
      c.fill();
      c.fillStyle = "#4A6A94";
      caixa(c, m.x - m.r * 0.7, m.z - m.r * 0.7, m.r * 1.4, m.r * 1.4, 0.25);
      c.fill();
      return;
    }
    c.fillStyle = "#6F86A6";
    c.beginPath();
    c.arc(m.x, m.z + 0.1, m.r, 0, 7);
    c.fill();
    c.fillStyle = "#B9C7D9";
    c.beginPath();
    c.arc(m.x, m.z, m.r, 0, 7);
    c.fill();
    c.strokeStyle = "#8DA0BC";
    c.lineWidth = 0.08;
    c.beginPath();
    c.arc(m.x, m.z, m.r * 0.82, 0, 7);
    c.stroke();
    if (m.tipo === "botao") {
      c.fillStyle = "#16243F";
      c.beginPath();
      c.arc(m.x, m.z, 0.58, 0, 7);
      c.fill();
      c.fillStyle = "#9E2F26";
      c.beginPath();
      c.arc(m.x, m.z + 0.06, 0.42, 0, 7);
      c.fill();
      c.fillStyle = "#FF5A4E";
      c.beginPath();
      c.arc(m.x, m.z - 0.04, 0.4, 0, 7);
      c.fill();
    }
    return;
  }
  const [x0, z0, x1, z1] = m.ret;
  const w = x1 - x0;
  const h = z1 - z0;
  c.fillStyle = "rgb(0 8 22 / 0.4)";
  caixa(c, x0 + 0.1, z0 + 0.25, w, h, 0.25);
  c.fill();
  switch (m.tipo) {
    case "motor": {
      c.fillStyle = "#4B566F";
      caixa(c, x0, z0, w, h, 0.5);
      c.fill();
      for (let i = 0; i < 4; i++) {
        c.fillStyle = i % 2 ? "#6C7A96" : "#5A6782";
        c.fillRect(x0 + 0.3 + (i * (w - 0.6)) / 4, z0 + 0.15, (w - 0.6) / 4 - 0.12, h - 0.3);
      }
      const cx = x0 + w / 2;
      const cz = z0 + h / 2;
      c.fillStyle = "#101B33";
      c.beginPath();
      c.arc(cx, cz, 0.95, 0, 7);
      c.fill();
      const g = c.createRadialGradient(cx, cz, 0.1, cx, cz, 0.8);
      g.addColorStop(0, "#DFF6FF");
      g.addColorStop(0.5, "#46AFE3");
      g.addColorStop(1, "#14507A");
      c.fillStyle = g;
      c.beginPath();
      c.arc(cx, cz, 0.75, 0, 7);
      c.fill();
      break;
    }
    case "reator": {
      c.fillStyle = "#31415F";
      caixa(c, x0, z0, w, h, 0.9);
      c.fill();
      const g = c.createLinearGradient(x0, z0, x0, z1);
      g.addColorStop(0, "#0F6EA3");
      g.addColorStop(0.5, "#9BE4FF");
      g.addColorStop(1, "#0F6EA3");
      c.fillStyle = g;
      caixa(c, x0 + 0.35, z0 + 0.35, w - 0.7, h - 0.7, 0.6);
      c.fill();
      c.strokeStyle = "#31415F";
      c.lineWidth = 0.16;
      for (let z = z0 + 0.9; z < z1 - 0.5; z += 0.6) {
        c.beginPath();
        c.moveTo(x0 + 0.3, z);
        c.lineTo(x1 - 0.3, z);
        c.stroke();
      }
      break;
    }
    case "caixas":
      for (let i = 0; i < 6; i++) {
        const bx = x0 + (i % 2) * (w / 2);
        const bz = z0 + Math.floor(i / 2) * (h / 3);
        c.fillStyle = ["#7C8AA5", "#5D7196", "#8E93A8", "#647F9E", "#6B7691", "#7F93AE"][i]!;
        caixa(c, bx + 0.05, bz + 0.05, w / 2 - 0.1, h / 3 - 0.1, 0.1);
        c.fill();
        c.strokeStyle = "rgb(0 17 42 / 0.45)";
        c.lineWidth = 0.06;
        c.strokeRect(bx + 0.25, bz + 0.22, w / 2 - 0.5, h / 3 - 0.44);
      }
      break;
    case "maca":
      c.fillStyle = "#DDE6EF";
      caixa(c, x0, z0, w, h, 0.25);
      c.fill();
      c.fillStyle = "#7FC3D8";
      caixa(c, x0 + 0.6, z0 + 0.08, w - 0.68, h - 0.16, 0.18);
      c.fill();
      break;
    case "bancada":
      c.fillStyle = "#5A6B8C";
      caixa(c, x0, z0, w, h, 0.25);
      c.fill();
      c.fillStyle = "#0B2E4E";
      caixa(c, x0 + 0.25, z0 + 0.25, w - 0.5, h - 0.5, 0.15);
      c.fill();
      c.strokeStyle = "#35C9E0";
      c.lineWidth = 0.06;
      c.strokeRect(x0 + 0.6, z0 + 0.55, 0.7, 0.5);
      c.strokeRect(x0 + 1.5, z0 + 0.7, 0.9, 0.7);
      break;
    case "painel":
      c.fillStyle = "#4B566F";
      caixa(c, x0, z0, w, h, 0.12);
      c.fill();
      for (let i = 0; i < 8; i++) {
        c.fillStyle = pseudo(i) > 0.5 ? "#2BC48A" : "#F2B134";
        c.fillRect(x0 + 0.2 + i * 0.28, z0 + 0.3, 0.12, 0.12);
      }
      break;
  }
}

function pintaConsole(c: C2, id: EstacaoId): void {
  const { x, z } = NAVE_ESTACOES[id];
  // O painel fica encostado na parede mais próxima; sem parede perto, é um console no chão.
  const lado = ([[0, -1], [1, 0], [-1, 0], [0, 1]] as const).find(([dx, dz]) => !naveTemPiso(x + dx * 0.95, z + dz * 0.95));
  c.save();
  c.translate(x, z);
  if (lado) {
    c.rotate(Math.atan2(lado[0], -lado[1]));
    c.translate(0, -0.18);
  }
  c.fillStyle = "#16243F";
  caixa(c, -0.52, -0.34, 1.04, 0.62, 0.1);
  c.fill();
  c.fillStyle = "#0F6EA3";
  caixa(c, -0.42, -0.26, 0.84, 0.36, 0.06);
  c.fill();
  c.fillStyle = "#9BE4FF";
  c.fillRect(-0.34, -0.19, 0.36, 0.06);
  c.fillRect(-0.34, -0.06, 0.56, 0.06);
  c.fillStyle = "#8A93A3";
  for (let i = 0; i < 4; i++) c.fillRect(-0.34 + i * 0.2, 0.14, 0.1, 0.07);
  c.restore();
}

function pintaDuto(c: C2, x: number, z: number): void {
  c.fillStyle = "#101B33";
  caixa(c, x - 0.6, z - 0.42, 1.2, 0.84, 0.12);
  c.fill();
  c.strokeStyle = "#7789A6";
  c.lineWidth = 0.08;
  c.stroke();
  c.lineWidth = 0.07;
  for (let i = -1; i <= 1; i++) {
    c.beginPath();
    c.moveTo(x - 0.45, z + i * 0.2);
    c.lineTo(x + 0.45, z + i * 0.2);
    c.stroke();
  }
}

function pintaFixo(): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = (NAVE_W + BORDA * 2) * ESCALA;
  cv.height = (NAVE_H + BORDA * 2) * ESCALA;
  const c = cv.getContext("2d")!;
  c.scale(ESCALA, ESCALA);
  c.translate(BORDA, BORDA);
  const pisos: readonly Ret[] = [...NAVE_SALAS.map((s) => s.ret), ...NAVE_CORREDORES];
  // Casco: a planta toda engordada.
  for (const [folga, cor] of [
    [1.15, "#0D1A33"],
    [0.95, "#5B6A86"],
    [0.75, "#2A3754"],
  ] as const) {
    c.fillStyle = cor;
    for (const r of pisos) {
      caixa(c, r[0] - folga, r[1] - folga - FACE / 2, r[2] - r[0] + folga * 2, r[3] - r[1] + folga * 2 + FACE / 2, 0.8);
      c.fill();
    }
  }
  for (const r of NAVE_CORREDORES) pintaPiso(c, r, "#30405C");
  for (const s of NAVE_SALAS) pintaPiso(c, s.ret, PISO[s.id] ?? "#30405C");
  // Faces das paredes do norte, com rodapé em sombra.
  for (const w of NAVE_PAREDES) {
    if (w.a.z !== w.b.z || !naveTemPiso((w.a.x + w.b.x) / 2, w.a.z + 0.5)) continue;
    const g = c.createLinearGradient(0, w.a.z - FACE, 0, w.a.z);
    g.addColorStop(0, "#8A9AB8");
    g.addColorStop(1, "#5C6C8B");
    c.fillStyle = g;
    c.fillRect(w.a.x, w.a.z - FACE, w.b.x - w.a.x, FACE);
    c.fillStyle = "rgb(0 8 22 / 0.3)";
    c.fillRect(w.a.x, w.a.z, w.b.x - w.a.x, 0.22);
  }
  c.strokeStyle = "#AEBBD0";
  c.lineCap = "round";
  c.lineWidth = 0.16;
  c.beginPath();
  for (const w of NAVE_PAREDES) {
    const dz = w.a.z === w.b.z && naveTemPiso((w.a.x + w.b.x) / 2, w.a.z + 0.5) ? -FACE : 0;
    c.moveTo(w.a.x, w.a.z + dz);
    c.lineTo(w.b.x, w.b.z + dz);
  }
  c.stroke();
  for (const v of NAVE_DUTOS) pintaDuto(c, v.x, v.z);
  for (const id of Object.keys(NAVE_ESTACOES) as EstacaoId[]) pintaConsole(c, id);
  for (const m of NAVE_MOVEIS) pintaMovel(c, m);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "rgb(242 240 239 / 0.3)";
  for (const s of NAVE_SALAS) {
    const w = s.ret[2] - s.ret[0];
    texto(c, s.nome.toUpperCase(), (s.ret[0] + s.ret[2]) / 2, s.ret[3] - (s.ret[3] - s.ret[1] > 8 ? 2 : 1), `700 ${Math.min(0.85, (w * 1.35) / s.nome.length) * 100}px NORD, sans-serif`);
  }
  return cv;
}

let fixoCv: HTMLCanvasElement | null = null;
/** Canvas do mapa pronto (pintado na primeira vez que alguém entra na nave). */
export function mapaFixo(): HTMLCanvasElement {
  return (fixoCv ??= pintaFixo());
}

// ---- gente --------------------------------------------------------------------------------------

export interface Visual {
  cor: number;
  pele: string;
  cabelo: string;
}

/** Astronauta da casa: capacete transparente com o rosto da pessoa, traje na cor da partida. */
export function pintaPessoa(c: C2, x: number, z: number, v: Visual, o: { fase?: number; f?: number; gelo?: boolean; alfa?: number } = {}): void {
  const { fase = 0, f = 0, gelo, alfa = 1 } = o;
  const cor = IMP_CORES[v.cor % IMP_CORES.length]!;
  const anda = f & IMP_ANDANDO ? Math.sin(fase * 2) : 0;
  const fantasma = !!(f & IMP_FANTASMA);
  c.save();
  c.translate(x, z);
  c.globalAlpha = alfa * (fantasma ? 0.5 : 1);
  if (!fantasma) sombra(c, 0, 0.05, 0.4, 0.16);
  else c.translate(0, Math.sin(performance.now() / 400 + x) * 0.07 - 0.15);
  if (f & IMP_ESQUERDA) c.scale(-1, 1);
  c.lineWidth = 0.05;
  c.strokeStyle = cor.escuro;
  // pernas
  if (fantasma) {
    c.fillStyle = cor.base;
    c.beginPath();
    c.moveTo(-0.24, -0.35);
    c.quadraticCurveTo(-0.2, 0.1, 0.12, 0.12);
    c.quadraticCurveTo(0.24, -0.05, 0.24, -0.35);
    c.fill();
  } else
    for (const s of [-1, 1]) {
      c.fillStyle = cor.escuro;
      caixa(c, s * 0.13 - 0.1 + anda * s * 0.09, -0.32 - Math.max(0, anda * s) * 0.08, 0.2, 0.36, 0.08);
      c.fill();
    }
  // mochila e corpo
  c.fillStyle = "#C9D3E0";
  caixa(c, -0.4, -0.78, 0.2, 0.42, 0.08);
  c.fill();
  c.fillStyle = cor.base;
  caixa(c, -0.27, -0.84, 0.54, 0.6, 0.18);
  c.fill();
  c.stroke();
  c.fillStyle = "#F2F0EF";
  caixa(c, 0.0, -0.66, 0.18, 0.13, 0.03);
  c.fill();
  // braço
  c.save();
  c.translate(0, -0.68);
  c.rotate(anda * 0.5);
  c.fillStyle = cor.base;
  caixa(c, -0.17, 0, 0.16, 0.36, 0.08);
  c.fill();
  c.stroke();
  c.restore();
  // cabeça dentro do capacete
  c.fillStyle = v.pele;
  c.beginPath();
  c.arc(0.03, -1.04, 0.2, 0, 7);
  c.fill();
  c.fillStyle = v.cabelo;
  c.beginPath();
  c.arc(0.01, -1.08, 0.21, Math.PI * 0.85, Math.PI * 1.95);
  c.quadraticCurveTo(0.05, -1.12, -0.18, -0.98);
  c.fill();
  c.fillStyle = "#16243F";
  c.beginPath();
  c.arc(0.08, -1.02, 0.026, 0, 7);
  c.arc(0.18, -1.02, 0.026, 0, 7);
  c.fill();
  c.fillStyle = "rgb(155 228 255 / 0.2)";
  c.strokeStyle = "#E8ECF2";
  c.lineWidth = 0.05;
  c.beginPath();
  c.arc(0, -1.05, 0.31, 0, 7);
  c.fill();
  c.stroke();
  c.strokeStyle = "rgb(255 255 255 / 0.8)";
  c.beginPath();
  c.arc(0, -1.05, 0.23, -2.5, -1.8);
  c.stroke();
  if (gelo) {
    c.fillStyle = "rgb(120 205 245 / 0.5)";
    c.strokeStyle = "#DFF6FF";
    c.lineWidth = 0.06;
    c.beginPath();
    c.moveTo(-0.55, 0.12);
    c.lineTo(-0.6, -0.9);
    c.lineTo(-0.3, -1.48);
    c.lineTo(0.35, -1.45);
    c.lineTo(0.62, -0.95);
    c.lineTo(0.55, 0.12);
    c.closePath();
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(-0.6, -0.9);
    c.lineTo(-0.25, -0.75);
    c.lineTo(-0.3, -1.48);
    c.moveTo(-0.25, -0.75);
    c.lineTo(-0.2, 0.1);
    c.stroke();
  }
  c.restore();
}

function nomeAcima(c: C2, x: number, z: number, nome: string, cor: string, alfa: number): void {
  c.globalAlpha = alfa;
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.lineWidth = 10;
  c.lineJoin = "round";
  c.strokeStyle = "rgb(0 10 28 / 0.85)";
  c.fillStyle = cor;
  texto(c, nome, x, z - 1.5, "600 36px Geist, sans-serif", true);
  c.globalAlpha = 1;
}

/** Texto em metros: o Chrome desenha errado fonte menor que 1 px, então escreve 100x maior e encolhe. */
function texto(c: C2, t: string, x: number, z: number, font: string, contorno = false): void {
  c.save();
  c.translate(x, z);
  c.scale(0.01, 0.01);
  c.font = font;
  if (contorno) c.strokeText(t, 0, 0);
  c.fillText(t, 0, 0);
  c.restore();
}

// ---- quadro -------------------------------------------------------------------------------------

export interface Cena {
  s: ImpState;
  eu: string;
  vivo: boolean;
  /** Duto onde estou (aí ninguém me vê, nem eu). */
  duto: string | null;
  infiltrado: boolean;
  parceiros: readonly string[];
  /** Estações das minhas tarefas de agora. */
  alvos: readonly EstacaoId[];
  visual: (id: string) => Visual;
  nomes: ReadonlyMap<string, string>;
  falando: Readonly<Record<string, boolean>>;
  /** Quem dá para congelar, reportar agora (ganha contorno). */
  foco: string | null;
}

const nevoa = document.createElement("canvas");
const ALEM = [[0, -0.6], [0.6, 0], [0, 0.6], [-0.6, 0], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6], [-0.6, -0.6]] as const;
const estrelas = Array.from({ length: 220 }, (_, i) => ({ x: pseudo(i), y: pseudo(i + 500), r: 0.4 + pseudo(i + 900) * 1.3, p: 0.04 + pseudo(i + 1300) * 0.1 }));

export function pxPorMetro(w: number, h: number): number {
  return Math.min(90, Math.max(26, Math.min(h / 12, w / 13)));
}

export function desenhaCena(c: C2, w: number, h: number, dpr: number, cena: Cena, now: number): void {
  const m = pxPorMetro(w, h);
  const { eu } = nave;
  const { s } = cena;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = "#020B18";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#C9DDF2";
  for (const e of estrelas) {
    const x = (((e.x * w - eu.x * m * e.p) % w) + w) % w;
    const y = (((e.y * h - eu.z * m * e.p) % h) + h) % h;
    c.globalAlpha = 0.25 + e.r * 0.3;
    c.fillRect(x, y, e.r, e.r);
  }
  c.globalAlpha = 1;

  const mundo = (g: C2, k: number) => g.setTransform(m * k, 0, 0, m * k, (w / 2 - eu.x * m) * k, (h / 2 - eu.z * m) * k);
  mundo(c, dpr);
  const fixo = mapaFixo();
  c.drawImage(fixo, -BORDA, -BORDA, fixo.width / ESCALA, fixo.height / ESCALA);

  // Portas fechadas
  for (const sala of s.portas)
    for (const [a, b] of NAVE_PORTAS[sala] ?? []) {
      const deitada = a.z === b.z;
      c.fillStyle = "#1A2947";
      if (deitada) c.fillRect(a.x, a.z - FACE, b.x - a.x, FACE + 0.12);
      else c.fillRect(a.x - 0.18, a.z - FACE, 0.36, b.z - a.z + FACE);
      c.fillStyle = "#F2B134";
      if (deitada) for (let x = a.x; x < b.x; x += 0.6) c.fillRect(x, a.z - 0.28, 0.3, 0.12);
      else for (let z = a.z; z < b.z; z += 0.6) c.fillRect(a.x - 0.06, z, 0.12, 0.3);
    }

  // Luz das câmeras: pisca quando alguém está olhando
  if (nave.camera && Math.floor(now / 450) % 2 === 0)
    for (const [x, z] of [
      [20, 5.1],
      [8.5, 16],
      [32, 17.1],
      [50.8, 15],
    ] as const) {
      c.fillStyle = "#FF5A4E";
      c.beginPath();
      c.arc(x, z, 0.12, 0, 7);
      c.fill();
    }

  // Painéis que pedem atenção: conserto em vermelho, tarefa no destaque
  const pulso = 0.55 + 0.45 * Math.sin(now / 260);
  const marca = (id: EstacaoId, cor: string) => {
    const p = NAVE_ESTACOES[id];
    c.globalAlpha = pulso;
    c.strokeStyle = cor;
    c.lineWidth = 0.09;
    caixa(c, p.x - 0.68, p.z - 0.62, 1.36, 1.1, 0.2);
    c.stroke();
    c.globalAlpha = 1;
  };
  if (!cena.infiltrado) for (const id of cena.alvos) marca(id, "#F2B134");
  if (s.sabotagem) for (const id of IMP_CONSERTO[s.sabotagem.tipo]) if (!s.sabotagem.prontos.includes(id)) marca(id, "#FF5A4E");
  if (s.emergenciaEm <= 0 && !s.sabotagem) {
    c.strokeStyle = "rgb(255 90 78 / 0.5)";
    c.lineWidth = 0.06;
    c.beginPath();
    c.arc(NAVE_BOTAO.x, NAVE_BOTAO.z, 0.5 + pulso * 0.12, 0, 7);
    c.stroke();
  }

  // Sombra do que não se vê (congelado vê tudo)
  if (cena.vivo) {
    const k = dpr * 0.5;
    if (nevoa.width !== Math.ceil(w * k) || nevoa.height !== Math.ceil(h * k)) {
      nevoa.width = Math.ceil(w * k);
      nevoa.height = Math.ceil(h * k);
    }
    const g = nevoa.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "copy";
    g.fillStyle = "rgb(1 7 18 / 0.93)";
    g.fillRect(0, 0, nevoa.width, nevoa.height);
    g.globalCompositeOperation = "destination-out";
    mundo(g, k);
    const r = nave.raio;
    const luz = g.createRadialGradient(eu.x, eu.z, r * 0.72, eu.x, eu.z, r + 0.5);
    luz.addColorStop(0, "#000");
    luz.addColorStop(1, "rgb(0 0 0 / 0)");
    g.fillStyle = luz;
    // Um pouco além da parede, para a face dela aparecer: o mesmo recorte deslocado em volta, num
    // preenchimento só (um contorno grosso custava mais que o resto da cena sem placa de vídeo).
    const visao = naveVisao(eu, r + 0.5, naveParedes(s.portas));
    g.beginPath();
    for (const [dx, dz] of ALEM) {
      visao.forEach((p, i) => (i ? g.lineTo(p.x + dx, p.z + dz) : g.moveTo(p.x + dx, p.z + dz)));
      g.closePath();
    }
    g.fill();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(nevoa, 0, 0, w * dpr, h * dpr);
    mundo(c, dpr);
  }

  // Gente por cima da sombra: o servidor só mandou quem está à vista.
  const fila: { z: number; pinta: () => void }[] = [];
  const corDoNome = (id: string) => (cena.parceiros.includes(id) ? "#FF9A78" : "#F2F0EF");
  for (const [id, x, z] of nave.gelos)
    fila.push({
      z,
      pinta: () => {
        pintaPessoa(c, x, z, cena.visual(id), { gelo: true });
        if (cena.foco === id) contorno(c, x, z);
      },
    });
  for (const [id, b] of nave.outros)
    fila.push({
      z: b.z,
      pinta: () => {
        const alfa = Math.min(1, (now - b.desde) / 140);
        if (cena.foco === id) contorno(c, b.x, b.z);
        pintaPessoa(c, b.x, b.z, cena.visual(id), { fase: b.fase, f: b.f, alfa });
        if (cena.falando[id]) voz(c, b.x, b.z);
        nomeAcima(c, b.x, b.z, cena.nomes.get(id) ?? "", corDoNome(id), alfa * (b.f & IMP_FANTASMA ? 0.6 : 1));
      },
    });
  if (!cena.duto)
    fila.push({
      z: eu.z,
      pinta: () => {
        pintaPessoa(c, eu.x, eu.z, cena.visual(cena.eu), { fase: eu.fase, f: eu.f | (cena.vivo ? 0 : IMP_FANTASMA) });
        nomeAcima(c, eu.x, eu.z, cena.nomes.get(cena.eu) ?? "", corDoNome(cena.eu), 1);
      },
    });
  for (const it of fila.sort((a, b) => a.z - b.z)) it.pinta();
}

function contorno(c: C2, x: number, z: number): void {
  c.strokeStyle = "#EE5C29";
  c.lineWidth = 0.07;
  c.beginPath();
  c.ellipse(x, z + 0.05, 0.6, 0.26, 0, 0, 7);
  c.stroke();
}

function voz(c: C2, x: number, z: number): void {
  c.strokeStyle = "#2BC48A";
  c.lineWidth = 0.06;
  c.beginPath();
  c.arc(x, z - 1.05, 0.4, 0, 7);
  c.stroke();
}

/** Pedaço do mapa com gente por cima (telas das câmeras). */
export function desenhaCamera(c: C2, w: number, h: number, ret: Ret, gente: readonly [string, number, number, number][], gelos: readonly [string, number, number][], visual: (id: string) => Visual): void {
  const k = Math.max(w / (ret[2] - ret[0]), h / (ret[3] - ret[1]));
  c.setTransform(k, 0, 0, k, -ret[0] * k, -ret[1] * k);
  c.fillStyle = "#020B18";
  c.fillRect(ret[0], ret[1], ret[2] - ret[0], ret[3] - ret[1]);
  const fixo = mapaFixo();
  c.drawImage(fixo, -BORDA, -BORDA, fixo.width / ESCALA, fixo.height / ESCALA);
  for (const [id, x, z] of gelos) pintaPessoa(c, x, z, visual(id), { gelo: true });
  for (const [id, x, z, f] of gente) pintaPessoa(c, x, z, visual(id), { f, fase: performance.now() / 130 });
}
