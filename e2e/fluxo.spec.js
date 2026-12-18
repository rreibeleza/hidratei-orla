import { test, expect } from '@playwright/test';
import http from 'node:http';
import { cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const TELAS = 'test-results/telas';
const ENVIO = 'https://cadastro.eibeleza.com.br/cadastro';
// Nenhum teste fala com o servidor de produção. Quem testa o envio troca esta rota.
test.beforeEach(async ({ context }) => { await context.route(ENVIO, (r) => r.fulfill({ status: 503, body: '{}' })); });

// Cópia de docs/ num servidor só deste teste: dá para "publicar" uma versão nova por cima sem mexer no que os outros servem.
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
async function servirCopia() {
  const dir = await mkdtemp(path.join(tmpdir(), 'hidratei-orla-'));
  await cp('docs', dir, { recursive: true });
  let buscasDoSW = 0;
  const servidor = http.createServer(async (req, res) => {
    const caminho = new URL(req.url, 'http://x').pathname;
    if (caminho === '/sw.js') buscasDoSW++;
    const arq = path.join(dir, caminho.replace(/\/$/, '/index.html'));
    try {
      const corpo = await readFile(arq);
      res.writeHead(200, { 'content-type': TIPOS[path.extname(arq)] ?? 'application/octet-stream' });
      res.end(corpo);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const publicar = async (arquivo, de, para) => writeFile(path.join(dir, arquivo), (await readFile(path.join(dir, arquivo), 'utf8')).replace(de, para));
  return {
    url: `http://127.0.0.1:${servidor.address().port}/`, publicar, buscasDoSW: () => buscasDoSW,
    fechar: async () => { servidor.close(); await rm(dir, { recursive: true, force: true }); },
  };
}

async function cadastrar(page, { nome = 'ana souza', cel = '21998765432', email = 'Ana@Gmail.com', nasc = '10031995', insta = '@Ana.Souza', aceite = true } = {}) {
  await page.getByRole('button', { name: 'Quero me cadastrar' }).click();
  await page.getByLabel('Nome completo').fill(nome);
  await page.getByLabel('Celular').fill(cel);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Data de nascimento').fill(nasc);
  await page.getByLabel('Instagram').fill(insta);
  if (aceite) await page.getByLabel('Autorizo a Hidratei').check();
  await page.getByRole('button', { name: 'Cadastrar' }).click();
}

async function entrarPromotora(page) {
  await page.getByRole('button', { name: 'Promotora' }).click();
  await page.getByPlaceholder('PIN').fill('2424');
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test.describe('sem service worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('fluxo: cadastro → confirmação com número → lista da promotora → planilha', async ({ page }) => {
    await page.addInitScript(() => { navigator.canShare = () => false; });
    await page.goto('/');
    await expect(page.locator('.arte')).toBeVisible();
    expect(await page.locator('.arte').evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true); // a arte carregou de verdade
    await page.screenshot({ path: `${TELAS}/01-inicio.png` });

    await page.getByRole('button', { name: 'Quero me cadastrar' }).click();
    await page.screenshot({ path: `${TELAS}/02-cadastro.png` });
    await page.getByRole('button', { name: 'Voltar' }).click();
    await cadastrar(page);
    await expect(page.locator('#pronto')).toBeVisible();
    await expect(page.locator('#pronto-nome')).toHaveText('Ana');
    await expect(page.locator('#pronto-numero')).toHaveText('001');
    await page.screenshot({ path: `${TELAS}/03-pronto.png` });
    await page.getByRole('button', { name: 'Concluir' }).click();

    await cadastrar(page, { nome: 'Bruno Lima', cel: '21987654321', email: 'bruno@x.com', insta: '' });
    await expect(page.locator('#pronto-numero')).toHaveText('002');
    await page.getByRole('button', { name: 'Concluir' }).click();

    await entrarPromotora(page);
    const itens = page.locator('#lista-cadastros li');
    await expect(itens).toHaveCount(2);
    await expect(itens.first()).toContainText('002'); // mais recente em cima
    await expect(page.locator('#lista-cadastros li', { hasText: 'Ana Souza' })).toContainText('(21) 99876-5432 · ana@gmail.com');
    await expect(page.locator('#barra-resumo')).toContainText('2 cadastro(s) aguardando envio');
    await expect(itens.first()).toContainText('Aguardando envio');
    await page.screenshot({ path: `${TELAS}/04-promotora.png` });

    await page.getByPlaceholder('Buscar').fill('99876'); // pedaço do celular da Ana (o do Bruno não tem)
    await expect(itens).toHaveCount(1);
    await expect(itens.first()).toContainText('Ana Souza');
    await page.getByPlaceholder('Buscar').fill('2'); // número do cadastro
    await expect(itens).toHaveCount(1);
    await expect(itens.first()).toContainText('Bruno Lima');
    await page.getByPlaceholder('Buscar').fill('');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar planilha' }).click();
    const arq = await download;
    expect(arq.suggestedFilename()).toMatch(/^hidratei-rio-cadastros-\d{12}\.csv$/);
    const csv = await readFile(await arq.path(), 'utf8');
    const linhas = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(linhas[0]).toBe('numero;nome;celular;email;instagram;nascimento;aceita_contato;cadastrado_em;registro');
    expect(linhas[1]).toMatch(/^1;Ana Souza;\(21\) 99876-5432;ana@gmail\.com;ana\.souza;10\/03\/1995;sim;\d{2}\/\d{2}\/\d{4} \d{2}:\d{2};[0-9a-f-]{36}$/);
    expect(linhas[2]).toMatch(/^2;Bruno Lima;\(21\) 98765-4321;bruno@x\.com;;10\/03\/1995;sim;/);
  });

  test('validação: campos obrigatórios, aceite, menor de 18 e celular repetido', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Quero me cadastrar' }).click();
    await page.getByRole('button', { name: 'Cadastrar' }).click();
    for (const campo of ['nome', 'celular', 'email', 'nascimento', 'aceite']) {
      await expect(page.locator(`[data-erro="${campo}"]`)).not.toBeEmpty();
    }
    await expect(page.locator('[data-erro="instagram"]')).toBeEmpty(); // opcional
    await page.screenshot({ path: `${TELAS}/05-erros.png`, fullPage: true });
    await page.getByRole('button', { name: 'Voltar' }).click();

    await cadastrar(page, { aceite: false });
    await expect(page.locator('[data-erro="aceite"]')).toContainText('autorização');
    await expect(page.locator('#cadastro')).toBeVisible(); // não gravou
    await page.getByRole('button', { name: 'Voltar' }).click();

    const hoje = new Date();
    const menor = `${String(hoje.getDate()).padStart(2, '0')}${String(hoje.getMonth() + 1).padStart(2, '0')}${hoje.getFullYear() - 17}`;
    await cadastrar(page, { nasc: menor });
    await expect(page.locator('[data-erro="nascimento"]')).toContainText('18 anos');
    await page.getByRole('button', { name: 'Voltar' }).click();

    await cadastrar(page);
    await expect(page.locator('#pronto-numero')).toHaveText('001');
    await page.getByRole('button', { name: 'Concluir' }).click();
    await cadastrar(page, { nome: 'Outra Pessoa', email: 'outra@x.com' }); // mesmo celular
    await expect(page.locator('[data-erro="celular"]')).toContainText('já foi cadastrado (nº 001)');
  });

  test('início volta limpo: os dados de quem desistiu não ficam no formulário', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Quero me cadastrar' }).click();
    await page.getByLabel('Nome completo').fill('Ana Souza');
    await page.getByRole('button', { name: 'Voltar' }).click();
    await page.getByRole('button', { name: 'Quero me cadastrar' }).click();
    await expect(page.getByLabel('Nome completo')).toHaveValue('');
  });
});

test.describe('envio ao servidor', () => {
  test.use({ serviceWorkers: 'block' });
  let servidor;
  let estado;
  const PORTA = 4300 + Math.floor(Math.random() * 100);

  test.beforeAll(async () => {
    estado = await mkdtemp(path.join(tmpdir(), 'cadastro-e2e-'));
    servidor = spawn(process.execPath, ['servidor/servidor.mjs'], {
      // Graph numa porta fechada: aqui só importa o que o tablet vê (o servidor guardou?); a planilha é testada à parte
      env: { ...process.env, PORTA: String(PORTA), ESTADO: estado, ORIGENS: 'http://localhost:4174', GRAPH_URL: 'http://127.0.0.1:9/v1.0', LOGIN_URL: 'http://127.0.0.1:9', MS_REFRESH_TOKEN: 'x', MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', EXCEL_ID: 'X' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    await new Promise((ok) => servidor.stdout.once('data', ok));
  });
  test.afterAll(async () => { servidor.kill(); await rm(estado, { recursive: true, force: true }); });

  test('cadastro chega ao servidor; sem conexão fica aguardando e vai sozinho quando volta; recusa aparece para a promotora', async ({ page, context }) => {
    let fora = true;
    let recusar = false;
    await context.route(ENVIO, async (r) => {
      if (fora) return r.abort('internetdisconnected');
      if (recusar) return r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': 'http://localhost:4174' }, body: JSON.stringify({ ok: false, erro: 'Celular inválido.' }) });
      return r.fulfill({ response: await r.fetch({ url: `http://127.0.0.1:${PORTA}/cadastro` }) });
    });
    await page.goto('/');
    await cadastrar(page);
    await expect(page.locator('#pronto-numero')).toHaveText('001');
    await page.getByRole('button', { name: 'Concluir' }).click();
    await entrarPromotora(page);
    await expect(page.locator('#barra-resumo')).toContainText('1 cadastro(s) aguardando envio — sem internet');
    await page.screenshot({ path: `${TELAS}/08-aguardando.png` });

    fora = false;
    await page.getByRole('button', { name: 'Enviar agora' }).click();
    await expect(page.locator('#barra-resumo')).toHaveText('✓ 1 cadastro(s), todos enviados para a planilha.');
    await expect(page.locator('#lista-cadastros li').first()).toContainText('Enviado');
    await page.screenshot({ path: `${TELAS}/09-enviado.png` });
    const saude = await (await fetch(`http://127.0.0.1:${PORTA}/saude`)).json();
    expect(saude.cadastros).toBe(1);
    const disco = JSON.parse((await readFile(path.join(estado, 'cadastros.jsonl'), 'utf8')).trim());
    expect(disco).toMatchObject({ numero: 1, nome: 'Ana Souza', celular: '21998765432', email: 'ana@gmail.com', instagram: 'ana.souza', aceite: true });

    recusar = true;
    await page.getByRole('button', { name: 'Sair' }).click();
    await cadastrar(page, { nome: 'Bruno Lima', cel: '21987654321', email: 'bruno@x.com' });
    await page.getByRole('button', { name: 'Concluir' }).click();
    await entrarPromotora(page);
    await expect(page.locator('#barra-resumo')).toContainText('1 cadastro(s) recusado(s) pelo servidor (Celular inválido.)');
    await expect(page.locator('#lista-cadastros li', { hasText: 'Bruno Lima' })).toContainText('Recusado');
  });
});

test('offline: o app abre sem internet e o cadastro sobrevive a recarregar', async ({ page, context }) => {
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  // sem isto o cache HTTP comum do Chrome responde offline e esconde falha do cache do app
  await (await context.newCDPSession(page)).send('Network.clearBrowserCache');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Quero me cadastrar' })).toBeVisible();
  expect(await page.locator('.arte').evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
  await cadastrar(page);
  await expect(page.locator('#pronto-numero')).toHaveText('001');
  await page.reload();
  await entrarPromotora(page);
  await expect(page.locator('#lista-cadastros li', { hasText: 'Ana Souza' })).toBeVisible();
});

test('mesma origem do app do Sport: o service worker daqui não apaga o cache dele', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => (await caches.open('v6')).put('/sport-index.html', new Response('sport')));
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.evaluate(async () => { (await navigator.serviceWorker.ready); });
  const chaves = await page.evaluate(() => caches.keys());
  expect(chaves).toContain('v6');
  expect(chaves.some((k) => k.startsWith('orla-'))).toBe(true);
});

test('cache apagado por fora (o sw do Sport apaga os caches alheios ao se instalar): uma abertura com internet refaz o offline', async ({ page, context }) => {
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.evaluate(async () => Promise.all((await caches.keys()).map((k) => caches.delete(k)))); // o que o activate do Sport faz
  await page.reload(); // abre com internet
  await expect.poll(() => page.evaluate(async () => {
    const c = (await caches.keys()).find((k) => k.startsWith('orla-'));
    return c ? (await (await caches.open(c)).keys()).length : 0;
  })).toBe(13); // todos os arquivos do app de volta
  await (await context.newCDPSession(page)).send('Network.clearBrowserCache');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Quero me cadastrar' })).toBeVisible();
  expect(await page.locator('.arte').evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
});

test('versão nova: com o app aberto o dia todo, ela entra sozinha ao voltar ao início e ao reabrir a tela', async ({ page }) => {
  const site = await servirCopia();
  try {
    // Todo carregamento de página faz o Chrome checar o sw.js ~1,5 s depois (medido em 23/09 no hidratei-evento). O teste
    // espera essa checagem passar antes de publicar: senão é ela que acha a versão nova, e o teste fica verde sem o app pedir nada.
    const esperarChecagemDoNavegador = async () => {
      const antes = site.buscasDoSW();
      await expect.poll(site.buscasDoSW, { timeout: 8000 }).toBeGreaterThan(antes);
    };
    await page.goto(site.url);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.reload(); // como no tablet: o app já abre sob o service worker
    await esperarChecagemDoNavegador();

    await site.publicar('sw.js', /const VERSAO = '[^']+'/, "const VERSAO = 'orla-nova'");
    await site.publicar('index.html', 'Leva menos de um minuto.', 'VERSÃO NOVA');
    await page.getByRole('button', { name: 'Quero me cadastrar' }).click();
    await page.getByRole('button', { name: 'Voltar' }).click(); // desistiu: volta ao início
    await expect(page.locator('#inicio .hero-sub')).toHaveText('VERSÃO NOVA', { timeout: 10_000 });
    await esperarChecagemDoNavegador(); // a troca recarregou a página: de novo, deixa a checagem do navegador passar

    await site.publicar('sw.js', "const VERSAO = 'orla-nova'", "const VERSAO = 'orla-nova-2'");
    await site.publicar('index.html', 'VERSÃO NOVA', 'VERSÃO NOVA 2');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // tablet acordado já na tela inicial
    await expect(page.locator('#inicio .hero-sub')).toHaveText('VERSÃO NOVA 2', { timeout: 10_000 });
  } finally {
    await site.fechar();
  }
});
