import { expect, test } from "./setup.ts";
import { SHOTS, enter, objectOf, waitOnline, walk, type W } from "./escritorio-helpers.ts";

/**
 * Agente de deploy do Supremacy: o robô anda pelo Dev Lab (sem notícias, fica na base, na
 * janela norte), com o balão do que a fila faz agora. A Ana (2D) chega perto da base, aperta E e lê o
 * cartão da fila; o Bruno (3D) vê o robô também.
 * Com o Supremacy ligado no servidor (SUPREMACY_URL e SUPREMACY_SERVICE_TOKEN), o cartão traz o que
 * sobe e quantos esperam; sem ele, o robô diz que está sem notícias.
 */
test("agente de deploy: robô no Dev Lab, balão e cartão da fila", async ({ browser }) => {
  const a = await enter(browser, "Ana", "2d");
  const b = await enter(browser, "Bruno", "3d");
  await waitOnline(a, 2);

  const robot = await objectOf(a, "deploy-agent");
  const front = { x: robot.pos.x, z: robot.pos.z + 1.2 };
  await walk(a, front, 0.7);
  await walk(b, { x: robot.pos.x + 1.6, z: robot.pos.z + 2.4 }, 0.9);

  // O balão com o nome aparece para quem está perto.
  await expect(a.getByText("Agente de deploy").first()).toBeVisible({ timeout: 8000 });
  await expect(a.getByText(/Ver a fila de deploy/).first()).toBeVisible({ timeout: 5000 });
  await a.waitForTimeout(800);
  await a.screenshot({ path: `${SHOTS}/escritorio-agente-2d.png` });
  // Na ronda ele pode estar do outro lado da sala: espera voltar.
  await expect(b.getByText("Agente de deploy").first()).toBeVisible({ timeout: 40_000 });
  await b.waitForTimeout(800);
  await b.screenshot({ path: `${SHOTS}/escritorio-agente-3d.png` });

  await a.keyboard.press("KeyE");
  const card = a.getByRole("dialog", { name: "Fila de produção" });
  await expect(card).toBeVisible({ timeout: 5000 });
  const fila = await a.evaluate(() => ((window as unknown as W).__infinity.acts.state.getState().acts["agente-deploy"]?.state as { fila: unknown }).fila);
  if (fila) await expect(card.getByRole("region", { name: "Subindo agora" })).toBeVisible();
  else await expect(card).toContainText("sem notícias do Supremacy", { ignoreCase: true });
  await a.screenshot({ path: `${SHOTS}/escritorio-agente-cartao.png` });

  // Esc fecha.
  await a.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
});
