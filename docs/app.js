import { CONFIG } from './config.js';
import { listar, inserir } from './banco.js';
import { validarCadastro, dataBRparaISO, nomeProprio, instagram, mascaraCelular, paraCSV } from './logica.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const digitos = (s) => String(s ?? '').replace(/\D/g, '');
const normalizar = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const num3 = (n) => String(n).padStart(3, '0');
const el = (tag, classe, texto) => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
};

// ---------- navegação ----------
const INATIVIDADE_MS = { cadastro: 180e3, pronto: 20e3, pin: 60e3 }; // promotora: 15 min
let telaAtual = 'inicio';
let promotoraLogada = false;
let recarregarNoInicio = false;

const aoEntrar = {
  inicio() {
    $('#form-cadastro').reset();
    limparErros();
    buscarVersaoNova();
    if (recarregarNoInicio) location.reload();
  },
  pin() { $('#pin-campo').value = ''; $('#pin-erro').textContent = ''; },
  promotora: renderLista,
};

function ir(tela) {
  if (tela === 'promotora' && !promotoraLogada) tela = 'pin';
  $$('.tela').forEach((t) => t.classList.toggle('ativa', t.id === tela));
  telaAtual = tela;
  window.scrollTo(0, 0);
  aoEntrar[tela]?.();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ir]');
  if (b) ir(b.dataset.ir);
});

// Tablet esquecido no meio de um cadastro volta sozinho ao início (e não expõe os dados de quem saiu).
let ultimoToque = Date.now();
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { ultimoToque = Date.now(); }, true);
setInterval(() => {
  if (telaAtual === 'inicio') return;
  if (Date.now() - ultimoToque > (INATIVIDADE_MS[telaAtual] ?? 900e3)) {
    promotoraLogada = false;
    ir('inicio');
  }
}, 5000);

// ---------- cadastro ----------
const MASCARAS = {
  data: (d) => {
    d = d.slice(0, 8);
    if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
    return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
  },
  celular: (d) => {
    d = d.slice(0, 11);
    if (d.length <= 2) return d ? `(${d}` : '';
    if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  },
};
for (const input of $$('[data-mascara]')) {
  input.addEventListener('input', () => { input.value = MASCARAS[input.dataset.mascara](digitos(input.value)); });
}
for (const input of $$('input')) input.autocomplete = 'off'; // tablet compartilhado: o teclado não sugere o dado de outra pessoa

function limparErros() {
  for (const s of $$('[data-erro]')) { s.textContent = ''; s.closest('.campo').classList.remove('invalido'); }
}
function mostrarErros(erros) {
  limparErros();
  for (const [campo, msg] of Object.entries(erros)) {
    const s = $(`[data-erro="${campo}"]`);
    s.textContent = msg;
    s.closest('.campo').classList.add('invalido');
  }
  const primeiro = Object.keys(erros)[0];
  if (primeiro) $(`#form-cadastro [name="${primeiro}"]`).focus();
}

$('#form-cadastro').addEventListener('submit', async (e) => {
  e.preventDefault();
  const botao = e.submitter ?? $('#form-cadastro button[type=submit]');
  botao.disabled = true; // toque duplo não grava duas vezes
  try {
    const f = new FormData(e.target);
    const dados = {
      nome: nomeProprio(f.get('nome')),
      celular: digitos(f.get('celular')),
      email: f.get('email').trim().toLowerCase(),
      nascimento: dataBRparaISO(f.get('nascimento')) ?? '',
      instagram: f.get('instagram'),
      aceite: f.get('aceite') === 'on',
    };
    const { erros } = validarCadastro(dados);
    const lista = await listar();
    if (!erros.celular) {
      const repetido = lista.find((p) => p.celular === dados.celular);
      if (repetido) erros.celular = `Este celular já foi cadastrado (nº ${num3(repetido.numero)}).`;
    }
    mostrarErros(erros);
    if (Object.keys(erros).length) return;
    const p = {
      id: crypto.randomUUID(),
      numero: lista.reduce((m, x) => Math.max(m, x.numero), 0) + 1,
      ...dados,
      instagram: instagram(dados.instagram),
      cadastradoEm: new Date().toISOString(),
      dispositivo: navigator.userAgent,
    };
    await inserir(p);
    $('#pronto-nome').textContent = p.nome.split(' ')[0];
    $('#pronto-numero').textContent = num3(p.numero);
    ir('pronto');
  } finally {
    botao.disabled = false;
  }
});

// ---------- promotora ----------
$('#form-pin').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('#pin-campo').value !== CONFIG.pinPromotora) {
    $('#pin-erro').textContent = 'PIN incorreto.';
    $('#pin-campo').value = '';
    return;
  }
  promotoraLogada = true;
  ir('promotora');
});
$('#sair-promotora').addEventListener('click', () => { promotoraLogada = false; ir('inicio'); });
$('#busca').addEventListener('input', renderLista);

async function renderLista() {
  const todos = await listar();
  $('#barra-resumo').textContent = `${todos.length} cadastro(s) guardado(s) só neste tablet. Exporte a planilha antes de limpar ou devolver o aparelho.`;
  const busca = normalizar($('#busca').value);
  const buscaNum = digitos(busca);
  const lista = todos
    .filter((p) => !busca || normalizar(p.nome).includes(busca)
      || (buscaNum && (String(p.numero) === buscaNum.replace(/^0+/, '') || (buscaNum.length >= 4 && p.celular.includes(buscaNum)))))
    .sort((a, b) => b.numero - a.numero);
  const ul = $('#lista-cadastros');
  if (!lista.length) {
    ul.replaceChildren(el('li', 'lista-vazia', todos.length ? 'Ninguém encontrado.' : 'Nenhum cadastro ainda.'));
    return;
  }
  ul.replaceChildren(...lista.map((p) => {
    const li = el('li');
    const nome = el('span', 'nome', p.nome);
    nome.append(el('small', null, `${mascaraCelular(p.celular)} · ${p.email}`));
    const hora = new Date(p.cadastradoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    li.append(el('span', 'num', num3(p.numero)), nome, el('span', 'hora', hora));
    return li;
  }));
}

async function entregarArquivo(arquivo) {
  // No tablet, compartilhar (WhatsApp, e-mail, OneDrive) é mais útil que baixar.
  if (navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo], title: arquivo.name }); return; } catch { /* cancelado: cai no download */ }
  }
  const a = el('a');
  a.href = URL.createObjectURL(arquivo);
  a.download = arquivo.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10e3);
}

$('#exportar').addEventListener('click', async () => {
  const lista = (await listar()).sort((a, b) => a.numero - b.numero);
  const carimbo = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  await entregarArquivo(new File([paraCSV(lista)], `hidratei-rio-cadastros-${carimbo}.csv`, { type: 'text/csv' }));
});

// ---------- tablet ----------
navigator.storage?.persist?.(); // pede ao navegador para não apagar os dados sob pressão de espaço

async function manterTelaAcesa() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* sem suporte ou sem gesto: segue */ }
}
addEventListener('pointerdown', manterTelaAcesa, { once: true });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') manterTelaAcesa(); });

// Com o app aberto o dia todo, o navegador só procura versão nova quando a página carrega. Pedir a checagem ao voltar ao
// início e ao reabrir a tela faz a versão publicada chegar sem ninguém fechar o app (sem internet, não faz nada).
function buscarVersaoNova() {
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && telaAtual === 'inicio') buscarVersaoNova(); });

if ('serviceWorker' in navigator) {
  const tinhaVersao = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js');
  // Versão nova entra quando o tablet voltar à tela inicial — nunca no meio de um cadastro.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaVersao) return;
    if (telaAtual === 'inicio') location.reload();
    else recarregarNoInicio = true;
  });
}
