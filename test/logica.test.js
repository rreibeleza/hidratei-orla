import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  idade, celularValido, emailValido, instagram, validarCadastro, dataBRparaISO, nomeProprio, paraCSV,
} from '../docs/logica.js';

const HOJE = new Date(2026, 11, 18); // 18/12/2026
const OK = {
  nome: 'Ana Souza', celular: '31998765432', email: 'ana@gmail.com', nascimento: '1995-03-10',
  instagram: '', aceite: true,
};

test('idade: conta anos completos, sem arredondar o aniversário que ainda não chegou', () => {
  assert.equal(idade('2008-12-18', HOJE), 18); // faz 18 hoje
  assert.equal(idade('2008-12-19', HOJE), 17); // faz 18 amanhã
});

test('celular: exige DDD + 9 dígitos começando com 9', () => {
  assert.equal(celularValido('(21) 99876-5432'), true);
  assert.equal(celularValido('(21) 3876-5432'), false); // fixo
  assert.equal(celularValido('998765432'), false);      // sem DDD
});

test('email: obrigatório e bem formado', () => {
  assert.equal(emailValido('ana@gmail.com'), true);
  assert.equal(emailValido(''), false);
  assert.equal(emailValido('ana@gmail'), false);
});

test('instagram: aceita @, link do perfil e maiúsculas; guarda só o usuário', () => {
  assert.equal(instagram('@Ana.Souza'), 'ana.souza');
  assert.equal(instagram(' https://www.instagram.com/ana_souza/?hl=pt '), 'ana_souza');
  assert.equal(instagram('instagram.com/ana.souza'), 'ana.souza');
  assert.equal(instagram(''), '');
  assert.equal(instagram('ana souza'), null); // espaço não existe em usuário do Instagram
  assert.equal(instagram('a'.repeat(31)), null);
});

test('cadastro: aprova dados completos de maior de idade, com ou sem Instagram', () => {
  assert.deepEqual(validarCadastro(OK, HOJE), { ok: true, erros: {} });
  assert.deepEqual(validarCadastro({ ...OK, instagram: '@ana' }, HOJE), { ok: true, erros: {} });
});

test('cadastro: aponta cada campo inválido, inclusive o aceite', () => {
  const r = validarCadastro({ nome: 'Ana', celular: '', email: '', nascimento: '', instagram: 'a b', aceite: false }, HOJE);
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.erros).sort(), ['aceite', 'celular', 'email', 'instagram', 'nascimento', 'nome']);
});

test('cadastro: barra menor de 18', () => {
  const r = validarCadastro({ ...OK, nascimento: '2008-12-19' }, HOJE);
  assert.match(r.erros.nascimento, /18 anos/);
});

test('data BR: DD/MM/AAAA vira AAAA-MM-DD e data inexistente vira null', () => {
  assert.equal(dataBRparaISO('10/03/1995'), '1995-03-10');
  assert.equal(dataBRparaISO('31/02/1990'), null);
  assert.equal(dataBRparaISO('10/03/95'), null);
});

test('nome próprio: capitaliza e mantém as partículas em minúsculas', () => {
  assert.equal(nomeProprio('  ANA MARIA   DE SOUZA '), 'Ana Maria de Souza');
});

const REG = {
  id: 'x', numero: 7, nome: 'Ana Souza', celular: '21998765432', email: 'ana@gmail.com', instagram: 'ana.souza',
  nascimento: '1995-03-10', aceite: true, cadastradoEm: '2026-12-18T17:05:00.000Z',
};

test('csv: BOM, separador ;, celular com máscara e datas no formato do Brasil', () => {
  const csv = paraCSV([REG]);
  assert.ok(csv.startsWith('\uFEFF'));
  const [cab, linha] = csv.slice(1).trim().split('\r\n');
  assert.equal(cab, 'numero;nome;celular;email;instagram;nascimento;aceita_contato;cadastrado_em;registro');
  assert.equal(linha, '7;Ana Souza;(21) 99876-5432;ana@gmail.com;ana.souza;10/03/1995;sim;18/12/2026 14:05;x');
});

test('csv: aspas escapadas e célula que começa com = + - @ não vira fórmula no Excel', () => {
  const csv = paraCSV([{ ...REG, nome: 'Ana "Rio"; Souza', email: '=1+1@x.com' }]);
  assert.ok(csv.includes(';"Ana ""Rio""; Souza";'));
  assert.ok(csv.includes(";'=1+1@x.com;"));
});

// ---------- envio ao servidor ----------
import { pendentesEnvio, payloadEnvio, resultadoEnvio, validarRecebido, CABECALHO_PLANILHA, linhaPlanilha } from '../docs/logica.js';

const UUID = '3f1c2a9e-8b7d-4c6e-9a1b-2c3d4e5f6a7b';
const REC = { ...REG, id: UUID, cadastradoEm: '2026-12-18T17:05:00.000Z', dispositivo: 'Mozilla/5.0' };

test('fila: pendentes são os não enviados e não recusados, em ordem de número', () => {
  const lista = [{ ...REC, numero: 3 }, { ...REC, numero: 1, enviado: true }, { ...REC, numero: 2 }, { ...REC, numero: 4, recusado: 'x' }];
  assert.deepEqual(pendentesEnvio(lista).map((p) => p.numero), [2, 3]);
});

test('fila: o payload leva só os campos do cadastro, sem o aparelho', () => {
  assert.deepEqual(Object.keys(payloadEnvio(REC)).sort(),
    ['aceite', 'cadastradoEm', 'celular', 'email', 'id', 'instagram', 'nascimento', 'nome', 'numero']);
});

test('fila: 200 ok marca enviado; 400 marca recusado com o motivo; rede ou 5xx/429 deixa para tentar de novo', () => {
  assert.equal(resultadoEnvio(REC, 200, { ok: true }).enviado, true);
  assert.equal(resultadoEnvio(REC, 200, { ok: true, duplicado: true }).enviado, true);
  assert.equal(resultadoEnvio(REC, 400, { ok: false, erro: 'Celular inválido.' }).recusado, 'Celular inválido.');
  assert.equal(resultadoEnvio(REC, 503, {}), null);
  assert.equal(resultadoEnvio(REC, 429, {}), null);
  assert.equal(resultadoEnvio(REC, 0, null), null);
});

test('servidor: aceita o payload do tablet', () => {
  assert.deepEqual(validarRecebido(payloadEnvio(REC), HOJE), { ok: true });
});

test('servidor: recusa forma errada, campo inválido e texto gigante', () => {
  const base = payloadEnvio(REC);
  assert.equal(validarRecebido(null, HOJE).ok, false);
  assert.equal(validarRecebido({ ...base, id: 'abc' }, HOJE).ok, false);
  assert.equal(validarRecebido({ ...base, numero: 0 }, HOJE).ok, false);
  assert.equal(validarRecebido({ ...base, aceite: false }, HOJE).ok, false);
  assert.equal(validarRecebido({ ...base, celular: '123' }, HOJE).ok, false);
  assert.equal(validarRecebido({ ...base, instagram: '@Ana' }, HOJE).ok, false); // o tablet manda normalizado
  assert.equal(validarRecebido({ ...base, cadastradoEm: 'ontem' }, HOJE).ok, false);
  assert.equal(validarRecebido({ ...base, nome: 'Ana ' + 'a'.repeat(200) }, HOJE).ok, false);
  assert.match(validarRecebido({ ...base, celular: '123' }, HOJE).erro, /Celular/);
});

test('planilha: cabeçalho e linha na mesma ordem, hora de Brasília, texto que vira fórmula neutralizado', () => {
  assert.deepEqual(CABECALHO_PLANILHA, ['Nº', 'Nome', 'Celular', 'E-mail', 'Instagram', 'Nascimento', 'Aceita contato', 'Cadastrado em', 'Registro']);
  assert.deepEqual(linhaPlanilha(REC), [7, 'Ana Souza', '(21) 99876-5432', 'ana@gmail.com', 'ana.souza', '10/03/1995', 'sim', '18/12/2026 14:05', UUID]);
  assert.equal(linhaPlanilha({ ...REC, email: '=1+1@x.com' })[3], "'=1+1@x.com");
});

test('tablet e servidor com os mesmos limites: o que o tablet aceita, o servidor aceita', () => {
  const longo = 'Ana ' + 'a'.repeat(117); // 121 caracteres
  assert.equal(validarCadastro({ ...REG, nome: longo }, HOJE).ok, false);
  assert.equal(validarCadastro({ ...REG, email: 'a'.repeat(155) + '@x.com' }, HOJE).ok, false);
  for (const d of [{ nome: 'Ana ' + 'a'.repeat(116) }, { email: 'a'.repeat(154) + '@x.com' }, { instagram: 'a'.repeat(30) }]) {
    const p = { ...REC, ...d };
    assert.equal(validarCadastro(p, HOJE).ok, true, JSON.stringify(d));
    assert.deepEqual(validarRecebido(payloadEnvio(p), HOJE), { ok: true }, JSON.stringify(d));
  }
});

test('servidor aceita tablet com relógio errado (data do cadastro no futuro ou no passado)', () => {
  assert.deepEqual(validarRecebido({ ...payloadEnvio(REC), cadastradoEm: '2031-01-01T10:00:00.000Z' }, HOJE), { ok: true });
  assert.deepEqual(validarRecebido({ ...payloadEnvio(REC), cadastradoEm: '2000-01-01T10:00:00.000Z' }, HOJE), { ok: true });
});

test('servidor mede o texto bruto: espaço de enchimento não fura o limite (o tablet manda já aparado)', () => {
  assert.equal(validarRecebido({ ...payloadEnvio(REC), nome: 'Ana Souza' + ' '.repeat(200) }, HOJE).ok, false);
  assert.equal(validarRecebido({ ...payloadEnvio(REC), email: 'ana@gmail.com' + ' '.repeat(200) }, HOJE).ok, false);
});
