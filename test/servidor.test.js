// O servidor de verdade (processo filho) contra um Graph de mentira neste processo. O dublê não prova o contrato da
// Microsoft: isso fica para o teste no ar, contra a planilha real.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { linhaPlanilha, CABECALHO_PLANILHA } from '../docs/logica.js';

// ---------- Graph de mentira ----------
const g = { grade: [], falhar: 0, leituraVelha: false, velha: null, refreshEsperado: 'semente', tokens: 0, recusasToken: 0 };
function zerarGraph() {
  Object.assign(g, { grade: [CABECALHO_PLANILHA], falhar: 0, leituraVelha: false, velha: null, refreshEsperado: 'semente', tokens: 0, recusasToken: 0 });
}
const fake = http.createServer(async (req, res) => {
  const corpo = await new Promise((ok) => { let s = ''; req.on('data', (b) => { s += b; }); req.on('end', () => ok(s)); });
  const json = (st, o) => { res.writeHead(st, { 'content-type': 'application/json', 'request-id': 'rid-1' }); res.end(JSON.stringify(o)); };
  if (req.url.endsWith('/oauth2/v2.0/token')) {
    const p = new URLSearchParams(corpo);
    if (p.get('refresh_token') !== g.refreshEsperado) { g.recusasToken++; return json(400, { error: 'invalid_grant' }); }
    g.tokens++;
    g.refreshEsperado = `girado-${g.tokens}`;
    return json(200, { access_token: 'at', refresh_token: g.refreshEsperado, expires_in: 3600 });
  }
  if (req.headers.authorization !== 'Bearer at') return json(401, { error: { code: 'InvalidAuthenticationToken' } });
  if (g.falhar > 0) { g.falhar--; return json(503, { error: { code: 'serviceNotAvailable' } }); }
  if (req.method === 'GET' && req.url.includes('/usedRange(valuesOnly=true)')) {
    const grade = g.leituraVelha && g.velha ? g.velha : g.grade;
    return json(200, { address: `Cadastros!A1:I${grade.length}`, values: grade });
  }
  const m = /range\(address='A(\d+):I(\d+)'\)/.exec(decodeURIComponent(req.url));
  if (req.method === 'PATCH' && m) {
    g.velha = g.grade.map((l) => [...l]);
    const { values } = JSON.parse(corpo);
    values.forEach((l, i) => { g.grade[Number(m[1]) - 1 + i] = l; });
    return json(200, {});
  }
  json(404, { error: { code: 'itemNotFound' } });
});

// ---------- servidor de verdade ----------
let estado;
let filho;
let porta = 0;
const PORTA_SERVIDOR = 3950 + Math.floor(Math.random() * 40);
const URL_ = () => `http://127.0.0.1:${PORTA_SERVIDOR}`;
async function subir() {
  filho = spawn(process.execPath, ['servidor/servidor.mjs'], {
    env: {
      ...process.env, PORTA: String(PORTA_SERVIDOR), ESTADO: estado, ORIGENS: 'https://rreibeleza.github.io',
      GRAPH_URL: `http://127.0.0.1:${porta}/v1.0`, LOGIN_URL: `http://127.0.0.1:${porta}`, MS_TENANT_ID: 't', MS_CLIENT_ID: 'c',
      MS_REFRESH_TOKEN: 'semente', EXCEL_ID: 'X1', REPESCAGEM_MS: '300', ALERTA_MS: '600',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  filho.stderr.on('data', () => {});
  await new Promise((ok, erro) => { filho.stdout.once('data', ok); filho.once('exit', (c) => erro(new Error(`servidor saiu: ${c}`))); });
}
async function descer() {
  if (!filho || filho.exitCode !== null) return;
  const saiu = new Promise((ok) => filho.once('exit', ok));
  filho.kill();
  await saiu;
}

before(async () => { await new Promise((ok) => fake.listen(0, '127.0.0.1', ok)); porta = fake.address().port; });
after(async () => { await descer(); fake.close(); });
beforeEach(async () => {
  await descer();
  if (estado) await rm(estado, { recursive: true, force: true });
  estado = await mkdtemp(path.join(tmpdir(), 'cadastro-'));
  zerarGraph();
  await subir();
});

let n = 0;
const novo = (extra = {}) => {
  n++;
  return {
    id: `3f1c2a9e-8b7d-4c6e-9a1b-${String(n).padStart(12, '0')}`, numero: n, nome: 'Ana Souza', celular: `2199876${String(n).padStart(4, '0')}`,
    email: 'ana@gmail.com', instagram: 'ana.souza', nascimento: '1995-03-10', aceite: true, cadastradoEm: new Date().toISOString(), ...extra,
  };
};
const enviar = (c, cab = {}) => fetch(`${URL_()}/cadastro`, {
  method: 'POST', headers: { 'content-type': 'text/plain', origin: 'https://rreibeleza.github.io', ...cab }, body: typeof c === 'string' ? c : JSON.stringify(c),
}).then(async (r) => ({ status: r.status, corpo: await r.json().catch(() => null), cors: r.headers.get('access-control-allow-origin') }));
const saude = () => fetch(`${URL_()}/saude`).then((r) => r.json());
const ate = async (cond, ms = 4000) => {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (await cond()) return; await new Promise((ok) => setTimeout(ok, 50)); }
  throw new Error('condição não chegou a tempo');
};
const ids = () => g.grade.slice(1).map((l) => l[8]);

test('cadastro válido: 200, grava no disco e vira linha na planilha logo abaixo do cabeçalho', async () => {
  const c = novo();
  const r = await enviar(c);
  assert.deepEqual([r.status, r.corpo, r.cors], [200, { ok: true }, 'https://rreibeleza.github.io']);
  await ate(() => g.grade.length === 2);
  assert.deepEqual(g.grade[1], linhaPlanilha(c));
  const disco = (await readFile(path.join(estado, 'cadastros.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(disco.length, 1);
  assert.equal(disco[0].id, c.id);
  assert.equal((await saude()).faltamNaPlanilha, 0);
});

test('reenvio do mesmo cadastro: confirmado ao tablet, sem linha nova', async () => {
  const c = novo();
  await enviar(c);
  await ate(() => g.grade.length === 2);
  assert.deepEqual((await enviar(c)).corpo, { ok: true, ja: true });
  await new Promise((ok) => setTimeout(ok, 400));
  assert.deepEqual(ids(), [c.id]);
});

test('celular repetido vindo de outro registro entra também: ninguém consegue barrar o cadastro verdadeiro', async () => {
  const falso = novo({ nome: 'Cadastro Falso' });
  await enviar(falso);
  const real = novo({ celular: falso.celular });
  assert.deepEqual((await enviar(real)).corpo, { ok: true });
  await ate(() => g.grade.length === 3);
  assert.deepEqual(ids(), [falso.id, real.id]);
});

test('inválido, JSON quebrado, corpo grande e origem de fora: recusados e nada gravado', async () => {
  const r = await enviar(novo({ celular: '123' }));
  assert.equal(r.status, 400);
  assert.match(r.corpo.erro, /Celular/);
  assert.equal((await enviar('{quebrado')).status, 400);
  assert.equal((await enviar(JSON.stringify({ ...novo(), nome: 'x'.repeat(9000) }))).status, 413);
  assert.equal((await enviar(novo(), { origin: 'https://outro.site' })).status, 403);
  assert.equal((await saude()).cadastros, 0);
});

test('CORS: o preflight do site responde 204 com a origem; de outra origem, 403', async () => {
  const pre = (origin) => fetch(`${URL_()}/cadastro`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST' } });
  const ok = await pre('https://rreibeleza.github.io');
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://rreibeleza.github.io');
  assert.equal((await pre('https://outro.site')).status, 403);
});

test('Graph fora do ar: o tablet recebe 200 (está no disco) e a linha entra quando o Graph volta, uma vez só', async () => {
  g.falhar = 3;
  const c = novo();
  assert.equal((await enviar(c)).status, 200);
  await ate(async () => (await saude()).ultimoErroPlanilha.includes('HTTP 503'));
  assert.equal((await saude()).faltamNaPlanilha, 1);
  await ate(() => g.grade.length === 2); // a repescagem completa sozinha
  await new Promise((ok) => setTimeout(ok, 700));
  assert.deepEqual(ids(), [c.id]);
  assert.equal((await saude()).ultimoErroPlanilha, '');
});

test('leitura atrasada do Graph: a escrita seguinte não cai por cima da anterior', async () => {
  const a = novo();
  await enviar(a);
  await ate(() => g.grade.length === 2);
  g.leituraVelha = true; // o usedRange passa a devolver a planilha de antes da última escrita
  const b = novo();
  await enviar(b);
  await ate(() => g.grade.length === 3);
  assert.deepEqual(ids(), [a.id, b.id]);
});

test('reinício: linha que chegou à planilha sem confirmação não duplica, e o token girado sobrevive', async () => {
  const c = novo();
  await enviar(c);
  await ate(() => g.grade.length === 2);
  await descer();
  await writeFile(path.join(estado, 'na-planilha.jsonl'), ''); // caiu entre escrever e confirmar
  const recusasAntes = g.recusasToken;
  await subir();
  await ate(async () => (await saude()).faltamNaPlanilha === 0);
  assert.deepEqual(ids(), [c.id]);
  assert.equal(g.recusasToken, recusasAntes); // usou o refresh girado (ms.json), não a semente já gasta
});

test('reinício e leitura atrasada do Graph: a escrita nova não cai por cima da linha já confirmada', async () => {
  const a = novo();
  await enviar(a);
  await ate(() => g.grade.length === 2);
  await descer();
  await subir();
  g.leituraVelha = true; // o usedRange devolve a planilha de antes da escrita do A
  const b = novo();
  await enviar(b);
  await ate(() => g.grade.length === 3);
  assert.deepEqual(ids(), [a.id, b.id]);
});

test('linha cortada no disco (queda no meio da gravação): o servidor sobe, avisa e não perde o resto', async () => {
  const a = novo();
  await enviar(a);
  await ate(() => g.grade.length === 2);
  await descer();
  const arq = path.join(estado, 'cadastros.jsonl');
  await writeFile(arq, (await readFile(arq, 'utf8')) + '{"id":"3f1c');
  await subir();
  assert.equal((await saude()).cadastros, 1);
  const b = novo();
  assert.equal((await enviar(b)).status, 200);
  await descer();
  await subir(); // o B não pode ter grudado na linha cortada
  assert.equal((await saude()).cadastros, 2);
});

test('saúde pública não expõe o id da planilha no erro', async () => {
  g.falhar = 1;
  await enviar(novo());
  await ate(async () => (await saude()).ultimoErroPlanilha.includes('HTTP 503'));
  assert.doesNotMatch((await saude()).ultimoErroPlanilha, /X1/);
});

test('reinício com linha escrita mas não confirmada e leitura atrasada: nem perde a confirmada nem duplica', async () => {
  const a = novo();
  await enviar(a);
  await ate(() => g.grade.length === 2);
  await descer();
  const b = novo(); // b chegou à planilha (linha 3), mas o servidor caiu antes de confirmar
  await writeFile(path.join(estado, 'cadastros.jsonl'), (await readFile(path.join(estado, 'cadastros.jsonl'), 'utf8')) + JSON.stringify({ ...b, recebidoEm: b.cadastradoEm }) + '\n');
  g.velha = g.grade.map((l) => [...l]).slice(0, 1); // a leitura atrasada só vê o cabeçalho
  g.grade.push(linhaPlanilha(b));
  g.leituraVelha = true;
  await subir();
  await ate(async () => (await saude()).faltamNaPlanilha === 0);
  assert.deepEqual(ids(), [a.id, b.id]);
});

test('saúde fica 503 quando um cadastro espera a planilha além do limite, e volta a 200 quando ela se completa', async () => {
  const status = () => fetch(`${URL_()}/saude`).then((r) => r.status);
  g.falhar = 1e6;
  await enviar(novo());
  assert.equal(await status(), 200); // falha recente não é alarme
  await ate(async () => (await status()) === 503);
  g.falhar = 0;
  await ate(async () => (await status()) === 200);
});

test('muitas marcas no disco (spam de dias): o servidor sobe e parte da maior linha', async () => {
  await descer();
  const linhas = Array.from({ length: 150000 }, (_, i) => JSON.stringify({ id: `m${i}`, linha: i + 2 })).join('\n') + '\n';
  await writeFile(path.join(estado, 'na-planilha.jsonl'), linhas);
  await subir();
  const c = novo();
  await enviar(c);
  await ate(() => g.grade.length >= 150002);
  assert.equal(g.grade[150001][8], c.id); // linha 150002 = depois da maior marca (150001)
});
