import { expect, test, type Browser, type Page } from "./setup.ts";
import { IMP_TAREFAS, type ImpTipoTarefa } from "../packages/world/src/index.ts";
import { enter, send, shot, walkNear, type W } from "./grupo-comum.ts";
import { imp, joga, observaLuzes, onde, papel, usa, vai, vejo } from "./nave.ts";

/**
 * Impostor na Estação com quatro pessoas: a sala abre no Átrio e a partida acontece na nave.
 * 1) congelar, reportar, reunião e vitória por voto; 2) todas as tarefas e as quatro sabotagens.
 */

const NOMES = ["Ana", "Bruno", "Caio", "Duda"];
const painel = (p: Page) => p.getByRole("dialog", { name: "Impostor na Estação" });
const selfId = (p: Page) => p.evaluate(() => (window as unknown as W).__infinity.store.getState().selfId!);

async function sala(browser: Browser, ajustes: Record<string, number>): Promise<Page[]> {
  const pages: Page[] = [];
  for (const n of NOMES) pages.push(await enter(browser, n, n === "Duda" ? "3d" : "2d"));
  const ana = pages[0]!;
  await expect.poll(async () => (await imp(ana)).phase, { timeout: 20_000 }).toBe("idle");
  await walkNear(ana, { x: 5.4, z: 2.3 }, 0.5);
  await ana.keyboard.press("KeyE");
  await expect(painel(ana).getByRole("button", { name: "Começar" })).toBeDisabled({ timeout: 8000 });
  for (const p of pages.slice(1)) {
    await p.getByRole("button", { name: "Impostor na Estação" }).click();
    await expect(painel(p).getByText("Ana", { exact: true })).toBeVisible({ timeout: 8000 });
  }
  for (const [k, v] of Object.entries(ajustes)) await send(ana, "impostor", "ajuste", { k, v });
  await painel(ana).getByText("Ajustes").first().click();
  await shot(ana, "grupo-impostor-lobby");
  await painel(ana).getByRole("button", { name: "Começar" }).click();
  for (const p of pages) await expect(p.locator("[data-imp-intro]")).toBeVisible({ timeout: 10_000 });
  return pages;
}

async function separa(pages: Page[]) {
  const papeis = await Promise.all(pages.map(async (p) => (await papel(p))!.role));
  expect(papeis.filter((r) => r === "impostor")).toHaveLength(1);
  const infiltrado = pages[papeis.indexOf("impostor")]!;
  return { infiltrado, nome: NOMES[pages.indexOf(infiltrado)]!, crew: pages.filter((p) => p !== infiltrado) as [Page, Page, Page] };
}

const semIntro = (pages: Page[]) => Promise.all(pages.map((p) => expect(p.locator("[data-imp-intro]")).toHaveCount(0, { timeout: 8000 })));

test("Impostor: nave, congelar, fantasma, reunião e vitória por voto", async ({ browser }) => {
  test.setTimeout(840_000);
  const pages = await sala(browser, { esperaEmergencia: 60 });
  const antes = await Promise.all(pages.map((p) => p.evaluate(() => ({ x: (window as unknown as W).__infinity.self.x, z: (window as unknown as W).__infinity.self.z }))));
  const { infiltrado, nome, crew } = await separa(pages);
  const [c1, c2, c3] = crew;
  await c1.waitForTimeout(2200);
  await shot(infiltrado, "grupo-impostor-papel-infiltrado");
  await shot(c1, "grupo-impostor-papel-tripulacao");
  await semIntro(pages);

  // Nada de atalho até a tarefa; a lista diz só a sala.
  await expect(c1.getByText(/Ir até lá/)).toHaveCount(0);
  await expect(c1.locator("[data-imp-task]").first()).toBeVisible();
  // Botão de emergência: espera no começo.
  await vai(c1, { x: 33, z: 8 });
  await expect(c1.getByRole("button", { name: "Emergência" })).toBeDisabled();
  await shot(c1, "grupo-impostor-refeitorio");

  // Visão: quem está em outra sala não chega nem pela rede.
  await vai(c2, "ef-exame");
  const c2Id = await selfId(c2);
  await expect.poll(() => vejo(c1)).not.toContain(c2Id);
  // c2 anda também pelo teclado.
  const p0 = await onde(c2);
  await c2.keyboard.down("KeyD");
  await expect.poll(async () => Math.hypot((await onde(c2)).x - p0.x, (await onde(c2)).z - p0.z)).toBeGreaterThan(0.8);
  await c2.keyboard.up("KeyD");

  // O infiltrado vai até c2 e congela.
  await vai(infiltrado, await onde(c2), 1);
  await expect.poll(() => vejo(infiltrado)).toContain(c2Id);
  await expect(infiltrado.getByRole("button", { name: "Congelar" })).toBeEnabled({ timeout: 25_000 });
  await shot(infiltrado, "grupo-impostor-congelar");
  await infiltrado.keyboard.press("KeyQ");
  await expect(c2.locator("[data-congelado]")).toBeVisible({ timeout: 5000 });
  await shot(c2, "grupo-impostor-fantasma");
  // Fantasma passa pela parede.
  const g0 = await onde(c2);
  await c2.keyboard.down("KeyA");
  await expect.poll(async () => g0.x - (await onde(c2)).x, { timeout: 15_000 }).toBeGreaterThan(6);
  await c2.keyboard.up("KeyA");
  await shot(c2, "grupo-impostor-parede");

  // c3 acha o bloco de gelo e reporta.
  const gelo = await onde(infiltrado);
  await vai(c3, gelo, 1);
  await expect(c3.getByRole("button", { name: "Reportar" })).toBeEnabled({ timeout: 5000 });
  await shot(c3, "grupo-impostor-gelo");
  await c3.keyboard.press("KeyR");
  for (const p of pages) await expect(p.locator("[data-reuniao]")).toBeVisible({ timeout: 8000 });
  const msg = c3.getByRole("textbox", { name: "Mensagem da reunião" });
  await msg.fill("Vi alguém saindo da enfermaria");
  await msg.press("Enter");
  await expect(c1.getByText("Vi alguém saindo da enfermaria")).toBeVisible({ timeout: 5000 });
  await c1.waitForTimeout(1000);
  await shot(c1, "grupo-impostor-reuniao");
  await expect(c1.locator('[data-reuniao="votacao"]')).toBeVisible({ timeout: 40_000 });
  await expect(c2.getByRole("button", { name: `Votar em ${nome}` })).toBeDisabled();
  for (const p of [c1, c3]) {
    await p.getByRole("button", { name: `Votar em ${nome}` }).click();
    if (p === c1) await shot(p, "grupo-impostor-votacao");
    await p.getByRole("button", { name: "Confirmar" }).click();
  }
  await infiltrado.getByRole("button", { name: "Pular" }).click();
  await expect(c1.locator("[data-imp-result]")).toBeVisible({ timeout: 8000 });
  await c1.waitForTimeout(3000);
  await shot(c1, "grupo-impostor-resultado");
  for (const p of pages) await expect(p.locator('[data-imp-final="crew"]')).toBeVisible({ timeout: 15_000 });
  await shot(c1, "grupo-impostor-vitoria");
  await shot(infiltrado, "grupo-impostor-derrota");

  // Todo mundo volta para onde estava.
  for (const p of pages) await p.getByRole("button", { name: "Sair do jogo" }).click();
  await expect.poll(async () => (await imp(c1)).phase).toBe("idle");
  for (const [i, p] of pages.entries()) {
    await expect(p.locator("[data-nave]")).toHaveCount(0);
    expect(await p.evaluate(() => ({ x: (window as unknown as W).__infinity.self.x, z: (window as unknown as W).__infinity.self.z }))).toEqual(antes[i]);
  }
});

test("Impostor: todas as tarefas e as quatro sabotagens", async ({ browser }) => {
  test.setTimeout(1_700_000);
  const pages = await sala(browser, { tarefas: 8, velocidade: 1.5 });
  const { infiltrado, crew } = await separa(pages);
  const [c1, c2] = crew;
  await semIntro(pages);

  const sabota = async (nome: RegExp, tipo: string) => {
    await infiltrado.bringToFront();
    await infiltrado.keyboard.press("KeyX");
    const b = infiltrado.getByRole("dialog", { name: "Sabotar" }).getByRole("button", { name: nome });
    await expect(b).toBeEnabled({ timeout: 45_000 });
    await shot(infiltrado, "grupo-impostor-sabotar");
    await b.click();
    await expect(c1.locator(`[data-sabotagem="${tipo}"]`)).toBeVisible({ timeout: 5000 });
  };
  const acabou = async () => expect.poll(async () => (await imp(c1)).sabotagem).toBeNull();
  const foto = (p: Page) => (id: string) => shot(p, `nave-mini-${id}`);

  await vai(infiltrado, "vi-cameras");
  await infiltrado.keyboard.press("KeyE");
  await infiltrado.waitForTimeout(500);
  await shot(infiltrado, "grupo-impostor-cameras");
  await infiltrado.keyboard.press("Escape");
  await vai(infiltrado, "co-mapa");
  await infiltrado.keyboard.press("KeyE");
  await infiltrado.waitForTimeout(500);
  await shot(infiltrado, "grupo-impostor-mapa");
  await infiltrado.keyboard.press("Escape");

  await vai(c1, "en-luz");
  await sabota(/Luz/, "luz");
  await c1.waitForTimeout(1500);
  await shot(c1, "grupo-impostor-escuro");
  await usa(c1);
  await joga(c1, foto(c1));
  await acabou();

  await vai(c1, "ra-sinal");
  await sabota(/Comunica|Rádio/, "radio");
  await usa(c1);
  await joga(c1, foto(c1));
  await acabou();

  await Promise.all([vai(c1, "ox-o2"), vai(c2, "co-o2")]);
  await sabota(/Oxig/, "oxigenio");
  for (const p of [c1, c2]) {
    await usa(p);
    await joga(p, foto(p));
  }
  await acabou();

  await Promise.all([vai(c1, "nu-a"), vai(c2, "nu-b")]);
  await sabota(/Reator|Núcleo/, "nucleo");
  await shot(c1, "grupo-impostor-alarme");
  for (const p of [c1, c2]) {
    await usa(p);
    const c = (await p.locator("[data-minijogo=nucleo] button").last().boundingBox())!;
    await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await p.mouse.down();
    if (p === c1) await shot(c1, "nave-mini-nucleo");
  }
  await acabou();
  for (const p of [c1, c2]) await p.mouse.up();

  // Cada um faz as próprias tarefas até a tripulação vencer.
  const feitos = new Set<string>();
  await Promise.all(
    crew.map(async (p) => {
      for (let i = 0; i < 40; i++) {
        const r = await papel(p);
        const t = r?.tarefas.find((x) => x.feito < x.passos.length);
        if (!t || (await imp(p)).phase !== "playing") return;
        await vai(p, t.passos[t.feito]!);
        await usa(p);
        feitos.add(await joga(p, foto(p)));
        await expect.poll(async () => (await papel(p))?.tarefas.find((x) => x.id === t.id)?.feito).not.toBe(t.feito);
      }
    }),
  );
  console.log("minijogos jogados:", [...feitos].sort().join(", "));
  await expect(c1.locator('[data-imp-final="crew"]')).toBeVisible({ timeout: 15_000 });
  await c1.getByRole("button", { name: "Jogar de novo" }).click();
  await expect(painel(c1)).toBeVisible({ timeout: 8000 });
  for (const p of pages) await send(p, "impostor", "leave");
});

test("Impostor: cada minijogo, um por um", async ({ browser }) => {
  test.setTimeout(900_000);
  const pages = await sala(browser, {});
  const { crew } = await separa(pages);
  await semIntro(pages);
  const p = crew[0];
  await p.bringToFront();
  const falhas: string[] = [];
  for (const id of Object.keys(IMP_TAREFAS) as ImpTipoTarefa[]) {
    for (const opcoes of IMP_TAREFAS[id].passos) {
      const e = opcoes[0]!;
      await observaLuzes(p);
      // Abre direto, sem andar: aqui só interessa o jogo da tela (o servidor recusa o "feito" de longe).
      await p.evaluate(
        ([id, e]) => {
          const l = (window as any).__infinity.nave.local;
          l.setState({ role: { ...l.getState().role, tarefas: [{ id, passos: [e], feito: 0 }] }, jogo: e });
        },
        [id, e] as const,
      );
      const erro = await joga(p, (j) => shot(p, `nave-mini-${j}`)).then(() => null, String);
      if (erro) {
        falhas.push(`${id} em ${e}: ${erro.slice(0, 120)}`);
        await shot(p, `nave-falha-${id}`);
        await p.evaluate(() => (window as any).__infinity.nave.local.setState({ jogo: null }));
      }
    }
  }
  expect(falhas).toEqual([]);
  for (const x of pages) await send(x, "impostor", "leave");
});
