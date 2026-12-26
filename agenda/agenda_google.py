#!/usr/bin/env python3
"""Escrita na Google Agenda: cria, muda e exclui compromissos da agenda principal.

Uso:
  agenda_google.py entrar CHAVE.json [agenda] [gmail]   liga a conta (uma vez), pelo navegador
  agenda_google.py procurar DE ATE [TEXTO]              compromissos com o código de cada um (dd/mm/aaaa)
  agenda_google.py conferir MUDANCA                     mostra o que mudaria e prepara o pedido, sem gravar
  agenda_google.py fazer PEDIDO                         grava um pedido já preparado
"""

# Não usa IA. Quem pede a aprovação é o motor, entre "conferir" e "fazer". O pedido leva a
# versão do compromisso que foi mostrada: se ele mudou depois, o Google recusa.
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "correio"))
import correio  # a entrada na conta do Google é a mesma

ARQUIVO = Path(os.environ.get("CORTANA_AGENDA_GOOGLE") or Path.home() / ".config" / "cortana" / "agenda-google.json")
PERMISSAO = "https://www.googleapis.com/auth/calendar.events.owned"
API = "https://www.googleapis.com/calendar/v3/calendars/"
MINHA = "primary/events"
SEGUNDOS = 20
MAXIMO = 50  # compromissos mostrados em uma procura
DIAS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"]
SIGLAS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
CADA = {"dia": "DAILY", "semana": "WEEKLY", "mes": "MONTHLY", "ano": "YEARLY"}
CODIGO = re.compile(r"[A-Za-z0-9_-]{5,1024}")


# ---------- 1. A conversa com o Google ----------


def pedir(metodo, caminho, corpo=None, versao=None, ficha=None):
    cabecalhos = {"Authorization": f"Bearer {ficha or ficha_nova()}"}
    if corpo is not None:
        cabecalhos["Content-Type"] = "application/json"
    if versao:
        cabecalhos["If-Match"] = versao
    dados = None if corpo is None else json.dumps(corpo).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(API + caminho, dados, cabecalhos, method=metodo), timeout=SEGUNDOS) as resposta:
            return json.loads(resposta.read() or b"{}")
    except urllib.error.HTTPError as erro:
        texto = erro.read().decode("utf-8", "replace")
        if erro.code == 409 and metodo == "POST":
            return {}  # o código do compromisso é nosso: ele já tinha sido criado por este pedido
        if "accessNotConfigured" in texto or "SERVICE_DISABLED" in texto:
            motivo = "A API da Agenda ainda não está ativada no projeto do Google."
        elif erro.code in (404, 410):
            motivo = "Esse compromisso não existe mais."
        elif erro.code == 412:
            motivo = "O compromisso mudou depois que o pedido foi mostrado. Confira de novo."
        elif erro.code == 401:
            motivo = "A autorização da agenda foi cancelada. É preciso ligar a conta de novo."
        elif erro.code == 403:
            motivo = "O Google não deixa mudar este compromisso, ou o administrador da conta bloqueia o acesso."
        else:
            motivo = f"O Google recusou o pedido (código {erro.code})."
        raise ValueError(motivo) from None
    except (OSError, ValueError):
        raise ValueError("Não consegui falar com a Google Agenda." + ("" if metodo == "GET" else " Não sei se a mudança foi feita: confira antes de repetir.")) from None


def ficha_nova():
    if not ARQUIVO.exists():
        raise ValueError("A escrita na agenda ainda não foi ligada à Cortana.")
    try:
        chave = json.loads(ARQUIVO.read_text(encoding="utf-8"))
        return correio.pedir(correio.FICHAS, {**chave, "grant_type": "refresh_token"})["access_token"]
    except ValueError as erro:
        raise ValueError(str(erro).replace("do Gmail", "da agenda").replace("o Gmail", "o Google").replace("O Gmail", "O Google")) from None


def entrar(arquivo, quais):
    """Um login só. Se o Gmail também for autorizado, fica ligado, só para leitura."""
    chave, dadas = correio.autorizar(arquivo, [{"agenda": PERMISSAO, "gmail": correio.SO_LEITURA}[q] for q in quais])
    if PERMISSAO in dadas:
        correio.guardar(chave, ARQUIVO)
        print("\nAgenda ligada: a Cortana pode criar, mudar e excluir, sempre com a sua aprovação.")
    if correio.SO_LEITURA in dadas:
        correio.guardar(chave)
        print("\nGmail ligado, só para leitura.")
    if len(dadas) < len(quais):
        print("\nUma das permissões não foi marcada e ficou de fora.")


# ---------- 2. Ler ----------


def limpar(texto):
    return re.sub(r"\s+", " ", "".join(c if c.isprintable() else " " for c in str(texto))).strip()


def titulo(e):
    return limpar(e.get("summary", "")) or "(sem título)"


def livre(e):
    return e.get("transparency") == "transparent"


def momento(ponta, local):
    """Dia inteiro vira data; com hora, data e hora no fuso daqui."""
    if "date" in ponta:
        return date.fromisoformat(ponta["date"])
    return datetime.fromisoformat(ponta["dateTime"].replace("Z", "+00:00")).astimezone(local)


def recusado(e):
    return any(c.get("self") and c.get("responseStatus") == "declined" for c in e.get("attendees", []))


def instante(dia, local):
    return datetime.combine(dia, time(), local).isoformat() if not isinstance(dia, datetime) else dia.isoformat()


def listar(agenda, de, ate, local, busca=""):
    """Os compromissos entre os dois momentos, com cada repetição à parte."""
    ficha, eventos, pagina = ficha_nova(), [], None
    while True:
        campos = {"timeMin": instante(de, local), "timeMax": instante(ate, local), "singleEvents": "true", "orderBy": "startTime", "maxResults": 2500,
                  **({"q": busca} if busca else {}), **({"pageToken": pagina} if pagina else {})}
        lido = pedir("GET", f"{urllib.parse.quote(agenda, safe='')}/events?{urllib.parse.urlencode(campos)}", ficha=ficha)
        eventos += lido.get("items", [])
        pagina = lido.get("nextPageToken")
        if not pagina:
            break
    return [e for e in eventos if e.get("status") != "cancelled" and e.get("eventType") != "workingLocation" and "start" in e and not recusado(e)]


def por_extenso(inicio, fim):
    dia = lambda d: f"{DIAS[d.weekday()]} {d:%d/%m/%Y}"
    if not isinstance(inicio, datetime):
        ultimo = fim - timedelta(days=1)
        return f"{dia(inicio)}{f' a {dia(ultimo)}' if ultimo > inicio else ''}, dia inteiro"
    if inicio.date() == fim.date():
        return f"{dia(inicio)}, das {inicio:%H:%M} às {fim:%H:%M}"
    return f"{dia(inicio)} {inicio:%H:%M} até {dia(fim)} {fim:%H:%M}"


def pontas(e, local):
    return momento(e["start"], local), momento(e["end"], local)


def convidados(e):
    return sum(1 for c in e.get("attendees", []) if not c.get("self") and not c.get("resource"))


def meu(e):
    return not e.get("organizer") or e["organizer"].get("self", False)


def procurar(de, ate, busca, local):
    de, ate = ler_data(de)[0], ler_data(ate)[0]
    if not de <= ate <= de + timedelta(days=366):
        raise ValueError("O período precisa começar antes de terminar e ter até um ano.")
    achados = listar("primary", de, ate + timedelta(days=1), local, busca)
    for e in achados[:MAXIMO]:
        n = convidados(e)
        notas = [x for x in ("se repete" if "recurringEventId" in e else "", f"{n} convidado{'s' if n > 1 else ''}" if n else "",
                             "" if meu(e) else "organizado por outra pessoa", "livre" if livre(e) and "dateTime" in e["start"] else "") if x]
        lugar = limpar(e.get("location", ""))
        print(f"[{e['id']}] {por_extenso(*pontas(e, local))}: {titulo(e)}" + (f"  [{lugar}]" if lugar else "") + (f"  ({'; '.join(notas)})" if notas else ""))
    if not achados:
        print("Nenhum compromisso encontrado nesse período.")
    elif len(achados) > MAXIMO:
        print(f"Só os {MAXIMO} primeiros de {len(achados)} aparecem. Procure em um período menor.")


# ---------- 3. Preparar uma mudança ----------


def ler_data(texto):
    """"dd/mm/aaaa" ou "dd/mm/aaaa hh:mm" -> (data, com hora?)."""
    for formato, com_hora in (("%d/%m/%Y %H:%M", True), ("%d/%m/%Y", False)):
        try:
            lido = datetime.strptime(texto.strip(), formato)
            return (lido if com_hora else lido.date()), com_hora
        except ValueError:
            pass
    raise ValueError(f'"{limpar(texto)}" não é uma data válida. Use dd/mm/aaaa hh:mm, ou dd/mm/aaaa se for o dia inteiro.')


def ponta(quando, local):
    """O formato do Google. Os campos vazios trocam dia inteiro por hora, e o contrário."""
    if isinstance(quando, datetime):
        return {"dateTime": quando.replace(tzinfo=None).isoformat(), "timeZone": str(local), "date": None}
    return {"date": quando.isoformat(), "dateTime": None, "timeZone": None}


def periodo(m, local, antigo=None):
    """Início e fim novos. Ao mudar só o início, a duração fica; ao mudar só o fim, o início fica."""
    if "inicio" in m:
        inicio, com_hora = ler_data(m["inicio"])
        inicio = inicio.replace(tzinfo=local) if com_hora else inicio
    elif antigo:
        inicio, com_hora = antigo[0], isinstance(antigo[0], datetime)
    else:
        raise ValueError("Falta o início do compromisso.")
    if "fim" in m:
        fim, fim_com_hora = ler_data(m["fim"])
        if fim_com_hora != com_hora:
            raise ValueError("Informe a hora no início e no fim, ou em nenhum dos dois.")
        fim = fim.replace(tzinfo=local) if com_hora else fim + timedelta(days=1)
    elif antigo and isinstance(antigo[0], datetime) == com_hora:
        fim = inicio + (antigo[1] - antigo[0])
    else:
        raise ValueError("Falta o fim do compromisso.")
    if fim <= inicio:
        raise ValueError("O fim precisa ser depois do início.")
    if fim - inicio > timedelta(days=31):
        raise ValueError("O compromisso passa de 31 dias. Confira as datas.")
    return inicio, fim


def fim_da_regra(ultimo, com_hora, local):
    """O último dia de uma repetição, como o Google pede: em UTC quando há hora."""
    if not com_hora:
        return f"{ultimo:%Y%m%d}"
    return f"{datetime.combine(ultimo, time(23, 59, 59), local).astimezone(timezone.utc):%Y%m%dT%H%M%SZ}"


def regra(r, inicio, local):
    """A repetição, para o Google e por extenso."""
    if r.get("cada") not in CADA:
        raise ValueError("A repetição precisa ser por dia, semana, mes ou ano.")
    partes, texto = [f"FREQ={CADA[r['cada']]}"], {"dia": "todo dia", "semana": "toda semana", "mes": "todo mês", "ano": "todo ano"}[r["cada"]]
    if r.get("dias"):
        if r["cada"] != "semana" or any(d not in DIAS for d in r["dias"]):
            raise ValueError("Os dias da repetição só valem por semana: " + ", ".join(DIAS) + ".")
        numeros = sorted({DIAS.index(d) for d in r["dias"]})
        if inicio.weekday() not in numeros:
            raise ValueError(f"A repetição não inclui o dia do início, que é {DIAS[inicio.weekday()]}. Comece em um dos dias pedidos.")
        partes.append("BYDAY=" + ",".join(SIGLAS[n] for n in numeros))
        texto += ": " + ", ".join(DIAS[n] for n in numeros)
    if r.get("ate"):
        ultimo, com_hora = ler_data(r["ate"])
        primeiro = inicio.date() if isinstance(inicio, datetime) else inicio
        if com_hora or ultimo < primeiro:
            raise ValueError("O fim da repetição precisa ser um dia (dd/mm/aaaa) depois do início.")
        partes.append("UNTIL=" + fim_da_regra(ultimo, isinstance(inicio, datetime), local))
        texto += f", até {ultimo:%d/%m/%Y}"
    else:
        texto += ", sem data para acabar"
    return "RRULE:" + ";".join(partes), texto


def conflitos(inicio, fim, local, menos=()):
    linhas = []
    for e in listar("primary", inicio, fim, local):
        if e["id"] in menos or e.get("recurringEventId") in menos or livre(e):
            continue
        linhas.append(f"Conflito: {titulo(e)} ({por_extenso(*pontas(e, local))})")
    return linhas


def endereco(codigo, avisar=False):
    return f"{MINHA}/{urllib.parse.quote(codigo, safe='')}?sendUpdates={'all' if avisar else 'none'}"


def buscar(codigo):
    if not CODIGO.fullmatch(codigo or ""):
        raise ValueError("Falta o código do compromisso, que vem na procura.")
    e = pedir("GET", f"{MINHA}/{codigo}")
    if e.get("status") == "cancelled":
        raise ValueError("Esse compromisso não existe mais.")
    return e


def criar(m, local):
    nome = limpar(m.get("titulo", ""))
    if not nome:
        raise ValueError("O compromisso precisa de um título.")
    inicio, fim = periodo(m, local)
    corpo = {"id": uuid.uuid4().hex, "summary": nome, "start": ponta(inicio, local), "end": ponta(fim, local)}
    linhas = [nome, por_extenso(inicio, fim)]
    if limpar(m.get("local", "")):
        corpo["location"] = limpar(m["local"])
        linhas.append(f"Local: {corpo['location']}")
    if m.get("repete"):
        linha, texto = regra(m["repete"], inicio, local)
        corpo["recurrence"] = [linha]
        linhas.append(f"Repete {texto}")
    if (inicio if isinstance(inicio, datetime) else datetime.combine(inicio, time(23, 59), local)) < datetime.now(local):
        linhas.append("Atenção: essa data já passou")
    linhas += conflitos(inicio, fim, local)
    return {"texto": "\n".join(linhas), "metodo": "POST", "caminho": f"{MINHA}?sendUpdates=none", "corpo": corpo}


def alcance_de(m, e):
    alcance = m.get("alcance", "")
    if "recurringEventId" not in e:
        if "recurrence" in e:
            raise ValueError("Use o código de uma das repetições, que vem na procura.")
        return "esta"
    if alcance not in ("esta", "seguintes", "todas"):
        raise ValueError(f'"{titulo(e)}" se repete. Pergunte se é só esta vez, desta em diante ou todas, e mande o alcance.')
    return alcance


def mudar(m, local):
    e = buscar(m.get("codigo"))
    alcance, antigo = alcance_de(m, e), pontas(e, local)
    if not meu(e) and not e.get("guestsCanModify"):
        raise ValueError(f'"{titulo(e)}" foi organizado por outra pessoa, e só ela pode mudar.')
    if alcance == "seguintes":
        raise ValueError("Não sei mudar desta em diante. Dá para mudar só esta ou todas, ou excluir desta em diante e criar outra.")
    if m.get("repete"):
        raise ValueError("Não sei mudar a repetição. Dá para excluir e criar de novo.")
    alvo = buscar(e["recurringEventId"]) if alcance == "todas" else e
    corpo, linhas = {}, []
    if limpar(m.get("titulo", "")) and limpar(m["titulo"]) != titulo(alvo):
        corpo["summary"] = limpar(m["titulo"])
        linhas.append(f"Título novo: {corpo['summary']}")
    if "local" in m and limpar(m["local"]) != limpar(alvo.get("location", "")):
        corpo["location"] = limpar(m["local"])
        linhas.append(f"Local: {corpo['location'] or '(nenhum)'}")
    if "inicio" in m or "fim" in m:
        novo = periodo(m, local, antigo)
        if novo != antigo:
            linhas.append(f"Passa para: {por_extenso(*novo)}")
            linhas += conflitos(*novo, local, menos={e["id"], alvo["id"]})
            if alcance == "todas":
                # A série guarda a data da primeira vez: só a hora pode andar.
                if not isinstance(antigo[0], datetime) or not isinstance(novo[0], datetime) or novo[0].date() != antigo[0].date():
                    raise ValueError("Em todas as repetições, só sei mudar a hora, não o dia. Dá para excluir e criar de novo.")
                primeiro = pontas(alvo, local)[0]
                comeca = datetime.combine(primeiro.date(), novo[0].time(), local)
                novo = comeca, comeca + (novo[1] - novo[0])
                linhas.append("Conferi conflitos só nesta data")
            corpo["start"], corpo["end"] = ponta(novo[0], local), ponta(novo[1], local)
    if not corpo:
        raise ValueError(f'"{titulo(e)}" já está assim. Nada a mudar.')
    vale = {"esta": "Só esta vez" if "recurringEventId" in e else "", "todas": "Todas as repetições, também as que já passaram"}[alcance]
    return {"texto": "\n".join([titulo(e), f"Hoje está: {por_extenso(*antigo)}", *linhas, *filter(None, [vale]), *aviso_de(e)]),
            "metodo": "PATCH", "caminho": endereco(alvo["id"], bool(aviso_de(e))), "corpo": corpo, "versao": alvo["etag"]}


def aviso_de(e):
    n = convidados(e)
    return [f"O Google avisa por e-mail {n} convidado{'s' if n > 1 else ''}"] if n and meu(e) else []


def excluir(m, local):
    e = buscar(m.get("codigo"))
    alcance = alcance_de(m, e)
    linhas = [titulo(e), por_extenso(*pontas(e, local))]
    alvo, pedido = e, {"metodo": "DELETE"}
    if alcance != "esta":
        alvo = buscar(e["recurringEventId"])
        original = momento(e.get("originalStartTime", e["start"]), local)
        if alcance == "seguintes" and original > pontas(alvo, local)[0]:
            if not meu(e):
                raise ValueError("Essa série foi organizada por outra pessoa. Dá para tirar só esta vez ou todas.")
            # O que passou fica: a série só ganha um último dia.
            com_hora = isinstance(original, datetime)
            fim = f"{(original - timedelta(seconds=1)).astimezone(timezone.utc):%Y%m%dT%H%M%SZ}" if com_hora else f"{original - timedelta(days=1):%Y%m%d}"
            corta = lambda r: re.sub(r";?(UNTIL|COUNT)=[^;]*", "", r).replace(":;", ":") + f";UNTIL={fim}" if r.startswith("RRULE") else r
            pedido = {"metodo": "PATCH", "corpo": {"recurrence": [corta(r) for r in alvo["recurrence"]]}}
        linhas.append("Desta em diante; as anteriores ficam" if "corpo" in pedido else "Todas as repetições, também as que já passaram")
    elif "recurringEventId" in e:
        linhas.append("Só esta vez")
    if not meu(e):
        linhas.append("Sai só da sua agenda; quem organizou pode ver que você não vai")
    linhas += aviso_de(e)
    return {"texto": "\n".join(linhas), **pedido, "caminho": endereco(alvo["id"], bool(aviso_de(e))), "versao": alvo["etag"]}


# ---------- 4. Os comandos ----------


def conferir(texto, local):
    m = json.loads(texto)
    m = {k: v for k, v in m.items() if v is not None}
    print(json.dumps({"criar": criar, "mudar": mudar, "excluir": excluir}[m["acao"]](m, local), ensure_ascii=False))


def fazer(texto):
    p = json.loads(texto)
    if p["metodo"] not in ("POST", "PATCH", "DELETE") or not p["caminho"].startswith(MINHA):
        raise ValueError("Pedido inválido.")
    pedir(p["metodo"], p["caminho"], p.get("corpo"), p.get("versao"))
    print({"POST": "CRIADO", "PATCH": "MUDADO", "DELETE": "EXCLUÍDO"}[p["metodo"]] + " na Google Agenda: " + limpar(p.get("texto", "").replace("\n", "; ")))


def main():
    from agenda import fuso_daqui  # no começo, um importaria o outro sem fim

    leitor = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    comandos = leitor.add_subparsers(dest="comando", required=True)
    c = comandos.add_parser("entrar")
    c.add_argument("arquivo")
    c.add_argument("quais", nargs="*", default=["agenda", "gmail"])
    c = comandos.add_parser("procurar")
    c.add_argument("de")
    c.add_argument("ate")
    c.add_argument("busca", nargs="?", default="")
    comandos.add_parser("conferir").add_argument("mudanca")
    comandos.add_parser("fazer").add_argument("pedido")
    a = leitor.parse_args()
    try:
        if a.comando == "entrar":
            if not set(a.quais) <= {"agenda", "gmail"}:
                raise ValueError("Escolha agenda, gmail ou os dois.")
            entrar(a.arquivo, a.quais)
        elif a.comando == "procurar":
            procurar(a.de, a.ate, a.busca, fuso_daqui())
        elif a.comando == "conferir":
            conferir(a.mudanca, fuso_daqui())
        else:
            fazer(a.pedido)
    except ValueError as erro:
        sys.exit(str(erro))


if __name__ == "__main__":
    main()
