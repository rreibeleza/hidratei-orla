# hidratei-orla

App de tablet, offline, para receber cadastros na ação da Hidratei na Orla Rio. Derivado do `hidratei-evento`
(o do Sport), sem termo, foto, tempo nem ranking: só cadastro, a lista da promotora e a planilha.

- **No tablet:** abrir o link com internet → menu do navegador → "Adicionar à tela inicial". Depois funciona sem internet.
- **Cadastro:** nome, celular (WhatsApp, um cadastro por celular), e-mail, nascimento (só maiores de 18), Instagram
  (opcional) e a autorização de contato (obrigatória).
- **Promotora:** "Promotora" no rodapé, PIN em `docs/config.js`. Lista com busca por nome, número ou celular, e
  **Exportar planilha** (CSV com `;` que o Excel abre direto; no tablet abre o compartilhar).
- **Cada cadastro vai na hora para o servidor** (`https://cadastro.eibeleza.com.br`, na VPS), que guarda uma cópia em
  disco e acrescenta a linha na planilha **"Hidratei Orla Rio / Cadastros Orla Rio.xlsx"** no OneDrive do Rafael. Sem
  internet, o cadastro fica no tablet (IndexedDB) e vai sozinho quando a conexão volta (a cada 30 s, ao voltar a rede, ou
  no botão **Enviar agora**). A área da promotora mostra o que já foi, o que aguarda e o que o servidor recusou.

## Servidor (`servidor/`)

- `servidor.mjs`: Node sem dependências. `POST /cadastro` (CORS só do site), `GET /saude` (contagens, sem dado pessoal).
  Valida tudo de novo com `docs/logica.js`, idempotente pelo `id`. Celular repetido é barrado no tablet; entre
  tablets diferentes, as duas linhas entram (descartar deixaria um estranho barrar o cadastro verdadeiro). Disco primeiro
  (`cadastros.jsonl` com fsync); a planilha é completada depois, sem duplicar (confere a coluna Registro).
- `planilha.py`: login (device code do app "DRE TikTok", Files.ReadWrite), criar a planilha, contar, ler/limpar linha,
  dar leitura a alguém. Usa `~/.rros/hidratei-cadastro.env` (login do Mac; o da VPS é outro).
- `vps/`: unidade systemd (`hidratei-cadastro`, porta 3050, `/etc/hidratei-cadastro.env`), bloco do Caddy e
  `publicar.sh`. Estado em `/var/lib/private/hidratei-cadastro/` (cadastros, `na-planilha.jsonl`, token girado `ms.json`).
- Login da VPS caiu (`ultimoErroPlanilha` com "login da Microsoft recusado" no `/saude`)? Os cadastros seguem entrando
  no disco; refaça o login com `HIDRATEI_ENV=<arquivo> python3 -I servidor/planilha.py login`, troque o
  `MS_REFRESH_TOKEN` em `/etc/hidratei-cadastro.env`, apague o `ms.json` do estado e reinicie: a planilha se completa.
- **Mudou qualquer arquivo?** Suba `VERSAO` em `docs/sw.js` (prefixo `orla-`: o app do Sport mora na mesma origem
  `rreibeleza.github.io`, e o service worker só apaga os caches com esse prefixo).
- **Arte:** `docs/arte.svg` é o PDF "arte orla bolsa 4" (Milena Santos) convertido para SVG; `titulo.svg` e os ícones
  saem dele.

Testes: `npm test` (regras e servidor contra um Graph de mentira) e `npx playwright test` (fluxo no Galaxy Tab S9,
paisagem, offline, envio ao servidor, versão nova, cache do Sport).
