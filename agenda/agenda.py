#!/usr/bin/env python3
"""Agenda do Cortana: mostra os compromissos da Google Agenda. Só lê.

Uso:
  agenda.py configurar     guarda o endereço secreto da sua agenda (uma vez)
  agenda.py hoje
  agenda.py amanha
  agenda.py semana         hoje e os próximos 6 dias
  agenda.py mes            hoje e os próximos 30 dias

Com --json no fim, a mesma leitura sai pronta para outro programa.
"""

# Não usa IA. Baixa um arquivo de calendário (formato iCal) e organiza o texto.
import argparse
import getpass  # pede um texto sem mostrá-lo na tela
import json
import os
import re
import sys
import urllib.parse
import urllib.request  # baixa páginas da internet
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo  # fusos horários

from dateutil.rrule import rrulestr  # calcula compromissos que se repetem

# O endereço secreto fica FORA do projeto, para nunca ser copiado junto com ele.
ARQUIVO = Path(
    os.environ.get("CORTANA_AGENDA") or Path.home() / ".config" / "cortana" / "agenda.url"
)
LIMITE = 20 * 1024 * 1024  # tamanho máximo que aceitamos baixar
DIAS = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"]
QUANTOS_DIAS = {"hoje": 1, "amanha": 1, "semana": 7, "mes": 31}
CAMPOS = ("dia", "inicio", "fim", "titulo", "lugar", "livre")


# ---------- 1. O endereço secreto ----------


def endereco_valido(url):
    """Só aceita o endereço iCal secreto da própria Google Agenda."""
    return bool(re.fullmatch(r"https://calendar\.google\.com/calendar/ical/[^/\s]+/private-[^/\s]+/basic\.ics", url))


def dono(url):
    """O e-mail de quem é a agenda, que faz parte do endereço. Nunca é mostrado."""
    return urllib.parse.unquote(url.split("/")[5]).lower()


def guardar(enderecos):
    """Grava em um arquivo que só o seu usuário consegue abrir."""
    ARQUIVO.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    descritor = os.open(ARQUIVO, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descritor, "w") as arquivo:
        arquivo.write("\n".join(enderecos) + "\n")
    ARQUIVO.chmod(0o600)


def configurar():
    print("Cole o endereço secreto em formato iCal. Nada aparece enquanto você cola.")
    print("Para juntar mais de uma agenda, cole uma por vez. Enter vazio termina.")
    enderecos = []
    while True:
        url = getpass.getpass(f"Endereço {len(enderecos) + 1}: ").strip()
        if not url:
            break
        if endereco_valido(url):
            enderecos.append(url)
            print("  recebido")
        elif url.endswith("/public/basic.ics"):
            print("  esse é o endereço PÚBLICO. Procure o campo \"Endereço secreto no formato iCal\",")
            print("  que tem a palavra \"private\" no meio.")
        else:
            print("  isso não parece o endereço iCal da Google Agenda (termina em .ics)")
    if not enderecos:
        sys.exit("Nada foi guardado.")
    guardar(enderecos)
    print(f"Guardado em {ARQUIVO}. Teste com: python3 agenda.py semana")


def baixar(url):
    # As mensagens de erro nunca repetem o endereço, porque ele é um segredo.
    try:
        with urllib.request.urlopen(url, timeout=20) as resposta:
            if not resposta.geturl().startswith("https://calendar.google.com/"):
                raise ValueError("o Google redirecionou para outro site")
            dados = resposta.read(LIMITE + 1)
    except urllib.error.HTTPError as erro:
        raise ValueError(
            f"o Google respondeu com o erro {erro.code}. "
            "Se o endereço foi trocado, rode: python3 agenda.py configurar"
        ) from None
    except OSError:
        raise ValueError("não consegui acessar o Google. Verifique a internet.") from None
    if len(dados) > LIMITE:
        raise ValueError("a agenda é grande demais")
    texto = dados.decode("utf-8", errors="replace")
    if "BEGIN:VCALENDAR" not in texto:
        raise ValueError("a resposta não é um calendário")
    return texto


# ---------- 2. Ler o formato iCal ----------


def ler_eventos(texto):
    """Devolve um dicionário de propriedades para cada compromisso do arquivo."""
    # Linhas longas vêm quebradas: a continuação começa com um espaço.
    linhas = re.sub(r"\r?\n[ \t]", "", texto).splitlines()
    eventos, pilha, atual = [], [], None
    for linha in linhas:
        # NOME;PARAMETRO=x:VALOR (dois-pontos entre aspas não separam)
        partes = re.match(r'^([^:;]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*))*):(.*)$', linha)
        if not partes:
            continue
        nome, parametros, valor = partes[1].upper(), partes[2], partes[3]
        if nome == "BEGIN":
            pilha.append(valor)
            if valor == "VEVENT":
                atual = {}
        elif nome == "END":
            if valor == "VEVENT" and atual is not None:
                eventos.append(atual)
                atual = None
            if pilha:
                pilha.pop()
        elif atual is not None and pilha[-1] == "VEVENT":  # ignora os alarmes
            fuso = re.search(r'TZID="?([^;:"]+)', parametros)
            atual.setdefault(nome, []).append((valor, fuso[1] if fuso else None))
            if nome == "ATTENDEE" and re.search(r";PARTSTAT=DECLINED(;|$)", parametros, re.I):
                atual.setdefault("RECUSADO POR", []).append(valor.lower().removeprefix("mailto:"))
    return eventos


def momento(valor, fuso, padrao):
    """Converte "20261219" em data, ou "20261219T130000Z" em data e hora."""
    if len(valor) == 8:  # dia inteiro
        return datetime.strptime(valor, "%Y%m%d").date()
    hora = datetime.strptime(valor.rstrip("Z"), "%Y%m%dT%H%M%S")
    if valor.endswith("Z"):
        return hora.replace(tzinfo=timezone.utc)
    try:
        return hora.replace(tzinfo=ZoneInfo(fuso) if fuso else padrao)
    except (KeyError, ValueError):  # fuso desconhecido
        return hora.replace(tzinfo=padrao)


def campo(evento, nome):
    """O texto de um campo, sem as barras de escape nem caracteres de controle."""
    bruto = evento.get(nome, [("", None)])[0][0]
    texto = re.sub(r"\\(.)", lambda m: " " if m[1] in "nN" else m[1], bruto)
    return "".join(c for c in texto if c.isprintable()).strip()


def inicio_e_duracao(evento, padrao):
    inicio = momento(*evento["DTSTART"][0], padrao)
    if "DTEND" in evento:
        return inicio, momento(*evento["DTEND"][0], padrao) - inicio
    duracao = re.fullmatch(
        r"P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?",
        evento.get("DURATION", [("", None)])[0][0],
    )
    if duracao:
        s, d, h, m, seg = (int(x or 0) for x in duracao.groups())
        return inicio, timedelta(weeks=s, days=d, hours=h, minutes=m, seconds=seg)
    return inicio, timedelta(days=0 if isinstance(inicio, datetime) else 1)


# ---------- 3. Compromissos que se repetem ----------


def repeticoes(evento, inicio, padrao, de, ate):
    """Os inícios de um compromisso repetido que podem cair entre "de" e "ate"."""
    com_hora = isinstance(inicio, datetime)
    fuso = inicio.tzinfo if com_hora else None
    # A conta é feita no "horário do relógio" do evento: a reunião das 9h
    # continua às 9h mesmo que o fuso mude por horário de verão.
    primeiro = inicio.replace(tzinfo=None) if com_hora else datetime.combine(inicio, time())

    def fim_da_regra(achado):
        fim = momento(achado[1], None, fuso or padrao)
        if isinstance(fim, datetime):
            fim = fim.astimezone(fuso or padrao).replace(tzinfo=None)
        else:
            fim = datetime.combine(fim, time(23, 59, 59))
        return f"UNTIL={fim:%Y%m%dT%H%M%S}"

    regra = re.sub(r"UNTIL=([0-9TZ]+)", fim_da_regra, evento["RRULE"][0][0])
    for quando in rrulestr(regra, dtstart=primeiro).between(de, ate, inc=True):
        yield quando.replace(tzinfo=fuso) if com_hora else quando.date()


def chave(quando):
    """Permite comparar o mesmo instante escrito em fusos diferentes."""
    return quando.astimezone(timezone.utc) if isinstance(quando, datetime) else quando


def ler_na_hora(agenda, primeiro_dia, dias, local):
    """Pela permissão de escrita (agenda_google.py), o que acabou de mudar já aparece.
    None se ela não existe ou falhou: aí vale o endereço secreto, que demora a mudar."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import agenda_google

    if not agenda_google.ARQUIVO.exists():
        return None
    try:
        eventos = agenda_google.listar(agenda, primeiro_dia, primeiro_dia + timedelta(days=dias), local)
    except ValueError:
        return None
    ultimo_dia, achados = primeiro_dia + timedelta(days=dias - 1), []
    for e in eventos:
        inicio, fim = agenda_google.momento(e["start"], local), agenda_google.momento(e["end"], local)
        achados += por_dia(inicio, fim - inicio, local, primeiro_dia, ultimo_dia, agenda_google.titulo(e),
                           agenda_google.limpar(e.get("location", "")), agenda_google.livre(e))
    return achados


def compromissos(texto, primeiro_dia, dias, local, de_quem=""):
    """Lista (dia, hora de início ou None, hora de fim ou None, título, lugar, livre).

    "livre" é o que a Google Agenda marca como livre: está lá, mas não ocupa o
    horário. O que você recusou fica de fora, como o que foi cancelado.
    """
    eventos = [e for e in ler_eventos(texto) if "DTSTART" in e]
    # Uma ocorrência remarcada vem como um evento à parte, com RECURRENCE-ID.
    trocadas = {
        (campo(e, "UID"), chave(momento(*e["RECURRENCE-ID"][0], local)))
        for e in eventos
        if "RECURRENCE-ID" in e
    }
    ultimo_dia = primeiro_dia + timedelta(days=dias - 1)
    achados = []
    for evento in eventos:
        try:
            inicio, duracao = inicio_e_duracao(evento, local)
            if "RRULE" in evento and "RECURRENCE-ID" not in evento:
                fora = {
                    chave(momento(v, fuso, local))
                    for valores, fuso in evento.get("EXDATE", [])
                    for v in valores.split(",")
                }
                margem = duracao + timedelta(days=2)
                de = datetime.combine(primeiro_dia, time()) - margem
                ate = datetime.combine(ultimo_dia, time()) + timedelta(days=3)
                inicios = [
                    i
                    for i in repeticoes(evento, inicio, local, de, ate)
                    if chave(i) not in fora
                    and (campo(evento, "UID"), chave(i)) not in trocadas
                ]
            else:
                inicios = [inicio]
        except (ValueError, TypeError):
            print("Aviso: pulei um compromisso que não consegui entender.", file=sys.stderr)
            continue
        if campo(evento, "STATUS") == "CANCELLED" or de_quem in evento.get("RECUSADO POR", []):
            continue
        # Na Google Agenda, o dia inteiro nasce livre, e o que tem hora, ocupado.
        padrao = "OPAQUE" if isinstance(inicio, datetime) else "TRANSPARENT"
        livre = (campo(evento, "TRANSP") or padrao) == "TRANSPARENT"
        for i in inicios:
            achados += por_dia(i, duracao, local, primeiro_dia, ultimo_dia,
                               campo(evento, "SUMMARY") or "(sem título)", campo(evento, "LOCATION"), livre)
    return juntar(achados)


def juntar(achados):
    """Dia inteiro primeiro, depois por horário. O mesmo convite em duas agendas
    aparece uma vez, e basta estar ocupado em uma delas."""
    unicos = {}
    for *resto, livre in achados:
        unicos[tuple(resto)] = livre and unicos.get(tuple(resto), True)
    return sorted(((*a, livre) for a, livre in unicos.items()), key=lambda a: (a[0], a[1] or "", a[3]))


def por_dia(inicio, duracao, local, primeiro_dia, ultimo_dia, titulo, lugar, livre):
    """Reparte um compromisso pelos dias pedidos em que ele acontece."""
    if isinstance(inicio, datetime):
        comeca, termina = inicio.astimezone(local), (inicio + duracao).astimezone(local)
        # Terminar à meia-noite não conta como estar no dia seguinte.
        fim = (termina - timedelta(seconds=1)).date() if duracao else comeca.date()
        dia = comeca.date()
    else:
        dia, fim = inicio, inicio + max(duracao, timedelta(days=1)) - timedelta(days=1)
    dia = max(dia, primeiro_dia)
    while dia <= min(fim, ultimo_dia):
        if isinstance(inicio, datetime):
            de = f"{comeca:%H:%M}" if dia == comeca.date() else "00:00"
            ate = f"{termina:%H:%M}" if dia == termina.date() else "24:00"
            yield (dia, de, ate, titulo, lugar, livre)
        else:
            yield (dia, None, None, titulo, lugar, livre)
        dia += timedelta(days=1)


# ---------- 4. Mostrar ----------


def montar_texto(achados, primeiro_dia, dias, hoje):
    partes = []
    for n in range(dias):
        dia = primeiro_dia + timedelta(days=n)
        do_dia = [a for a in achados if a[0] == dia]
        if not do_dia:
            continue
        marca = {0: " (hoje)", 1: " (amanhã)"}.get((dia - hoje).days, "")
        linhas = [f"{DIAS[dia.weekday()]} {dia:%d/%m}{marca}"]
        for _, de, ate, titulo, lugar, livre in do_dia:
            horario = "dia todo" if de is None else de if de == ate else f"{de}-{ate}"
            # Só ganha a nota o que foge do comum: hora livre ou dia inteiro ocupado.
            nota = "" if livre == (de is None) else "  (livre)" if livre else "  (ocupado)"
            linhas.append(f"  {horario:<11}  {titulo}" + (f"  [{lugar}]" if lugar else "") + nota)
        partes.append("\n".join(linhas))
    return "\n\n".join(partes) or "Nenhum compromisso nesse período."


def fuso_daqui():
    try:
        return ZoneInfo(os.environ.get("TZ") or os.path.realpath("/etc/localtime").split("zoneinfo/")[1])
    except (IndexError, KeyError, ValueError):
        return datetime.now().astimezone().tzinfo


def main():
    leitor = argparse.ArgumentParser(description="Agenda do Cortana (só leitura)")
    leitor.add_argument("comando", choices=["configurar", *QUANTOS_DIAS])
    leitor.add_argument("--json", action="store_true", help="para outro programa ler")
    pedido = leitor.parse_args()
    comando = pedido.comando
    if comando == "configurar":
        return configurar()

    if not ARQUIVO.exists():
        sys.exit("A agenda ainda não foi configurada. Rode: python3 agenda.py configurar")
    hoje = date.today()
    primeiro = hoje + timedelta(days=1) if comando == "amanha" else hoje
    dias = QUANTOS_DIAS[comando]
    local = fuso_daqui()
    try:
        achados = []
        for url in ARQUIVO.read_text().split():
            if not endereco_valido(url):
                raise ValueError("o endereço guardado é inválido")
            na_hora = ler_na_hora(dono(url), primeiro, dias, local)
            achados += compromissos(baixar(url), primeiro, dias, local, dono(url)) if na_hora is None else na_hora
    except ValueError as erro:
        sys.exit(f"Não deu para ler a agenda: {erro}")
    achados = juntar(achados)
    if pedido.json:
        return print(json.dumps([dict(zip(CAMPOS, (str(dia), *resto))) for dia, *resto in achados],
                                ensure_ascii=False))
    if comando == "mes":
        # O período passa de um mês para outro, e às vezes de um ano para outro.
        print(f"Período: {primeiro:%d/%m/%Y} a {primeiro + timedelta(days=dias - 1):%d/%m/%Y}\n")
    print(montar_texto(achados, primeiro, dias, hoje))


if __name__ == "__main__":
    main()
