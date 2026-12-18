import { NAVE_ESTACOES, navePasso, naveLivre, naveTemPiso, NAVE_H, NAVE_W, type EstacaoId, type ImpState, type Vec2 } from "../packages/world/src/index.ts";
import { expect, type Page } from "./setup.ts";
import { actState } from "./grupo-comum.ts";

/** Ajuda dos testes do Impostor: andar pela nave e jogar cada minijogo com o mouse, como uma pessoa. */

interface NaveHook {
  __infinity: {
    nave: {
      vivo: { eu: Vec2; toque: Vec2 | null; outros: Map<string, Vec2> };
      local: { getState(): { role: { role: string; partners: string[]; tarefas: { id: string; passos: EstacaoId[]; feito: number }[] } | null } };
    };
  };
}

export const imp = (p: Page) => actState<ImpState>(p, "impostor");
export const onde = (p: Page): Promise<Vec2> => p.evaluate(() => ({ x: (window as unknown as NaveHook).__infinity.nave.vivo.eu.x, z: (window as unknown as NaveHook).__infinity.nave.vivo.eu.z }));
export const papel = (p: Page) => p.evaluate(() => (window as unknown as NaveHook).__infinity.nave.local.getState().role);
export const vejo = (p: Page): Promise<string[]> => p.evaluate(() => [...(window as unknown as NaveHook).__infinity.nave.vivo.outros.keys()]);

const G = 0.5;
/** Caminho em grade de meio metro, com a mesma colisão do jogo. */
function caminho(de: Vec2, para: Vec2, perto: number): Vec2[] {
  const n = Math.ceil(NAVE_W / G) + 1;
  const em = (k: number): Vec2 => ({ x: (k % n) * G, z: Math.floor(k / n) * G });
  const ini = Math.round(de.z / G) * n + Math.round(de.x / G);
  const veio = new Map<number, number>();
  const fila: number[] = [];
  for (const dz of [0, -1, 1]) for (const dx of [0, -1, 1]) if (naveLivre(em(ini + dz * n + dx)) && navePasso(de, em(ini + dz * n + dx))) (veio.set(ini + dz * n + dx, -1), fila.push(ini + dz * n + dx));
  let melhor = fila[0] ?? ini;
  const d = (k: number) => Math.hypot(em(k).x - para.x, em(k).z - para.z);
  for (let i = 0; i < fila.length; i++) {
    const k = fila[i]!;
    if (d(k) < d(melhor) && naveTemPiso(em(k).x, em(k).z)) melhor = k;
    if (d(k) < perto) break;
    for (const v of [k + 1, k - 1, k + n, k - n]) {
      const p = em(v);
      if (veio.has(v) || p.x < 0 || p.z < 0 || p.z > NAVE_H || !naveLivre(p) || !navePasso(em(k), p)) continue;
      veio.set(v, k);
      fila.push(v);
    }
  }
  const out: Vec2[] = [];
  for (let k = melhor; k !== -1 && veio.has(k); k = veio.get(k)!) out.unshift(em(k));
  return out;
}

/** Anda pela nave até perto do ponto (ou da estação), segurando a direção como no toque. */
export async function vai(page: Page, alvo: EstacaoId | Vec2, perto = 0.9): Promise<void> {
  const para = typeof alvo === "string" ? NAVE_ESTACOES[alvo] : alvo;
  const rota = caminho(await onde(page), para, perto);
  const chegou = await page.evaluate(async (pts) => {
    const n = (window as unknown as NaveHook).__infinity.nave.vivo;
    const fim = performance.now() + 120_000;
    for (const p of pts) {
      for (;;) {
        const dx = p.x - n.eu.x;
        const dz = p.z - n.eu.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.3) break;
        if (performance.now() > fim) return ((n.toque = null), false);
        n.toque = { x: dx / d, z: dz / d };
        await new Promise((r) => requestAnimationFrame(r));
      }
    }
    n.toque = null;
    return true;
  }, rota);
  expect(chegou, `chegar em ${JSON.stringify(alvo)}`).toBe(true);
  await page.waitForTimeout(250);
}

type P = { x: number; y: number };
async function centro(l: ReturnType<Page["locator"]>): Promise<P> {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function arrasta(page: Page, de: P, para: P, passos = 8): Promise<void> {
  await page.mouse.move(de.x, de.y);
  await page.mouse.down();
  await page.mouse.move(para.x, para.y, { steps: passos });
  await page.mouse.up();
}
async function segura(page: Page, alvo: P, ms: number): Promise<void> {
  await page.mouse.move(alvo.x, alvo.y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

/** Anota as luzes da memória na ordem em que acendem. Chamar antes de abrir: a primeira acende logo. */
export const observaLuzes = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __luzes: number[]; __olho?: MutationObserver };
    w.__luzes = [];
    w.__olho?.disconnect();
    w.__olho = new MutationObserver((l) => {
      for (const m of l) {
        const e = m.target as HTMLElement;
        if (e.hasAttribute("data-acesa")) w.__luzes.push([...e.parentElement!.children].indexOf(e));
      }
    });
    w.__olho.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-acesa"] });
  });

/** Joga o minijogo aberto até o fim. Devolve qual era. */
export async function joga(page: Page, foto?: (id: string) => Promise<void>): Promise<string> {
  const tela = page.locator("[data-minijogo]");
  await expect(tela).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(1000);
  const id = (await tela.getAttribute("data-minijogo"))!;
  await foto?.(id);
  const svg = tela.locator("svg[viewBox='0 0 320 200']");
  switch (id) {
    case "cartao": {
      const b = (await tela.locator("input").boundingBox())!;
      const y = b.y + b.height / 2;
      // Cada movimento espera um quadro: em máquina lenta, menos passos para caber no tempo do leitor.
      for (const passos of [14, 6, 3, 2, 14, 6, 3, 2]) {
        await page.mouse.move(b.x + 70, y);
        await page.mouse.down();
        for (let i = 1; i <= passos; i++) {
          await page.waitForTimeout(630 / passos);
          await page.mouse.move(b.x + 70 + ((b.width - 130) * i) / passos, y);
        }
        await page.mouse.up();
        if (await tela.getByText("Aceito").count()) break;
      }
      break;
    }
    case "fios":
      for (const c of [0, 1, 2, 3]) await arrasta(page, await centro(tela.locator(`[data-fio="${c}"] rect`)), await centro(tela.locator(`[data-entrada="${c}"] rect`)));
      break;
    case "dados":
      await tela.getByRole("button", { name: /Baixar|Enviar/ }).click();
      break;
    case "desvio": {
      const barra = tela.locator("input[data-alvo]");
      if (await barra.count()) {
        const b = (await barra.boundingBox())!;
        await arrasta(page, { x: b.x + b.width / 2, y: b.y + b.height - 8 }, { x: b.x + b.width / 2, y: b.y - 4 });
      } else await tela.locator("button:has(svg[viewBox='0 0 200 200'])").click();
      break;
    }
    case "asteroides":
      for (let i = 0; i < 400 && (await tela.getByText("Pronto!").count()) === 0; i++) {
        const p = await page.evaluate(() => {
          for (const e of document.querySelectorAll("[data-pedra]")) {
            const r = e.getBoundingClientRect();
            const s = e.closest("svg")!.getBoundingClientRect();
            const x = r.x + r.width / 2;
            if (x > s.x + 5 && x < s.right - 5) return { x, y: r.y + r.height / 2 };
          }
          return null;
        });
        if (p) await page.mouse.click(p.x, p.y);
        await page.waitForTimeout(60);
      }
      break;
    case "combustivel":
    case "lixo":
      await segura(page, await centro(tela.locator("button").last()), 4200);
      break;
    case "motores": {
      const c = await centro(tela.locator("input"));
      await page.mouse.click(c.x, c.y);
      break;
    }
    case "escudos":
      for (let i = 0; i < 4; i++) {
        const c = await centro(tela.locator("[aria-pressed=false]").first());
        await page.mouse.click(c.x, c.y);
      }
      break;
    case "sequencia":
      for (let i = 1; i <= 10; i++) await tela.getByRole("button", { name: String(i), exact: true }).click();
      break;
    case "memoria":
      for (let rodada = 1; rodada <= 4; rodada++) {
        const luzes = () => page.evaluate(() => (window as unknown as { __luzes: number[] }).__luzes);
        const antes = (rodada * (rodada - 1)) / 2;
        await expect.poll(async () => (await luzes()).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(antes + rodada);
        const seq = (await luzes()).slice(antes);
        for (const k of seq) await tela.getByRole("button", { name: new RegExp(`${k + 1}$`) }).click();
      }
      break;
    case "exame":
      break;
    case "rota": {
      const pts = await Promise.all([0, 1, 2, 3, 4].map((i) => centro(svg.locator("[data-ponto]").nth(i))));
      await page.mouse.move(pts[0]!.x, pts[0]!.y);
      await page.mouse.down();
      for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y, { steps: 8 });
      await page.mouse.up();
      break;
    }
    case "direcao":
      await arrasta(page, await centro(svg.locator("[data-mira]")), await centro(svg));
      break;
    case "disjuntor":
      await page.evaluate(async () => {
        const s = document.querySelector("[data-anel]")!;
        const b = [...document.querySelectorAll("[data-minijogo] button")].at(-1)!;
        const fim = performance.now() + 90_000;
        while (s.getAttribute("data-anel") !== "3" && performance.now() < fim) {
          if (Math.abs(Number(s.getAttribute("data-ang"))) < 20) {
            b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            await new Promise((r) => setTimeout(r, 120));
          }
          await new Promise((r) => requestAnimationFrame(r));
        }
      });
      break;
    case "filtro": {
      const b = (await svg.boundingBox())!;
      for (let i = 0; i < 6; i++) {
        const c = await centro(tela.locator("[data-folha]").last());
        await arrasta(page, c, { x: b.x + b.width * 0.05, y: c.y });
      }
      break;
    }
    case "luz":
      for (let i = 0; i < 3; i++) await tela.locator("[role=switch][aria-checked=false]").first().click();
      break;
    case "radio":
      await tela.locator("input").fill((await tela.locator("[data-alvo]").getAttribute("data-alvo"))!);
      break;
    case "oxigenio":
      for (const k of (await tela.locator("[data-codigo]").innerText()).trim()) await tela.getByRole("button", { name: k, exact: true }).click();
      break;
    default:
      throw new Error(`minijogo sem roteiro: ${id}`);
  }
  await expect(tela, `terminar ${id}`).toHaveCount(0, { timeout: 15_000 });
  return id;
}

/** Espera o botão acender e usa o que está perto. */
export async function usa(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: "Usar" })).toBeEnabled({ timeout: 10_000 });
  await observaLuzes(page);
  await page.keyboard.press("KeyE");
}
