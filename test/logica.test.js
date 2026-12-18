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
  nascimento: '1995-03-10', aceite: true, cadastradoEm: new Date(2026, 11, 18, 14, 5).toISOString(),
};

test('csv: BOM, separador ;, celular com máscara e datas no formato do Brasil', () => {
  const csv = paraCSV([REG]);
  assert.ok(csv.startsWith('\uFEFF'));
  const [cab, linha] = csv.slice(1).trim().split('\r\n');
  assert.equal(cab, 'numero;nome;celular;email;instagram;nascimento;aceita_contato;cadastrado_em');
  assert.equal(linha, '7;Ana Souza;(21) 99876-5432;ana@gmail.com;ana.souza;10/03/1995;sim;18/12/2026 14:05');
});

test('csv: aspas escapadas e célula que começa com = + - @ não vira fórmula no Excel', () => {
  const csv = paraCSV([{ ...REG, nome: 'Ana "Rio"; Souza', email: '=1+1@x.com' }]);
  assert.ok(csv.includes(';"Ana ""Rio""; Souza";'));
  assert.ok(csv.includes(";'=1+1@x.com;"));
});
