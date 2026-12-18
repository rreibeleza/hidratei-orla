import { test, expect, devices } from '@playwright/test';

const TELAS = 'test-results/telas';

test.use({ ...devices['Galaxy Tab S9 landscape'], serviceWorkers: 'block' });

test('início com a arte ao lado do texto e cadastro sem rolagem lateral', async ({ page }) => {
  await page.goto('/');
  const arte = await page.locator('.arte').boundingBox();
  const botao = await page.getByRole('button', { name: 'Quero me cadastrar' }).boundingBox();
  expect(botao.x).toBeGreaterThan(arte.x + arte.width - 1); // lado a lado
  await page.screenshot({ path: `${TELAS}/06-inicio-paisagem.png` });
  await page.getByRole('button', { name: 'Quero me cadastrar' }).click();
  await page.screenshot({ path: `${TELAS}/07-cadastro-paisagem.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
