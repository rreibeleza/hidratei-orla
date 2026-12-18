# hidratei-orla

App de tablet, offline, para receber cadastros na ação da Hidratei na Orla Rio. Derivado do `hidratei-evento`
(o do Sport), sem termo, foto, tempo nem ranking: só cadastro, a lista da promotora e a planilha.

- **No tablet:** abrir o link com internet → menu do navegador → "Adicionar à tela inicial". Depois funciona sem internet.
- **Cadastro:** nome, celular (WhatsApp, um cadastro por celular), e-mail, nascimento (só maiores de 18), Instagram
  (opcional) e a autorização de contato (obrigatória).
- **Promotora:** "Promotora" no rodapé, PIN em `docs/config.js`. Lista com busca por nome, número ou celular, e
  **Exportar planilha** (CSV com `;` que o Excel abre direto; no tablet abre o compartilhar).
- **Os cadastros só existem no tablet** (IndexedDB). Exporte a planilha antes de limpar ou devolver o aparelho.
- **Mudou qualquer arquivo?** Suba `VERSAO` em `docs/sw.js` (prefixo `orla-`: o app do Sport mora na mesma origem
  `rreibeleza.github.io`, e o service worker só apaga os caches com esse prefixo).
- **Arte:** `docs/arte.svg` é o PDF "arte orla bolsa 4" (Milena Santos) convertido para SVG; `titulo.svg` e os ícones
  saem dele.

Testes: `npm test` (regras) e `npx playwright test` (fluxo no Galaxy Tab S9, paisagem, offline, versão nova, cache do Sport).
