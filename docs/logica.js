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

export function validarCadastro(dados, hoje = new Date()) {
  const erros = {};
  if (dados.nome.trim().split(/\s+/).length < 2) erros.nome = 'Informe nome e sobrenome.';
  if (!celularValido(dados.celular)) erros.celular = 'Celular com DDD, ex.: (21) 99876-5432.';
  if (!emailValido(dados.email)) erros.email = 'Informe um e-mail válido.';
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
const doisDig = (n) => String(n).padStart(2, '0');
const dataHoraBR = (iso) => {
  const d = new Date(iso);
  return `${doisDig(d.getDate())}/${doisDig(d.getMonth() + 1)}/${d.getFullYear()} ${doisDig(d.getHours())}:${doisDig(d.getMinutes())}`;
};

// Celular com máscara: só dígitos, o Excel abre como número. Instagram sem @: célula que começa com @ o Excel lê como fórmula.
const COLUNAS_CSV = [
  ['numero', (p) => p.numero],
  ['nome', (p) => p.nome],
  ['celular', (p) => mascaraCelular(p.celular)],
  ['email', (p) => p.email],
  ['instagram', (p) => p.instagram],
  ['nascimento', (p) => dataBR(p.nascimento)],
  ['aceita_contato', (p) => (p.aceite ? 'sim' : 'não')],
  ['cadastrado_em', (p) => dataHoraBR(p.cadastradoEm)],
];

export function paraCSV(cadastros) {
  const cel = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // texto digitado não vira fórmula ao abrir no Excel
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const linhas = [COLUNAS_CSV.map(([c]) => c).join(';')];
  for (const p of cadastros) linhas.push(COLUNAS_CSV.map(([, f]) => cel(f(p))).join(';'));
  return '\uFEFF' + linhas.join('\r\n') + '\r\n';
}
