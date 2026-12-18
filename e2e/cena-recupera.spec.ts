import { expect, test } from "./setup.ts";

/**
 * O navegador derruba o desenho 3D (perda do contexto WebGL): o app refaz a cena sozinho uma vez;
 * se cair de novo logo em seguida, mostra o botão "Recarregar cena".
 */
const lose = () => {
  const c = document.querySelector<HTMLCanvasElement>('[role="application"] canvas');
  const gl = c?.getContext("webgl2") ?? c?.getContext("webgl");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
};

test("cena 3D que cai se refaz sozinha e depois oferece o botão", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/?nome=Queda&lente=2d");
  const canvas = page.locator('[role="application"] canvas');
  await expect(canvas).toHaveCount(1, { timeout: 60_000 });
  const first = await canvas.evaluate((c) => ((c as HTMLCanvasElement & { _gen?: number })._gen = 1));
  expect(first).toBe(1);

  await page.evaluate(lose);
  await expect(page.getByText("A cena 3D caiu. Refazendo…")).toBeVisible();
  await expect(page.getByText("A cena 3D caiu. Refazendo…")).toBeHidden({ timeout: 30_000 });
  // Canvas novo (o antigo foi desmontado).
  await expect.poll(() => canvas.evaluate((c) => (c as HTMLCanvasElement & { _gen?: number })._gen ?? 0), { timeout: 30_000 }).toBe(0);

  // Segunda queda no mesmo minuto: não entra em laço, pede a pessoa.
  await page.evaluate(lose);
  const retry = page.getByRole("button", { name: "Recarregar cena" });
  await expect(retry).toBeVisible();
  await page.screenshot({ path: "test-results/screens/cena-caiu.png" });
  await retry.click();
  await expect(retry).toBeHidden();
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
});
