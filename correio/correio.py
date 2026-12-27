#!/usr/bin/env python3
"""E-mails da Cortana: lê o Gmail. Não envia, não apaga e não muda nada.

Uso:
  correio.py entrar CHAVE.json   liga a sua conta (uma vez), pelo navegador
  correio.py avisos              os importantes que você ainda não leu, para o sino
  correio.py procurar "BUSCA"    procura como na caixa de busca do Gmail
  correio.py ler ID              mostra o texto de um e-mail
"""

# Não usa IA. A permissão pedida ao Google é "gmail.readonly": mesmo com um erro
# aqui, o Google recusa qualquer mudança.
import argparse
import base64
import hashlib
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from email.utils import parseaddr
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from segredos import esconder

# A chave fica FORA do projeto, para nunca ser copiada junto com ele.
ARQUIVO = Path(os.environ.get("CORTANA_GMAIL") or Path.home() / ".config" / "cortana" / "gmail.json")
SO_LEITURA = "https://www.googleapis.com/auth/gmail.readonly"
AUTORIZAR = "https://accounts.google.com/o/oauth2/v2/auth"
FICHAS = "https://oauth2.googleapis.com/token"
GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
IMPORTANTES = "is:unread is:important in:inbox newer_than:3d -category:promotions -category:social -category:forums"
SEGUNDOS = 20
ESPERA = 600  # segundos para você autorizar no navegador
QUANTOS = 10
LETRAS = 8000  # do texto de um e-mail


# ---------- 1. A conversa com o Google ----------


def pedir(endereco, dados=None, ficha=None):
    corpo = urllib.parse.urlencode(dados).encode() if dados else None
    pedido = urllib.request.Request(endereco, corpo, {"Authorization": f"Bearer {ficha}"} if ficha else {})
    try:
        with urllib.request.urlopen(pedido, timeout=SEGUNDOS) as resposta:
            return json.load(resposta)
    except urllib.error.HTTPError as erro:
        texto = erro.read().decode("utf-8", "replace")
        if "admin_policy_enforced" in texto:
            raise ValueError("O administrador da sua conta do Google bloqueia este acesso.") from None
        if "invalid_grant" in texto:
            raise ValueError("A autorização do Gmail venceu ou foi cancelada. É preciso ligar a conta de novo.") from None
        if "accessNotConfigured" in texto or "SERVICE_DISABLED" in texto:
            raise ValueError("A API do Gmail ainda não está ativada no projeto do Google.") from None
        if erro.code == 404:
            raise ValueError("Esse e-mail não existe mais.") from None
        raise ValueError(f"O Gmail recusou o pedido (código {erro.code}).") from None
    except OSError:
        raise ValueError("Não consegui falar com o Gmail. Confira a internet.") from None


def ficha_nova():
    """Troca a chave guardada por uma que vale uma hora."""
    if not ARQUIVO.exists():
        raise ValueError("O Gmail ainda não foi ligado à Cortana.")
    chave = json.loads(ARQUIVO.read_text(encoding="utf-8"))
    return pedir(FICHAS, {**chave, "grant_type": "refresh_token"})["access_token"]


def guardar(chave, arquivo=None):
    arquivo = arquivo or ARQUIVO
    arquivo.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    descritor = os.open(arquivo, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descritor, "w", encoding="utf-8") as aberto:
        json.dump(chave, aberto)
    arquivo.chmod(0o600)


def esperar_codigo(servidor, estado):
    """Recebe a volta do navegador. Só aceita a resposta ao pedido feito agora."""
    achado = {}

    class Volta(BaseHTTPRequestHandler):
        def do_GET(self):
            q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.path).query))
            certo = secrets.compare_digest(q.get("state", ""), estado)
            if certo:
                achado.update(q)
            self.send_response(200 if certo else 400)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(("Pronto. Pode fechar esta aba." if q.get("code") else "Não autorizado.").encode() if certo else b"")

        def log_message(self, *_):
            pass  # o endereço tem o código: não vai para o registro

    servidor.RequestHandlerClass = Volta
    servidor.timeout = ESPERA
    fim = datetime.now().timestamp() + ESPERA
    while not achado and datetime.now().timestamp() < fim:
        servidor.handle_request()
    if "code" not in achado:
        motivo = {"access_denied": " Você ou o administrador da conta recusou o acesso.",
                  "admin_policy_enforced": " O administrador da sua conta bloqueia este acesso."}.get(achado.get("error"), "")
        raise ValueError(f"A autorização não foi concluída.{motivo} Nada foi guardado.")
    return achado["code"]


def autorizar(arquivo, permissoes):
    """Pede as permissões no navegador. Devolve a chave a guardar e as que o Google deu."""
    try:
        app = json.loads(Path(arquivo).read_text(encoding="utf-8"))["installed"]
        cliente = {"client_id": app["client_id"], "client_secret": app["client_secret"]}
    except (OSError, ValueError, KeyError, TypeError):
        raise ValueError("Esse arquivo não é a chave de um app para computador (Desktop app).") from None
    prova, estado = secrets.token_urlsafe(64), secrets.token_urlsafe(32)
    resumo = base64.urlsafe_b64encode(hashlib.sha256(prova.encode()).digest()).rstrip(b"=").decode()
    with HTTPServer(("127.0.0.1", 0), BaseHTTPRequestHandler) as servidor:
        volta = f"http://127.0.0.1:{servidor.server_port}"
        print("Abra este endereço no navegador deste computador:\n")
        print(AUTORIZAR + "?" + urllib.parse.urlencode({
            "client_id": cliente["client_id"], "redirect_uri": volta, "response_type": "code", "scope": " ".join(permissoes),
            "state": estado, "code_challenge": resumo, "code_challenge_method": "S256", "access_type": "offline", "prompt": "consent",
        }), flush=True)
        codigo = esperar_codigo(servidor, estado)
    fichas = pedir(FICHAS, {**cliente, "code": codigo, "code_verifier": prova, "grant_type": "authorization_code", "redirect_uri": volta})
    dadas = set(fichas.get("scope", "").split())
    if not dadas or not dadas <= set(permissoes) or "refresh_token" not in fichas:
        raise ValueError("O Google não deu a permissão esperada. Nada foi guardado.")
    return {**cliente, "refresh_token": fichas["refresh_token"]}, dadas


def entrar(arquivo):
    chave, _ = autorizar(arquivo, [SO_LEITURA])
    guardar(chave)
    print("\nGmail ligado, só para leitura.")


# ---------- 2. O texto de um e-mail ----------


class SoTexto(HTMLParser):
    """Tira o texto visível do HTML. Texto escondido é um truque comum contra assistentes."""

    SEM_FIM = {"br", "img", "hr", "meta", "link", "input", "wbr", "col", "area", "base", "source"}
    LINHA = {"p", "div", "br", "tr", "li", "h1", "h2", "h3", "h4", "table", "blockquote"}
    ESCONDE = re.compile(r"display:none|visibility:hidden|font-size:0(?![.\d]*[1-9])|opacity:0(?![.\d]*[1-9])|max-height:0(?![.\d]*[1-9])")

    def __init__(self):
        super().__init__()
        self.partes, self.pilha = [], []

    def handle_starttag(self, nome, atributos):
        a = dict(atributos)
        if nome in self.LINHA:
            self.partes.append("\n")
        elif nome in {"td", "th"}:
            self.partes.append(" ")
        if nome not in self.SEM_FIM:
            estilo = re.sub(r"\s", "", (a.get("style") or "").lower())
            some = nome in {"script", "style", "head", "title", "template"} or "hidden" in a or bool(self.ESCONDE.search(estilo))
            self.pilha.append((nome, some or bool(self.pilha and self.pilha[-1][1])))

    def handle_endtag(self, nome):
        for i in range(len(self.pilha) - 1, -1, -1):
            if self.pilha[i][0] == nome:
                del self.pilha[i:]
                break

    def handle_data(self, texto):
        if not (self.pilha and self.pilha[-1][1]):
            self.partes.append(texto)


def limpar(texto):
    """Uma linha só, sem caracteres invisíveis nem os que invertem a leitura."""
    return re.sub(r"\s+", " ", "".join(c if c.isprintable() else " " for c in texto)).strip()


def partes_de(parte):
    yield parte
    for filha in parte.get("parts", []):
        yield from partes_de(filha)


def abrir(corpo):
    dados = base64.urlsafe_b64decode(corpo + "=" * (-len(corpo) % 4))
    try:
        return dados.decode("utf-8")
    except UnicodeDecodeError:
        return dados.decode("cp1252", "replace")


def texto_de(mensagem):
    folhas = [p for p in partes_de(mensagem["payload"]) if not p.get("filename") and p.get("body", {}).get("data")]
    achar = lambda tipo: [abrir(p["body"]["data"]) for p in folhas if p.get("mimeType") == tipo]
    texto = "\n".join(achar("text/plain"))
    if not texto.strip():
        leitor = SoTexto()
        leitor.feed("\n".join(achar("text/html")))
        texto = "".join(leitor.partes)
    linhas = [limpar(linha) for linha in texto.splitlines() if not linha.lstrip().startswith(">")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(linhas)).strip()


def cabecalho(mensagem, nome):
    return limpar(next((c["value"] for c in mensagem["payload"].get("headers", []) if c["name"].lower() == nome), ""))


def quando(mensagem):
    return datetime.fromtimestamp(int(mensagem["internalDate"]) / 1000).strftime("%d/%m/%Y %H:%M")


# ---------- 3. Os comandos ----------


def buscar(consulta, ficha):
    achados = pedir(f"{GMAIL}?{urllib.parse.urlencode({'q': consulta, 'maxResults': QUANTOS})}", ficha=ficha).get("messages", [])
    campos = "format=metadata&metadataHeaders=From&metadataHeaders=Subject"
    return [pedir(f"{GMAIL}/{m['id']}?{campos}", ficha=ficha) for m in achados]


def avisos():
    saida = []
    for m in buscar(IMPORTANTES, ficha_nova()):
        nome, endereco = parseaddr(cabecalho(m, "from"))
        saida.append({"id": m["id"], "de": nome or endereco or "remetente desconhecido", "assunto": cabecalho(m, "subject") or "sem assunto"})
    print(json.dumps(saida, ensure_ascii=False))


def procurar(consulta):
    achados = buscar(consulta or IMPORTANTES, ficha_nova())
    if not achados:
        print("Nenhum e-mail encontrado." if consulta else "Nenhum e-mail importante sem ler nos últimos 3 dias.")
    for m in achados:
        novo = " (não lido)" if "UNREAD" in m.get("labelIds", []) else ""
        # O começo do texto vem do Gmail com códigos de HTML.
        leitor = SoTexto()
        leitor.feed(m.get("snippet", ""))
        leitor.close()
        assunto, comeco = cabecalho(m, "subject"), limpar("".join(leitor.partes))
        print(f"[{m['id']}] {quando(m)}{novo}\n  De: {cabecalho(m, 'from')}\n  Assunto: {esconder(assunto, comeco) or 'sem assunto'}")
        print(f"  Começo: {esconder(comeco, assunto)}\n")
    if len(achados) == QUANTOS:
        print(f"Só os {QUANTOS} mais recentes aparecem.")


def ler(codigo):
    if not re.fullmatch(r"[0-9a-f]{8,32}", codigo):
        raise ValueError("Esse não é o código de um e-mail.")
    m = pedir(f"{GMAIL}/{codigo}?format=full", ficha=ficha_nova())
    anexos = [limpar(p["filename"]) for p in partes_de(m["payload"]) if p.get("filename")]
    assunto, corpo = cabecalho(m, "subject"), texto_de(m)
    print(f"De: {cabecalho(m, 'from')}\nPara: {cabecalho(m, 'to')}\nAssunto: {esconder(assunto, corpo)}\nData: {quando(m)}")
    if anexos:
        print(f"Anexos, que não foram abertos: {', '.join(esconder(a, assunto) for a in anexos)}")
    texto = esconder(corpo, assunto)  # antes de cortar, para nada escapar pela metade
    print(f"\n{texto[:LETRAS] or '(sem texto)'}")
    if len(texto) > LETRAS:
        print(f"\n[Cortado: o e-mail tem {len(texto)} letras.]")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    comandos = p.add_subparsers(dest="comando", required=True)
    comandos.add_parser("entrar").add_argument("arquivo")
    comandos.add_parser("avisos")
    comandos.add_parser("procurar").add_argument("busca", nargs="?", default="")
    comandos.add_parser("ler").add_argument("id")
    a = p.parse_args()
    try:
        {"entrar": lambda: entrar(a.arquivo), "avisos": avisos, "procurar": lambda: procurar(a.busca), "ler": lambda: ler(a.id)}[a.comando]()
    except ValueError as erro:
        sys.exit(str(erro))


if __name__ == "__main__":
    main()
