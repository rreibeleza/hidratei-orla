// Regras puras do app — sem DOM, sem armazenamento. Testadas em test/logica.test.js.

export const IDADE_MINIMA = 18;

const digitos = (s) => String(s ?? '').replace(/\D/g, '');

export function idade(nascimentoISO, hoje = new Date()) {
  const [a, m, d] = nascimentoISO.split('-').map(Number);
  let anos = hoje.getFullYear() - a;
  const mes = hoje.getMonth() + 1;
  if (mes < m || (mes === m && hoje.getDate() < d)) anos--;
  return anos;
}

export const celularValido = (s) => /^[1-9]{2}9\d{8}$/.test(digitos(s));

export const emailValido = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s ?? '').trim());

// Usuário do Instagram a partir do que a pessoa digitar (@usuario, usuario, link do perfil). '' = não informou; null = inválido.
export function instagram(s) {
  const t = String(s ?? '').trim().toLowerCase()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//, '').replace(/[/?#].*$/, '').replace(/^@/, '');
  if (!t) return '';
  return /^[a-z0-9._]{1,30}$/.test(t) ? t : null;
}

// Mesmos limites no tablet e no servidor: o que o tablet aceita o servidor não pode recusar (ficaria só no tablet).
export const NOME_MAX = 120;
export const EMAIL_MAX = 160;

export function validarCadastro(dados, hoje = new Date()) {
  const erros = {};
  if (dados.nome.trim().split(/\s+/).length < 2) erros.nome = 'Informe nome e sobrenome.';
  else if (dados.nome.trim().length > NOME_MAX) erros.nome = `Nome com até ${NOME_MAX} letras.`;
  if (!celularValido(dados.celular)) erros.celular = 'Celular com DDD, ex.: (21) 99876-5432.';
  if (!emailValido(dados.email) || dados.email.trim().length > EMAIL_MAX) erros.email = 'Informe um e-mail válido.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dados.nascimento)) erros.nascimento = 'Informe a data de nascimento.';
  else if (idade(dados.nascimento, hoje) < IDADE_MINIMA) erros.nascimento = `Cadastro só para maiores de ${IDADE_MINIMA} anos.`;
  if (instagram(dados.instagram) === null) erros.instagram = 'Usuário inválido, ex.: @hidratei.';
  if (!dados.aceite) erros.aceite = 'Marque a autorização para concluir o cadastro.';
  return { ok: Object.keys(erros).length === 0, erros };
}

export function dataBRparaISO(s) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const [, d, mes, a] = m.map(Number);
  const dt = new Date(a, mes - 1, d);
  if (a < 1900 || dt.getFullYear() !== a || dt.getMonth() !== mes - 1 || dt.getDate() !== d) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

const PARTICULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
export const nomeProprio = (nome) => nome.trim().toLowerCase().split(/\s+/)
  .map((p, i) => (i > 0 && PARTICULAS.has(p) ? p : p.replace(/(^|-)(\p{L})/gu, (_, h, l) => h + l.toUpperCase())))
  .join(' ');

export const mascaraCelular = (cel) => cel.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
const dataBR = (iso) => iso.split('-').reverse().join('/');
// Hora de Brasília escrita por extenso: o servidor roda na França, e o tablet pode estar com outro fuso.
const HORA_BR = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const dataHoraBR = (iso) => HORA_BR.format(new Date(iso)).replace(',', '');

// Texto digitado que começa com = + - @ o Excel lê como fórmula: o apóstrofo o deixa como texto.
export const celulaSegura = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v);

// Uma lista só de colunas para o CSV e para a planilha do OneDrive. Celular com máscara (só dígitos, o Excel abre como
// número); Instagram sem @ (célula que começa com @ vira fórmula).
const COLUNAS = [
  ['numero', 'Nº', (p) => p.numero],
  ['nome', 'Nome', (p) => p.nome],
  ['celular', 'Celular', (p) => mascaraCelular(p.celular)],
  ['email', 'E-mail', (p) => p.email],
  ['instagram', 'Instagram', (p) => p.instagram],
  ['nascimento', 'Nascimento', (p) => dataBR(p.nascimento)],
  ['aceita_contato', 'Aceita contato', (p) => (p.aceite ? 'sim' : 'não')],
  ['cadastrado_em', 'Cadastrado em', (p) => dataHoraBR(p.cadastradoEm)],
  ['registro', 'Registro', (p) => p.id],
];
export const CABECALHO_PLANILHA = COLUNAS.map(([, c]) => c);
export const linhaPlanilha = (p) => COLUNAS.map(([, , f]) => celulaSegura(f(p)));

export function paraCSV(cadastros) {
  const cel = (v) => {
    const s = String(celulaSegura(v ?? ''));
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const linhas = [COLUNAS.map(([c]) => c).join(';')];
  for (const p of cadastros) linhas.push(COLUNAS.map(([, , f]) => cel(f(p))).join(';'));
  return '\uFEFF' + linhas.join('\r\n') + '\r\n';
}

// ---------- envio ao servidor ----------
// Cada cadastro fica no tablet até o servidor confirmar. Recusa (400) não se repete: o motivo aparece para a promotora.

export const pendentesEnvio = (lista) => lista.filter((p) => !p.enviado && !p.recusado).sort((a, b) => a.numero - b.numero);

const CAMPOS_ENVIO = ['id', 'numero', 'nome', 'celular', 'email', 'instagram', 'nascimento', 'aceite', 'cadastradoEm'];
export const payloadEnvio = (p) => Object.fromEntries(CAMPOS_ENVIO.map((c) => [c, p[c]]));

export function resultadoEnvio(p, status, corpo) {
  if (status === 200 && corpo?.ok) return { ...p, enviado: true };
  if (status === 400) return { ...p, recusado: corpo?.erro || 'recusado pelo servidor' };
  return null; // sem rede, 429, 5xx: tenta de novo depois
}

// O servidor confere tudo de novo: a URL é pública, e só cadastro bem formado entra na planilha.
export function validarRecebido(c, hoje = new Date()) {
  const nao = (erro) => ({ ok: false, erro });
  if (!c || typeof c !== 'object' || Array.isArray(c)) return nao('Cadastro ausente.');
  if (Object.keys(c).some((k) => !CAMPOS_ENVIO.includes(k))) return nao('Campo desconhecido.');
  for (const k of ['id', 'nome', 'celular', 'email', 'instagram', 'nascimento', 'cadastradoEm']) {
    if (typeof c[k] !== 'string') return nao(`Campo ${k} ausente.`);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(c.id)) return nao('Registro inválido.');
  if (!Number.isInteger(c.numero) || c.numero < 1 || c.numero > 1e6) return nao('Número inválido.');
  // bruto: o tablet manda nome e e-mail já aparados; espaço de enchimento não fura o limite
  if (c.nome.length > NOME_MAX || c.email.length > EMAIL_MAX) return nao('Texto longo demais.');
  if (!/^\d{11}$/.test(c.celular)) return nao('Celular inválido.');
  if (c.instagram !== '' && instagram(c.instagram) !== c.instagram) return nao('Instagram inválido.');
  // só a forma: tablet com relógio errado manda data no futuro ou no passado, e recusar deixaria o cadastro só nele
  if (!/^\d{4}-\d{2}-\d{2}T/.test(c.cadastradoEm) || Number.isNaN(Date.parse(c.cadastradoEm))) return nao('Data do cadastro inválida.');
  const { ok, erros } = validarCadastro({ ...c, aceite: c.aceite === true }, hoje);
  return ok ? { ok: true } : nao(Object.values(erros)[0]);
}
