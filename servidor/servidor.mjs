// Recebe os cadastros do tablet (POST /cadastro), guarda cada um em disco e acrescenta a linha na planilha do OneDrive
// pelo Microsoft Graph. Node sem dependências. O disco é a fonte da verdade: a planilha pode ficar para trás (Graph fora
// do ar, token vencido) e é completada sozinha, sem duplicar, quando voltar.
//
// Ambiente: PORTA, ESTADO (pasta gravável; no systemd, $STATE_DIRECTORY), ORIGENS (vírgula), MS_CLIENT_ID, MS_TENANT_ID,
// MS_REFRESH_TOKEN (semente: depois o token girado mora em ESTADO/ms.json), EXCEL_ID, EXCEL_ABA. Para teste: GRAPH_URL,
// LOGIN_URL. Nenhum token é impresso.
import http from 'node:http';
import { readFileSync, existsSync, openSync, writeSync, fsyncSync, closeSync, writeFileSync, renameSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { validarRecebido, linhaPlanilha } from '../docs/logica.js';

const env = process.env;
const PORTA = Number(env.PORTA || 3050);
const ESTADO = env.ESTADO || env.STATE_DIRECTORY;
const ORIGENS = (env.ORIGENS || 'https://rreibeleza.github.io').split(',').map((s) => s.trim());
const GRAPH = env.GRAPH_URL || 'https://graph.microsoft.com/v1.0';
const LOGIN = env.LOGIN_URL || 'https://login.microsoftonline.com';
const ABA = env.EXCEL_ABA || 'Cadastros';
const ALERTA_MS = Number(env.ALERTA_MS || 5 * 60e3);
if (!ESTADO) throw new Error('falta ESTADO (pasta gravável)');

const ARQ_CADASTROS = path.join(ESTADO, 'cadastros.jsonl');
const ARQ_PLANILHA = path.join(ESTADO, 'na-planilha.jsonl');
const ARQ_TOKEN = path.join(ESTADO, 'ms.json');

// ---------- disco ----------
// Linha cortada (queda no meio da gravação) é pulada com aviso, e o arquivo ganha a quebra de linha que faltou: sem ela, a
// próxima gravação grudaria na linha cortada e se perderia junto.
function lerJsonl(arq) {
  if (!existsSync(arq)) return [];
  const texto = readFileSync(arq, 'utf8');
  if (texto && !texto.endsWith('\n')) appendFileSync(arq, '\n');
  const linhas = [];
  for (const l of texto.split('\n').filter(Boolean)) {
    try { linhas.push(JSON.parse(l)); } catch { console.error(`${path.basename(arq)}: linha ilegível pulada (${l.length} bytes)`); }
  }
  return linhas;
}
function acrescentar(arq, obj) {
  const b = Buffer.from(JSON.stringify(obj) + '\n');
  const fd = openSync(arq, 'a', 0o600);
  try {
    if (writeSync(fd, b) !== b.length) throw new Error('gravação curta (disco cheio?)');
    fsyncSync(fd);
  } finally { closeSync(fd); }
}

const cadastros = new Map(lerJsonl(ARQ_CADASTROS).map((c) => [c.id, c]));
const marcas = lerJsonl(ARQ_PLANILHA);
const naPlanilha = new Set(marcas.map((x) => x.id));

// ---------- planilha (Graph) ----------
let token = null;
let tokenVence = 0;
let ultimoErroPlanilha = '';
let ultimaEscrita = null;

async function pedirToken() {
  if (token && Date.now() < tokenVence) return token;
  const salvo = existsSync(ARQ_TOKEN) ? JSON.parse(readFileSync(ARQ_TOKEN, 'utf8')).refresh : null;
  const refresh = salvo || env.MS_REFRESH_TOKEN;
  if (!refresh) throw new Error('sem refresh token da Microsoft');
  const r = await fetch(`${LOGIN}/${env.MS_TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: env.MS_CLIENT_ID, refresh_token: refresh, scope: 'Files.ReadWrite offline_access' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error(`login da Microsoft recusado: HTTP ${r.status} ${j.error || ''}`);
  if (j.refresh_token && j.refresh_token !== refresh) {
    // o refresh token gira a cada uso: grava o novo antes de seguir (troca atômica), senão o próximo reinício fica sem login
    writeFileSync(`${ARQ_TOKEN}.tmp`, JSON.stringify({ refresh: j.refresh_token }), { mode: 0o600 });
    renameSync(`${ARQ_TOKEN}.tmp`, ARQ_TOKEN);
  }
  token = j.access_token;
  tokenVence = Date.now() + (Number(j.expires_in) || 3600) * 1000 - 300e3;
  return token;
}

async function graph(metodo, caminho, corpo) {
  const r = await fetch(GRAPH + caminho, {
    method: metodo,
    headers: { authorization: `Bearer ${await pedirToken()}`, 'content-type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401) token = null;
    throw new Error(`Graph ${metodo} ${caminho.split('?')[0].replace(env.EXCEL_ID, '<planilha>')}: HTTP ${r.status} ${j.error?.code || ''} (request-id ${r.headers.get('request-id') || '?'})`);
  }
  return j;
}

const pasta = () => `/me/drive/items/${env.EXCEL_ID}/workbook/worksheets/${encodeURIComponent(ABA)}`;

// Acrescenta na planilha o que está no disco e ainda não foi confirmado. Antes de escrever, lê a coluna Registro: uma
// escrita que chegou à planilha mas caiu antes da confirmação (queda, reinício) não vira linha duplicada.
let sincronizando = false;
let deNovo = false;
// Próxima linha livre segundo as escritas já confirmadas (em disco, sobrevive a reinício): o Graph pode devolver o
// usedRange de antes da última escrita, e confiar nele faria a escrita seguinte cair por cima das linhas recém-gravadas.
let proxima = marcas.reduce((m, x) => Math.max(m, (x.linha ?? 0) + 1), 0); // reduce: espalhar 100 mil+ itens estoura a pilha
async function sincronizar() {
  if (sincronizando) { deNovo = true; return; }
  sincronizando = true;
  try {
    do {
      deNovo = false;
      const faltam = [...cadastros.values()].filter((c) => !naPlanilha.has(c.id)).sort((a, b) => a.numero - b.numero || a.cadastradoEm.localeCompare(b.cadastradoEm));
      if (!faltam.length) break;
      const usado = await graph('GET', `${pasta()}/usedRange(valuesOnly=true)?$select=address,values`);
      const linhas = usado.values ?? [];
      const presentes = new Map(linhas.map((l, i) => [l[8], i + 1]).filter(([id]) => id));
      for (const c of faltam.filter((x) => presentes.has(x.id))) {
        const linha = presentes.get(c.id);
        acrescentar(ARQ_PLANILHA, { id: c.id, linha });
        naPlanilha.add(c.id);
        proxima = Math.max(proxima, linha + 1);
      }
      const novos = faltam.filter((c) => !presentes.has(c.id));
      if (novos.length) {
        // usedRange começa em A1 (cabeçalho). Próxima linha = depois da última usada.
        const ultima = Number(/(\d+)$/.exec(usado.address)?.[1] ?? 1);
        const de = Math.max(ultima + 1, proxima);
        const ate = de + novos.length - 1;
        await graph('PATCH', `${pasta()}/range(address='A${de}:I${ate}')`, { values: novos.map(linhaPlanilha) });
        proxima = ate + 1;
        novos.forEach((c, i) => { acrescentar(ARQ_PLANILHA, { id: c.id, linha: de + i }); naPlanilha.add(c.id); });
      }
      ultimoErroPlanilha = '';
      ultimaEscrita = new Date().toISOString();
    } while (deNovo);
  } catch (e) {
    ultimoErroPlanilha = e.message;
    console.error(`planilha: ${e.message}`);
  } finally {
    sincronizando = false;
  }
}
// Repescagem: com Graph fora do ar ou token recusado, tenta de novo a cada minuto.
setInterval(() => { if (cadastros.size > naPlanilha.size) sincronizar(); }, Number(env.REPESCAGEM_MS || 60e3)).unref();

// ---------- HTTP ----------
const LIMITE_POR_MINUTO = 120;
const tentativas = new Map(); // ip -> { minuto, n }
function excedeu(ip) {
  const minuto = Math.floor(Date.now() / 60e3);
  const t = tentativas.get(ip);
  if (!t || t.minuto !== minuto) { tentativas.set(ip, { minuto, n: 1 }); return false; }
  return ++t.n > LIMITE_POR_MINUTO;
}
setInterval(() => tentativas.clear(), 10 * 60e3).unref();

function responder(res, status, corpo, origem) {
  const cab = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  if (origem) Object.assign(cab, { 'access-control-allow-origin': origem, vary: 'Origin' });
  res.writeHead(status, cab);
  res.end(JSON.stringify(corpo));
}

function lerCorpo(req, max) {
  return new Promise((ok, erro) => {
    let tamanho = 0;
    const partes = [];
    req.on('data', (b) => {
      tamanho += b.length;
      // responde 413 e deixa o resto escoar (cortar a conexão antes perde a resposta); o Caddy já barra corpo acima de 16 KB
      if (tamanho > max) { partes.length = 0; erro(Object.assign(new Error('grande'), { status: 413 })); return; }
      partes.push(b);
    });
    req.on('end', () => ok(Buffer.concat(partes).toString('utf8')));
    req.on('error', erro);
  });
}

export const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const origem = ORIGENS.includes(req.headers.origin) ? req.headers.origin : null;

  if (url.pathname === '/saude' && req.method === 'GET') {
    // sem dado pessoal: só contagens e o último erro da planilha. 503 = cadastro esperando a planilha além do limite (o
    // painel do RR OS olha só o código HTTP); falha passageira do Graph, que a repescagem resolve, não vira alarme.
    const atrasado = [...cadastros.values()].some((c) => !naPlanilha.has(c.id) && Date.now() - Date.parse(c.recebidoEm) > ALERTA_MS);
    return responder(res, atrasado ? 503 : 200, { ok: !atrasado, cadastros: cadastros.size, faltamNaPlanilha: cadastros.size - naPlanilha.size, ultimaEscrita, ultimoErroPlanilha });
  }
  if (url.pathname !== '/cadastro') return responder(res, 404, { ok: false, erro: 'não encontrado' });
  if (req.method === 'OPTIONS') {
    if (!origem) return responder(res, 403, { ok: false });
    res.writeHead(204, { 'access-control-allow-origin': origem, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'Origin' });
    return res.end();
  }
  if (req.method !== 'POST') return responder(res, 405, { ok: false, erro: 'só POST' });
  // navegador de outro site manda o Origin dele; sem Origin (curl) passa, e a validação abaixo é a mesma
  if (req.headers.origin && !origem) return responder(res, 403, { ok: false, erro: 'origem não permitida' });
  if (excedeu(req.headers['x-real-ip'] || req.socket.remoteAddress)) return responder(res, 429, { ok: false, erro: 'muitas tentativas' }, origem);

  let c;
  try {
    c = JSON.parse(await lerCorpo(req, 8192));
  } catch (e) {
    return responder(res, e.status || 400, { ok: false, erro: e.status ? 'corpo grande demais' : 'JSON inválido' }, origem);
  }
  const v = validarRecebido(c);
  if (!v.ok) return responder(res, 400, v, origem);
  if (cadastros.has(c.id)) return responder(res, 200, { ok: true, ja: true }, origem); // reenvio do tablet
  // Celular repetido é barrado no tablet, na hora. Aqui entra: descartar deixaria um estranho barrar o cadastro verdadeiro
  // mandando antes o celular dele (a URL é pública), e diria a quem pergunta quais celulares participaram.

  const registro = { ...c, recebidoEm: new Date().toISOString() };
  try {
    acrescentar(ARQ_CADASTROS, registro); // só confirma ao tablet depois de gravado no disco
  } catch (e) {
    console.error(`disco: ${e.message}`);
    return responder(res, 503, { ok: false, erro: 'falha ao gravar' }, origem);
  }
  cadastros.set(c.id, registro);
  responder(res, 200, { ok: true }, origem);
  sincronizar();
});

servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`hidratei-cadastro na ${PORTA}: ${cadastros.size} cadastro(s), ${cadastros.size - naPlanilha.size} faltando na planilha`);
  if (cadastros.size > naPlanilha.size) sincronizar();
});
