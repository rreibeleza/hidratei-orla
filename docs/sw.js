// Deixa o app abrir e funcionar sem internet. Mudou QUALQUER arquivo? Suba VERSAO — é assim que o tablet percebe a
// versão nova (com internet, o app a procura ao abrir, ao voltar à tela inicial e ao reabrir a tela).
// Os caches levam o prefixo "orla-": o hidratei-evento está na mesma origem, e apagar "tudo que não é meu" levaria o dele.
const VERSAO = 'orla-v4';
const ARQUIVOS = [
  './', 'index.html', 'estilo.css', 'app.js', 'logica.js', 'banco.js', 'config.js',
  'arte.svg', 'titulo.svg', 'icone-192.png', 'icone-512.png', 'manifest.webmanifest',
  'fonts/outfit.woff2',
];

const guardar = (c) => c.addAll(ARQUIVOS.map((a) => new Request(a, { cache: 'reload' })));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then(guardar).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((chaves) => Promise.all(chaves.filter((k) => k.startsWith('orla-') && k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSAO).then(async (c) => {
    const r = await c.match(e.request, { ignoreSearch: true }) ?? (e.request.mode === 'navigate' ? await c.match('index.html') : undefined);
    if (r) return r;
    // Cache apagado por fora: o sw do hidratei-evento, na mesma origem, apaga todos os caches que não são o dele quando se
    // instala ou atualiza. Responde pela rede e refaz o cache inteiro, para o offline voltar já nesta abertura com internet.
    e.waitUntil(guardar(c).catch(() => {}));
    return fetch(e.request);
  }));
});
