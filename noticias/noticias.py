#!/usr/bin/env python3
"""Notícias e temas da Cortana: mostra só o que é novo nas fontes escolhidas.

Uso:
  noticias.py novas      busca nas fontes e mostra o que ainda não foi mostrado
  noticias.py ultimas    mostra de novo a última leva, sem usar a internet
  noticias.py fontes     mostra os temas, as fontes e as palavras escolhidas

Os temas ficam em dados/temas.json (modelo: temas.exemplo.json).
"""

# Não usa IA. Muitos sites publicam um arquivo com as novidades, chamado
# "feed", nos formatos RSS ou Atom (os dois são XML). O script baixa e compara.
import argparse
import html
import http.client
import ipaddress
import json
import os
import re
import socket
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime  # entende datas do RSS
from itertools import zip_longest
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from xml.parsers import expat

# Os testes usam CORTANA_NOTICIAS para não mexer nos dados de verdade.
PASTA = Path(
    os.environ.get("CORTANA_NOTICIAS") or Path(__file__).resolve().parent / "dados"
)

TAMANHO_MAXIMO = 5 * 1024 * 1024  # por fonte
SEGUNDOS = 20  # por fonte
RESUMO_MAXIMO = 500  # letras do resumo de cada item
GUARDAR_DIAS = 90  # por quanto tempo lembrar de um item que saiu do feed


# ---------- 1. Os temas e a memória do que já foi mostrado ----------


def ler_json(arquivo, padrao):
    if not arquivo.exists():
        return padrao
    try:
        return json.loads(arquivo.read_text(encoding="utf-8"))
    except ValueError:
        raise ValueError(f"O arquivo {arquivo} está danificado. Nada foi alterado.") from None


def carregar_temas():
    arquivo = PASTA / "temas.json"
    dados = ler_json(arquivo, None)
    if dados is None:
        raise ValueError(f"Ainda não há temas escolhidos. Falta o arquivo {arquivo}.")
    try:
        for chave in ("itens_por_tema", "dias"):
            if type(dados[chave]) is not int or dados[chave] < 1:
                raise ValueError(f'"{chave}" precisa ser um número inteiro maior que zero')
        if not dados["temas"]:
            raise ValueError("nenhum tema na lista")
        for tema in dados["temas"]:
            palavras = tema.setdefault("palavras", [])
            if not isinstance(palavras, list) or not all(
                isinstance(p, str) and p.strip(" *") for p in palavras
            ):
                raise ValueError('"palavras" precisa ser uma lista de textos')
            if not isinstance(tema["nome"], str) or not tema["fontes"]:
                raise ValueError("cada tema precisa de um nome e de pelo menos uma fonte")
            for fonte in tema["fontes"]:
                if not isinstance(fonte["nome"], str):
                    raise ValueError("cada fonte precisa de um nome")
                conferir_endereco(fonte["url"])
    except KeyError as erro:
        raise ValueError(f"Problema em {arquivo}: falta {erro}.") from None
    except (TypeError, AttributeError):
        raise ValueError(f"Problema em {arquivo}: siga o formato de temas.exemplo.json.") from None
    except ValueError as erro:
        raise ValueError(f"Problema em {arquivo}: {erro}.") from None
    return dados


def carregar_estado():
    arquivo = PASTA / "estado.json"
    estado = ler_json(arquivo, {"vistos": {}, "ultima": ""})
    if not (
        isinstance(estado, dict)
        and isinstance(estado.get("vistos"), dict)
        and isinstance(estado.get("ultima"), str)
    ):
        raise ValueError(f"O arquivo {arquivo} está danificado. Nada foi alterado.")
    return estado


def salvar_estado(estado):
    """Grava ao lado e só então troca, para nunca deixar o arquivo pela metade."""
    temporario = PASTA / "estado.tmp"
    temporario.write_text(
        json.dumps(estado, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    temporario.replace(PASTA / "estado.json")


# ---------- 2. Baixar com segurança ----------


def conferir_endereco(url):
    """Só https, na porta normal e sem usuário e senha no meio."""
    partes = urlsplit(url)
    if (
        partes.scheme != "https"
        or not partes.hostname
        or partes.port not in (None, 443)
        or "@" in partes.netloc
        or re.search(r"[\s\x00-\x1f\x7f]", url)
    ):
        raise ValueError("cada fonte precisa de um endereço https comum")


def ip_publico(texto):
    ip = ipaddress.ip_address(texto)
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return ip.is_global and not ip.is_multicast


class ConexaoPublica(http.client.HTTPSConnection):
    """Conexão https que se recusa a falar com a rede interna.

    Um nome de site pode apontar para o próprio computador ou para o roteador.
    Por isso o IP é conferido, e a conexão usa exatamente o IP conferido.
    """

    def connect(self):
        achados = socket.getaddrinfo(self.host, self.port, type=socket.SOCK_STREAM)
        ips = [endereco[4][0] for endereco in achados]
        if not ips or not all(ip_publico(ip) for ip in ips):
            raise ValueError("o endereço aponta para a rede interna; recusei")
        ultimo_erro = None
        for ip in dict.fromkeys(ips):
            try:
                ligacao = socket.create_connection((ip, self.port), self.timeout)
                break
            except OSError as erro:  # tenta o próximo IP do mesmo site
                ultimo_erro = erro
        else:
            raise ultimo_erro
        self.sock = self._context.wrap_socket(ligacao, server_hostname=self.host)


class Https(urllib.request.HTTPSHandler):
    def https_open(self, pedido):
        return self.do_open(ConexaoPublica, pedido)


class SemTrocarDeSite(urllib.request.HTTPRedirectHandler):
    """Segue um redirecionamento só se continuar em https e no mesmo site."""

    def redirect_request(self, pedido, arquivo, codigo, mensagem, cabecalhos, novo):
        novo = urljoin(pedido.full_url, novo)
        conferir_endereco(novo)
        site = urlsplit(novo).hostname
        if site != urlsplit(pedido.full_url).hostname:
            raise ValueError(f"a fonte mudou para outro site ({uma_linha(site)}); confira o endereço")
        return super().redirect_request(pedido, arquivo, codigo, mensagem, cabecalhos, novo)


def baixar(url):
    # Montado à mão: sem http, sem arquivos locais e sem proxy.
    abridor = urllib.request.OpenerDirector()
    for peca in (
        Https(),
        SemTrocarDeSite(),
        urllib.request.HTTPDefaultErrorHandler(),
        urllib.request.HTTPErrorProcessor(),
    ):
        abridor.add_handler(peca)
    pedido = urllib.request.Request(url, headers={"User-Agent": "leitor-de-feeds/1.0"})
    fim = time.monotonic() + SEGUNDOS
    dados = bytearray()
    try:
        with abridor.open(pedido, timeout=SEGUNDOS) as resposta:
            while pedaco := resposta.read1(65536):
                dados += pedaco
                if len(dados) > TAMANHO_MAXIMO:
                    raise ValueError("a resposta é grande demais")
                if time.monotonic() > fim:
                    raise ValueError("demorou demais para responder")
    except urllib.error.HTTPError as erro:
        raise ValueError(f"o site respondeu com o erro {erro.code}") from None
    except TimeoutError:
        raise ValueError("demorou demais para responder") from None
    except (OSError, http.client.HTTPException):
        raise ValueError("não consegui acessar o site") from None
    return bytes(dados)


# ---------- 3. Ler o feed ----------


def recusar_doctype(*_):
    # É no DOCTYPE que ficam os truques de XML que esgotam a memória ou leem
    # arquivos do computador. Feeds normais não precisam dele.
    raise ValueError("o arquivo tem um DOCTYPE; recusei por segurança")


def abrir_xml(dados):
    fiscal = expat.ParserCreate()
    fiscal.StartDoctypeDeclHandler = recusar_doctype
    try:
        fiscal.Parse(dados, True)
        return ET.fromstring(dados)
    except (expat.ExpatError, ET.ParseError, LookupError):
        raise ValueError("a resposta não é um feed válido") from None


def nome_simples(elemento):
    """O nome da marca sem o endereço que vem antes: "{http://...}item" -> "item"."""
    return elemento.tag.rsplit("}", 1)[-1] if isinstance(elemento.tag, str) else ""


def uma_linha(texto):
    """Sem quebras de linha nem caracteres invisíveis, para não imitar a lista."""
    limpo = "".join(
        " " if unicodedata.category(c) in ("Cc", "Zl", "Zp")
        else "" if unicodedata.category(c) in ("Cf", "Cs")
        else c
        for c in texto
    )
    return " ".join(limpo.split())


def sem_html(texto):
    texto = re.sub(r"(?is)<(script|style)\b.*?</\1\s*>", " ", texto)
    return uma_linha(html.unescape(re.sub(r"</?[a-zA-Z!][^>]*>", " ", texto)))


def ler_data(texto):
    texto = texto.strip()
    for entender in (datetime.fromisoformat, parsedate_to_datetime):
        try:
            data = entender(texto)
            if not data.tzinfo:
                data = data.replace(tzinfo=timezone.utc)
            return data.astimezone(timezone.utc)
        except (ValueError, TypeError, IndexError, OverflowError):
            continue
    return None


def ler_item(elemento, url_da_fonte):
    textos, link = {}, ""
    for filho in elemento:
        nome = nome_simples(filho)
        if nome == "link" and filho.get("href"):  # Atom
            if filho.get("rel", "alternate") == "alternate" and not link:
                link = filho.get("href")
        else:
            textos.setdefault(nome, "".join(filho.itertext()))
    # O arXiv repete artigos antigos quando sai uma versão corrigida.
    if textos.get("announce_type", "").startswith("replace"):
        return None

    link = (link or textos.get("link", "")).strip()
    if not link and textos.get("guid", "").strip().startswith("http"):
        link = textos["guid"].strip()
    if link:
        link = urljoin(url_da_fonte, link)
    if not re.fullmatch(r"https?://[^\s<>\"']+", link) or link != uma_linha(link):
        link = ""
    titulo = sem_html(textos.get("title", ""))
    if not titulo and not link:
        return None

    resumo = sem_html(
        textos.get("description") or textos.get("summary") or textos.get("content") or ""
    )
    resumo = re.sub(r"^arXiv:\S+ Announce Type: \S+ Abstract: ", "", resumo)
    data = None
    for campo in ("pubDate", "published", "date", "updated"):
        if campo in textos:
            data = ler_data(textos[campo])
            break
    marca = link or "|".join(
        [url_da_fonte, uma_linha(textos.get("guid") or textos.get("id") or titulo)]
    )
    return {
        "marca": marca,  # o que identifica o item entre uma busca e outra
        "titulo": titulo[:300] or "(sem título)",
        "link": link,
        "resumo": resumo,
        "data": data,
    }


def ler_feed(dados, url_da_fonte):
    raiz = abrir_xml(dados)
    if nome_simples(raiz) not in ("rss", "RDF", "feed"):
        raise ValueError("a resposta não é um feed RSS ou Atom")
    itens = [
        ler_item(e, url_da_fonte) for e in raiz.iter() if nome_simples(e) in ("item", "entry")
    ]
    return [i for i in itens if i]


# ---------- 4. Escolher o que mostrar ----------


def simplificar(texto):
    """Minúsculas e sem acento, para "Robótica" e "robotica" serem iguais."""
    separado = unicodedata.normalize("NFKD", texto.casefold())
    return "".join(c for c in separado if not unicodedata.combining(c))


def combina(item, palavras):
    """Verdadeiro se alguma palavra aparece inteira. "robot*" vale para "robotics"."""
    if not palavras:
        return True
    texto = simplificar(item["titulo"] + " " + item["resumo"])
    for palavra in palavras:
        palavra = simplificar(palavra.strip())
        fim = "" if palavra.endswith("*") else r"(?!\w)"
        if re.search(r"(?<!\w)" + re.escape(palavra.rstrip("*")) + fim, texto):
            return True
    return False


def buscar(config, estado, agora, baixar=baixar):
    """Devolve os temas com itens novos, as falhas e se tudo falhou.

    Também anota em "estado" o que será mostrado agora.
    """
    vistos, hoje = estado["vistos"], agora.date().isoformat()
    limite_de_data = agora - timedelta(days=config["dias"])
    baixados, falhas, grupos, escolhidos = {}, [], [], set()
    for tema in config["temas"]:
        por_fonte = []
        for fonte in tema["fontes"]:
            url = fonte["url"]
            if url not in baixados:  # a mesma fonte pode servir a dois temas
                try:
                    baixados[url] = ler_feed(baixar(url), url)
                except ValueError as erro:
                    baixados[url] = []
                    falhas.append((fonte["nome"], str(erro)))
                except Exception as erro:  # uma fonte estranha não derruba as outras
                    baixados[url] = []
                    falhas.append((fonte["nome"], f"erro inesperado ({type(erro).__name__})"))
            novos = []
            for item in baixados[url]:
                if item["marca"] in vistos:
                    vistos[item["marca"]] = hoje  # ainda está no feed: lembrar por mais tempo
                elif (
                    item["marca"] not in escolhidos
                    and (item["data"] is None or item["data"] >= limite_de_data)
                    and combina(item, tema["palavras"])
                ):
                    escolhidos.add(item["marca"])
                    novos.append({**item, "fonte": fonte["nome"]})
            antigo = datetime.min.replace(tzinfo=timezone.utc)
            novos.sort(key=lambda i: i["data"] or antigo, reverse=True)
            por_fonte.append(novos)
        # Um de cada fonte por vez, para uma fonte cheia não esconder as outras.
        fila = [i for rodada in zip_longest(*por_fonte) for i in rodada if i]
        mostrar = fila[: config["itens_por_tema"]]
        for item in mostrar:
            vistos[item["marca"]] = hoje
        if fila:
            grupos.append((tema["nome"], mostrar, len(fila) - len(mostrar)))
    velho = (agora.date() - timedelta(days=GUARDAR_DIAS)).isoformat()
    estado["vistos"] = {marca: dia for marca, dia in vistos.items() if dia >= velho}
    return grupos, falhas, len(falhas) == len(baixados)


# ---------- 5. Mostrar ----------


def encurtar(texto):
    if len(texto) <= RESUMO_MAXIMO:
        return texto
    return texto[:RESUMO_MAXIMO].rsplit(" ", 1)[0] + "…"


def montar_itens(grupos):
    partes = []
    for nome, itens, restam in grupos:
        linhas = [f"TEMA: {uma_linha(nome)}"]
        for n, item in enumerate(itens, 1):
            data = f", {item['data'].astimezone():%d/%m}" if item["data"] else ""
            linhas.append(f"  [{n}] {item['titulo']} ({uma_linha(item['fonte'])}{data})")
            linhas.append(f"      Link: {item['link'] or '(sem link)'}")
            if item["resumo"]:
                linhas.append(f"      Resumo: {encurtar(item['resumo'])}")
        if restam:
            linhas.append(f"  Ainda não mostrados neste tema: {restam}")
        partes.append("\n".join(linhas))
    return "\n\n".join(partes)


def montar_fontes(config):
    linhas = []
    for tema in config["temas"]:
        linhas.append(f"TEMA: {uma_linha(tema['nome'])}")
        linhas += [f"  Fonte: {uma_linha(f['nome'])} ({f['url']})" for f in tema["fontes"]]
        palavras = ", ".join(uma_linha(p) for p in tema["palavras"])
        linhas.append(f"  Palavras: {palavras or '(sem filtro, mostra tudo)'}")
    linhas.append(
        f"Até {config['itens_por_tema']} itens por tema, dos últimos {config['dias']} dias."
    )
    return "\n".join(linhas)


def main():
    leitor = argparse.ArgumentParser(description="Notícias e temas da Cortana")
    leitor.add_argument("comando", choices=["novas", "ultimas", "fontes"])
    comando = leitor.parse_args().comando
    try:
        if comando == "ultimas":
            print(carregar_estado()["ultima"] or "Nenhuma leva foi mostrada ainda.")
            return
        config = carregar_temas()
        if comando == "fontes":
            print(montar_fontes(config))
            return
        estado = carregar_estado()
        agora = datetime.now(timezone.utc)
        grupos, falhas, tudo_falhou = buscar(config, estado, agora)
        if grupos:
            # Guarda antes de mostrar: se a resposta se perder, há o "ultimas".
            estado["ultima"] = (
                f"Leva de {agora.astimezone():%d/%m/%Y %H:%M}\n\n{montar_itens(grupos)}"
            )
        salvar_estado(estado)
        if grupos:
            print(estado["ultima"])
        elif not tudo_falhou:
            print("Nada de novo nas fontes que responderam.")
        if falhas:
            print("\nFONTES COM FALHA")
            for nome, motivo in falhas:
                print(f"  {uma_linha(nome)}: {uma_linha(motivo)}")
        if tudo_falhou:
            sys.exit("Nenhuma fonte respondeu. Não dá para saber se há novidades.")
    except ValueError as erro:
        sys.exit(str(erro))
    except OSError as erro:
        sys.exit(f"Não consegui ler ou gravar em {PASTA}: {erro.strerror}.")


if __name__ == "__main__":
    main()
