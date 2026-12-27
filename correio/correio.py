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


# ---------- 3. Senhas e códigos ----------

# Funciona por padrões: esconde só o valor e deixa o rótulo, para dar para saber
# do que o e-mail fala. Um código escrito de forma incomum pode passar.
ESCONDIDO = "[escondido]"
SEM_CAIXA = re.IGNORECASE

# Chaves com formato conhecido.
CHAVES = re.compile(r"\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|GOCSPX-[\w-]{10,}"
                    r"|xox[abprs]-[\w-]{10,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,})")
CARTAO = re.compile(r"(?<![\w.,])\d(?:[ -]?\d){12,18}(?![\w]|[.,]\d)")
# "senha: x", "PIN é 1234", "Your password is x", "token 9f8a"
ROTULO = re.compile(r"\b(?:senha|password|passcode|passwd|pin|token|chave de api|chave secreta|api[ _-]?key|secret key|client secret)\b"
                    r"(?:[ \t]+(?:provisóri[ao]|temporári[ao]|inicial|nova|de acesso|temporary|new|is|é|será|:|=))*"
                    r"(?P<ligacao>\s*[:=]\s*|\s+)[\"'“]?(?P<valor>[^\s\"'”<>]{3,})", SEM_CAIXA)
LIGA = re.compile(r"(?:[:=]|\b(?:é|is|será))\s*[\"'“]?$", SEM_CAIXA)
# As frases que anunciam um código.
ANUNCIO = re.compile(r"c[óo]digo(?:\s+(?:de|para))?\s+(?:verifica[çc][ãa]o|acesso|seguran[çc]a|confirma[çc][ãa]o|autentica[çc][ãa]o|login|ativa[çc][ãa]o|recupera[çc][ãa]o|uso [úu]nico)"
                     r"|c[óo]digo de \d+ d[íi]gitos|(?:verification|security|access|confirmation|login|sign[- ]?in|authentication|single[- ]use) code"
                     r"|one[- ]?time (?:password|passcode|code|pin)|\bOTP\b|\b2FA\b"
                     r"|\b(?:seu|your) (?:c[óo]digo|code)\b(?!\s+d[aeo]s?\b)|\b(?:use|digite|informe|insira|enter) (?:o |the |este |this )?(?:c[óo]digo|code)\b(?!\s+d[aeo]s?\b)", SEM_CAIXA)
# 1234 a 12345678, 123-456, G-482913 ou letras maiúsculas com números. Datas, horas e valores não.
CODIGO = r"(?:[A-Z]-\d{4,8}|\d{3}[- ]\d{3}|\d{4,8}|(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{5,10})"
SOLTO = re.compile(r"(?<![\w/.,:$-])(?<!R\$ )" + CODIGO + r"(?![\w/:-]|[.,]\d)")
ANTES = re.compile(r"(?<![\w/.,:$-])" + CODIGO + r"(?=\s+(?:é|is)\s+(?:o |the )?(?:seu|your)\b[^\n.]{0,30}?(?:c[óo]digo|code|OTP|PIN))", SEM_CAIXA)
SOZINHO = re.compile(r"^[ \t]*" + CODIGO + r"[ \t]*$", re.MULTILINE)
# Quem tem um link destes entra na conta.
ENTRADA = re.compile(r"(?:redefin|recuper|troc|cri|alter)\w*\s+(?:(?:a|sua|uma|nova)\s+)*senha|(?:reset|change|set|create)\s+(?:(?:your|a|the|new)\s+)*password"
                     r"|esquec\w+ (?:a |sua )?senha|(?:entrar|acessar|login) sem senha|link (?:mágico|de acesso|para entrar)|magic link|(?:sign|log)[- ]?in link", SEM_CAIXA)
LINK = re.compile(r"(?:https?://|www\.)[^\s<>\"'\])]+", SEM_CAIXA)
LINK_DE_CONTA = re.compile(r"reset|token=|magic|redefin|senha|password|otp=|oob[Cc]ode", SEM_CAIXA)


def luhn(numeros):
    soma = sum(sum(divmod(int(n) * (1 + i % 2), 10)) for i, n in enumerate(reversed(numeros)))
    return soma % 10 == 0


def do_rotulo(m):
    valor = m["valor"].rstrip(".,;!?)")
    antes = m[0][: m.start("valor") - m.start()]
    parece = re.search(r"\d|[^\w.,;!?)-]|[a-zà-ú][A-Z]", valor)
    # "a senha expira" fica; "senha: abc" e "a senha é abacaxi" (no fim da linha) somem.
    no_fim = not m.string[m.end():].split("\n")[0].strip(" .!\"'”")
    if valor == ESCONDIDO[: len(valor)] or not (parece or ":" in antes or "=" in antes or (LIGA.search(antes) and no_fim)):
        return m[0]
    return antes + ESCONDIDO + m["valor"][len(valor):]


def esconder(texto, assunto=""):
    """Troca senhas, códigos de acesso, cartões, chaves e links de entrada por "[escondido]"."""
    tudo = f"{assunto}\n{texto}"
    texto = CHAVES.sub(ESCONDIDO, texto)
    texto = LINK.sub(lambda m: ESCONDIDO if ENTRADA.search(tudo) or LINK_DE_CONTA.search(m[0]) else m[0], texto)
    texto = CARTAO.sub(lambda m: ESCONDIDO if luhn(re.sub(r"\D", "", m[0])) else m[0], texto)
    texto = ROTULO.sub(do_rotulo, texto)
    texto = ANTES.sub(ESCONDIDO, texto)
    if ANUNCIO.search(tudo):
        # O código grande costuma ficar sozinho numa linha, longe da frase.
        texto = SOZINHO.sub(ESCONDIDO, texto)
        partes, feito = [], 0
        for m in ANUNCIO.finditer(texto):
            de, ate = max(m.end(), feito), m.end() + 120
            partes += [texto[feito:de], SOLTO.sub(ESCONDIDO, texto[de:ate])]
            feito = max(ate, de)
        texto = "".join(partes) + texto[feito:]
    return texto


# ---------- 4. Os comandos ----------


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
        assunto = cabecalho(m, "subject")
        print(f"[{m['id']}] {quando(m)}{novo}\n  De: {cabecalho(m, 'from')}\n  Assunto: {esconder(assunto) or 'sem assunto'}")
        # O começo do texto vem do Gmail com códigos de HTML.
        leitor = SoTexto()
        leitor.feed(m.get("snippet", ""))
        leitor.close()
        print(f"  Começo: {esconder(limpar(''.join(leitor.partes)), assunto)}\n")
    if len(achados) == QUANTOS:
        print(f"Só os {QUANTOS} mais recentes aparecem.")


def ler(codigo):
    if not re.fullmatch(r"[0-9a-f]{8,32}", codigo):
        raise ValueError("Esse não é o código de um e-mail.")
    m = pedir(f"{GMAIL}/{codigo}?format=full", ficha=ficha_nova())
    anexos = [limpar(p["filename"]) for p in partes_de(m["payload"]) if p.get("filename")]
    assunto = cabecalho(m, "subject")
    print(f"De: {cabecalho(m, 'from')}\nPara: {cabecalho(m, 'to')}\nAssunto: {esconder(assunto)}\nData: {quando(m)}")
    if anexos:
        print(f"Anexos, que não foram abertos: {', '.join(esconder(a, assunto) for a in anexos)}")
    texto = esconder(texto_de(m), assunto)  # antes de cortar, para nada escapar pela metade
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
