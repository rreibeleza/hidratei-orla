"""Login da Microsoft e a planilha do OneDrive que o servidor alimenta. Stdlib (o `criar` precisa do openpyxl).

    python3 -I servidor/planilha.py login          # device code do app "DRE TikTok" (Files.ReadWrite) → ENV
    python3 -I servidor/planilha.py criar          # monta e sobe "Hidratei Orla Rio/Cadastros Orla Rio.xlsx" → EXCEL_ID no ENV
    python3 -I servidor/planilha.py contar         # quantas linhas de cadastro a planilha tem (sem dado pessoal)
    python3 -I servidor/planilha.py ler-linha N    # uma linha (para o teste no ar)
    python3 -I servidor/planilha.py apagar-linha N # limpa uma linha (cadastro de teste)
    python3 -I servidor/planilha.py dar-leitura <email>  # acesso de leitura, sem mandar e-mail

ENV = ~/.rros/hidratei-cadastro.env (0600): MS_CLIENT_ID, MS_TENANT_ID, MS_REFRESH_TOKEN, EXCEL_ID. O refresh token
gira a cada uso e é regravado. Nenhum token é impresso. Este login é SÓ do Mac: o servidor na VPS tem o dele.
"""
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ENV = Path(os.environ.get("HIDRATEI_ENV", "~/.rros/hidratei-cadastro.env")).expanduser()
CLIENT = "7552dd79-dcda-417b-abd0-ff09638e03e3"  # app "DRE TikTok" no Entra (consentimento de admin dado em 14/09)
TENANT = "0432a7d7-12ec-490b-b069-4befe2b5d019"
LOGIN = f"https://login.microsoftonline.com/{TENANT}/oauth2/v2.0"
GRAPH = "https://graph.microsoft.com/v1.0"
ESCOPOS = "Files.ReadWrite offline_access"
PASTA, ARQUIVO, ABA = "Hidratei Orla Rio", "Cadastros Orla Rio.xlsx", "Cadastros"


def ler_env():
    if not ENV.exists():
        return {}
    return dict(l.split("=", 1) for l in ENV.read_text().splitlines() if "=" in l)


def gravar_env(env):
    tmp = ENV.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("".join(f"{k}={v}\n" for k, v in env.items()))
    os.replace(tmp, ENV)


def form(url, campos):
    req = urllib.request.Request(url, data=urllib.parse.urlencode(campos).encode(), method="POST")
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def token():
    env = ler_env()
    r = form(f"{LOGIN}/token", {"grant_type": "refresh_token", "client_id": CLIENT,
                                "refresh_token": env["MS_REFRESH_TOKEN"], "scope": ESCOPOS})
    if r.get("refresh_token"):
        env["MS_REFRESH_TOKEN"] = r["refresh_token"]
        gravar_env(env)
    return r["access_token"]


def graph(metodo, caminho, corpo=None, bruto=None, tipo="application/json"):
    dados = bruto if bruto is not None else (json.dumps(corpo).encode() if corpo is not None else None)
    req = urllib.request.Request(GRAPH + caminho, data=dados, method=metodo,
                                 headers={"Authorization": f"Bearer {token()}", "Content-Type": tipo})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            texto = r.read()
            return json.loads(texto) if texto else {}
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Graph {metodo} {caminho.split('?')[0]}: HTTP {e.code} {e.read()[:300]!r}") from None


def login():
    fluxo = form(f"{LOGIN}/devicecode", {"client_id": CLIENT, "scope": ESCOPOS})
    print(fluxo["message"], flush=True)
    prazo = time.monotonic() + int(fluxo.get("expires_in", 900))
    intervalo = int(fluxo.get("interval", 5))
    while time.monotonic() < prazo:
        time.sleep(intervalo)
        try:
            r = form(f"{LOGIN}/token", {"grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                                        "client_id": CLIENT, "device_code": fluxo["device_code"]})
        except urllib.error.HTTPError as e:
            erro = json.loads(e.read() or b"{}").get("error")
            if erro == "slow_down":
                intervalo += 5
            elif erro != "authorization_pending":
                raise SystemExit(f"login encerrado: {erro}") from None
            continue
        env = ler_env()
        env.update({"MS_CLIENT_ID": CLIENT, "MS_TENANT_ID": TENANT, "MS_REFRESH_TOKEN": r["refresh_token"]})
        gravar_env(env)
        print(f"OK: login gravado em {ENV} (escopos: {r.get('scope')}). O token não foi impresso.", flush=True)
        return
    raise SystemExit("login encerrado: prazo")


def cabecalho():
    js = "import('./docs/logica.js').then((m) => console.log(JSON.stringify(m.CABECALHO_PLANILHA)))"
    raiz = Path(__file__).resolve().parent.parent
    return json.loads(subprocess.run(["node", "-e", js], cwd=raiz, capture_output=True, text=True, check=True).stdout)


def criar():
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    cab = cabecalho()
    wb = Workbook()
    ws = wb.active
    ws.title = ABA
    ws.append(cab)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="2658A5")
        c.alignment = Alignment(vertical="center")
    for col, larg in zip("ABCDEFGHI", (6, 30, 18, 32, 20, 13, 15, 18, 38)):
        ws.column_dimensions[col].width = larg
    # texto em B..I: o Excel não transforma celular em número nem "10/03/1995" em data americana
    for linha in ws.iter_rows(min_row=2, max_row=5000, min_col=2, max_col=9):
        for c in linha:
            c.number_format = "@"
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = "A1:I5000"
    destino = Path("/tmp") / ARQUIVO if not os.environ.get("TMPDIR") else Path(os.environ["TMPDIR"]) / ARQUIVO
    wb.save(destino)
    item = graph("PUT", f"/me/drive/root:/{urllib.parse.quote(PASTA)}/{urllib.parse.quote(ARQUIVO)}:/content?@microsoft.graph.conflictBehavior=fail",
                 bruto=destino.read_bytes(), tipo="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    env = ler_env()
    env["EXCEL_ID"] = item["id"]
    gravar_env(env)
    print(f"OK: {PASTA}/{ARQUIVO} criado (id no ENV). {item.get('webUrl')}")


def usado():
    return graph("GET", f"/me/drive/items/{ler_env()['EXCEL_ID']}/workbook/worksheets/{ABA}/usedRange(valuesOnly=true)?$select=address,values")


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "login":
        login()
    elif cmd == "criar":
        criar()
    elif cmd == "contar":
        u = usado()
        print(f"{len(u.get('values', [])) - 1} linha(s) de cadastro ({u.get('address')})")
    elif cmd == "ler-linha":
        print(json.dumps(usado()["values"][int(argv[2]) - 1], ensure_ascii=False))
    elif cmd == "apagar-linha":
        n = int(argv[2])
        graph("POST", f"/me/drive/items/{ler_env()['EXCEL_ID']}/workbook/worksheets/{ABA}/range(address='A{n}:I{n}')/clear", {"applyTo": "Contents"})
        print(f"linha {n} limpa")
    elif cmd == "dar-leitura":
        r = graph("POST", f"/me/drive/items/{ler_env()['EXCEL_ID']}/invite", {
            "recipients": [{"email": argv[2]}], "roles": ["read"], "requireSignIn": True, "sendInvitation": False})
        print("OK:", [p.get("roles") for p in r.get("value", [])])
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
