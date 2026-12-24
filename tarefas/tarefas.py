#!/usr/bin/env python3
"""Lista de tarefas do Cortana.

Uso:
  tarefas.py adicionar "Entregar relatório" --prazo sexta
  tarefas.py listar
  tarefas.py concluir 1
  tarefas.py reabrir 1
  tarefas.py editar 1 --prazo amanhã --descricao "Entregar o relatório final"
  tarefas.py apagar 1
  tarefas.py adicionar "Estudar controle" --repete "seg, qua e sex"
  tarefas.py concluidas --dias 7
  tarefas.py lembrar 1 "sexta 14:30"
  tarefas.py adicionar "Ligar para a oficina" --lembrete "amanhã 9h"
  tarefas.py adiar 1 10            (10 minutos)
  tarefas.py tirar-lembrete 1
  tarefas.py lembretes             (ou só os de hoje: lembretes --hoje)

Para os programas que usam a lista (ver LEIA-ME.md):
  tarefas.py json
  tarefas.py --conferir editar 1 --prazo sexta     (só mostra o que mudaria)
  tarefas.py vencidos
  tarefas.py avisado 1 2026-12-25T14:30

Prazos aceitos: hoje, amanhã, um dia da semana, 25/12 ou 25/12/2026.
Lembretes: o mesmo, seguido da hora (14:30, 14h ou 14h30).
Repetição: todo dia, dias úteis, toda semana, todo mês, dias como "seg, qua e
sex", ou não, para parar de repetir.
"""

# "import" traz ferramentas prontas que já vêm com o Python.
import argparse  # entende o que você digita depois do nome do script
import calendar  # sabe quantos dias tem cada mês
import fcntl  # tranca um arquivo enquanto ele é mudado (só Linux)
import json  # grava e lê dados em um arquivo de texto
import os
import re  # procura um formato dentro de um texto
import sys
import unicodedata  # diz de que tipo é cada caractere
from contextlib import contextmanager
from datetime import date, datetime, timedelta  # faz contas com datas
from pathlib import Path  # representa caminhos de arquivos

# Onde as tarefas ficam guardadas. Os testes usam CORTANA_TAREFAS para
# apontar para outro arquivo e não mexer nas tarefas de verdade.
ARQUIVO = Path(
    os.environ.get("CORTANA_TAREFAS")
    or Path(__file__).resolve().parent / "dados" / "tarefas.json"
)

# Para o Python, segunda-feira é 0 e domingo é 6: a mesma ordem desta lista.
DIAS = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"]
COM_ACENTO = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]


# ---------- 1. Ler e gravar o arquivo ----------


def carregar():
    """Lê as tarefas do arquivo. Se ele ainda não existe, a lista é vazia."""
    dados = json.loads(ARQUIVO.read_text(encoding="utf-8")) if ARQUIVO.exists() else []
    if isinstance(dados, list):  # como o arquivo era no começo
        # "proximo" é o próximo número: assim, o de uma tarefa apagada não volta.
        dados = {"proximo": maior_numero(dados) + 1, "tarefas": dados}
    return dados


def maior_numero(tarefas):
    return max((t["numero"] for t in tarefas), default=0)


def salvar(dados):
    gravar_json(ARQUIVO, dados)


def gravar_json(arquivo, dados):
    """Grava em um arquivo temporário e só então troca pelo verdadeiro.

    Assim, se algo falhar no meio, a lista antiga continua inteira.
    """
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    temporario = arquivo.with_suffix(".tmp")
    texto = json.dumps(dados, ensure_ascii=False, indent=2)
    temporario.write_text(texto, encoding="utf-8")
    temporario.replace(arquivo)


@contextmanager
def trancado(arquivo):
    """Faz quem chegar depois esperar, do ler até o gravar.

    Sem isso, duas mudanças ao mesmo tempo (a conversa e um aviso, por exemplo)
    poderiam apagar uma à outra. A tranca se abre sozinha se o programa cair.
    """
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    with open(arquivo.with_suffix(".lock"), "w") as tranca:
        fcntl.flock(tranca, fcntl.LOCK_EX)
        yield


# ---------- 2. Entender o prazo ----------


def entender_prazo(texto, hoje):
    """Transforma "sexta" ou "25/12" em uma data."""
    limpo = texto.strip().lower().removesuffix("-feira")
    limpo = limpo.replace("ã", "a").replace("ç", "c").replace("á", "a")

    if limpo == "hoje":
        return hoje
    if limpo == "amanha":
        return hoje + timedelta(days=1)
    if limpo in DIAS:
        # Próxima vez que esse dia acontece. Se for o dia de hoje,
        # entende como o da semana que vem (para hoje, existe "hoje").
        faltam = (DIAS.index(limpo) - hoje.weekday()) % 7 or 7
        return hoje + timedelta(days=faltam)

    try:
        partes = [int(parte) for parte in limpo.split("/")]
        if len(partes) == 3:
            dia, mes, ano = partes
            if ano < 100:  # "26" quer dizer 2026
                ano += 2000
            return date(ano, mes, dia)
        dia, mes = partes
        prazo = date(hoje.year, mes, dia)
        # 10/01 digitado em dezembro é o janeiro que vem.
        return prazo if prazo >= hoje else date(hoje.year + 1, mes, dia)
    except ValueError:
        raise ValueError(
            f'Não entendi o prazo "{texto}". '
            "Use hoje, amanhã, sexta, 25/12 ou 25/12/2026."
        ) from None


def entender_momento(texto, agora):
    """Transforma "sexta 14:30" em data e hora. A hora é obrigatória."""
    achado = re.fullmatch(
        r"(.+?)\s+(?:[àa]s\s+)?(\d{1,2})(?::(\d{2})|h(\d{2})?)", texto.strip().lower()
    )
    if not achado:
        raise ValueError(
            f'Não entendi o lembrete "{texto}". '
            "Use o dia e a hora: amanhã 9h, sexta 14:30 ou 25/12/2026 14:30."
        )
    dia, hora, minutos, minutos_h = achado.groups()
    data = entender_prazo(dia, agora.date())
    try:
        momento = datetime(
            data.year, data.month, data.day, int(hora), int(minutos or minutos_h or 0)
        )
    except ValueError:
        raise ValueError(f'A hora de "{texto}" não existe.') from None
    if momento <= agora:
        raise ValueError(f"{mostrar_momento(momento)} já passou.")
    return momento


def mostrar_momento(momento):
    return f"{DIAS[momento.weekday()][:3]} {momento:%d/%m/%Y %H:%M}"


def mostrar_dia(dia):
    return f"{DIAS[dia.weekday()][:3]} {dia:%d/%m/%Y}"


# ---------- 3. Tarefas que se repetem ----------
#
# "repete" guarda os dias da semana ({"dias": [0, 2, 4]}) ou o dia do mês
# ({"dia_do_mes": 31}). O prazo é sempre a vez atual: concluir guarda essa vez em
# "feitas" e leva a tarefa para a próxima.


def entender_repeticao(texto, inicio):
    """Transforma "todo dia" ou "seg, qua e sex" nos dias em que a tarefa cai."""
    letras = unicodedata.normalize("NFD", texto.lower())
    limpo = "".join(c for c in letras if not unicodedata.combining(c)).strip()
    if limpo == "todo mes":
        return {"dia_do_mes": inicio.day}
    if limpo in ("todo dia", "dias uteis", "toda semana"):
        dias = {"todo dia": range(7), "dias uteis": range(5)}
        return {"dias": list(dias.get(limpo, [inicio.weekday()]))}
    # As três primeiras letras bastam: seg, segunda e segunda-feira são o mesmo dia.
    nomes = {nome[:3] for nome in re.split(r"[\s,]+", limpo) if nome not in ("", "e")}
    dias = [i for i, dia in enumerate(DIAS) if dia[:3] in nomes]
    if not nomes or len(dias) < len(nomes):
        raise ValueError(
            f'Não entendi a repetição "{texto}". Use todo dia, dias úteis, '
            'toda semana, todo mês ou dias como "seg, qua e sex".'
        )
    return {"dias": dias}


def mostrar_repeticao(repete):
    if "dia_do_mes" in repete:
        return f'todo mês, dia {repete["dia_do_mes"]}'
    dias = repete["dias"]
    if len(dias) == 7:
        return "todo dia"
    if dias == [0, 1, 2, 3, 4]:
        return "dias úteis"
    if len(dias) == 1:
        return f'{"todo" if dias[0] > 4 else "toda"} {COM_ACENTO[dias[0]]}'
    nomes = [COM_ACENTO[dia][:3] for dia in dias]
    return f'{", ".join(nomes[:-1])} e {nomes[-1]}'


def cai(repete, dia):
    """A tarefa acontece nesse dia?"""
    if "dia_do_mes" in repete:
        # Dia 31 em mês curto vira o último dia do mês.
        ultimo = calendar.monthrange(dia.year, dia.month)[1]
        return dia.day == min(repete["dia_do_mes"], ultimo)
    return dia.weekday() in repete["dias"]


def achar_vez(repete, dia, passo=1):
    """O primeiro dia em que ela cai, a partir deste. Com passo -1, para trás."""
    for _ in range(32):  # o maior intervalo é de um mês
        if cai(repete, dia):
            return dia
        dia += timedelta(days=passo)
    raise ValueError("Essa repetição não cai em nenhum dia.")


def levar_para(tarefa, dia):
    """Muda o dia da tarefa. O lembrete anda junto, na mesma hora."""
    if tarefa["prazo"] and tarefa.get("lembrete"):
        andou = dia - date.fromisoformat(tarefa["prazo"])
        novo = datetime.fromisoformat(tarefa["lembrete"]) + andou
        tarefa["lembrete"] = novo.isoformat(timespec="minutes")
    tarefa["prazo"] = dia.isoformat()


def repetir(tarefa, texto, hoje):
    """Liga ou troca a repetição. A primeira vez é o prazo ou, sem ele, hoje."""
    inicio = date.fromisoformat(tarefa["prazo"]) if tarefa["prazo"] else hoje
    repete = entender_repeticao(texto, inicio)
    levar_para(tarefa, achar_vez(repete, max(inicio, hoje)))
    desde = tarefa.get("repete", {}).get("desde", tarefa["prazo"])
    tarefa["repete"] = {**repete, "desde": desde}


def pular_perdidas(tarefas, hoje):
    """Uma vez que passou em branco some: ninguém deve estudar em dobro hoje."""
    for tarefa in tarefas:
        if tarefa.get("repete") and tarefa["prazo"] < hoje.isoformat():
            recente = achar_vez(tarefa["repete"], hoje, passo=-1)
            levar_para(tarefa, max(recente, date.fromisoformat(tarefa["prazo"])))


def feita_hoje(tarefa, hoje):
    """Diz se uma tarefa que se repete já foi feita hoje e espera a próxima vez."""
    feitas = tarefa.get("feitas")
    hoje = hoje.isoformat()
    return bool(feitas) and feitas[-1]["em"] == hoje and tarefa["prazo"] > hoje


def marcar_vez(tarefa, concluida, agora):
    """Conclui ou reabre uma vez só, sem encerrar a tarefa."""
    hoje = agora.date()
    if concluida and not feita_hoje(tarefa, hoje):
        feitas = tarefa.setdefault("feitas", [])
        feitas.append({"prazo": tarefa["prazo"], "em": hoje.isoformat()})
        del feitas[:-400]  # pouco mais de um ano
        depois = max(date.fromisoformat(tarefa["prazo"]), hoje) + timedelta(days=1)
        levar_para(tarefa, achar_vez(tarefa["repete"], depois))
    elif not concluida and tarefa.get("feitas"):
        levar_para(tarefa, date.fromisoformat(tarefa["feitas"].pop()["prazo"]))
        silenciar(tarefa, agora)
    return tarefa


def ultimas_vezes(tarefa, hoje):
    """As últimas 7 vezes, da mais antiga à mais nova, e se cada uma foi feita."""
    feitas = {f["prazo"] for f in tarefa.get("feitas", [])}
    vezes, dia = [], hoje
    while len(vezes) < 7 and dia.isoformat() >= tarefa["repete"]["desde"]:
        if cai(tarefa["repete"], dia):
            vezes.insert(0, {"dia": dia.isoformat(), "feita": dia.isoformat() in feitas})
        dia -= timedelta(days=1)
    return vezes


# ---------- 4. As ações ----------


def em_uma_linha(texto):
    """Troca quebras de linha e caracteres de controle por espaço.

    Sem isso, uma descrição poderia imitar um grupo (como "ATRASADAS") na lista.
    "Cc" são os caracteres de controle (Enter, tab...). "Zl" e "Zp" são os
    separadores de linha e de parágrafo do Unicode.
    """
    return "".join(
        " " if unicodedata.category(c) in ("Cc", "Zl", "Zp") else c for c in texto
    )


def conferir_descricao(descricao):
    descricao = em_uma_linha(descricao).strip()
    if not descricao:
        raise ValueError("A tarefa precisa de uma descrição.")
    return descricao


def adicionar(tarefas, descricao, prazo, numero=None):
    tarefa = {
        "numero": numero or maior_numero(tarefas) + 1,
        "descricao": conferir_descricao(descricao),
        "prazo": prazo.isoformat() if prazo else None,
        "concluida": False,
    }
    tarefas.append(tarefa)
    return tarefa


def achar(tarefas, numero):
    for tarefa in tarefas:
        if tarefa["numero"] == numero:
            return tarefa
    raise ValueError(f"Não existe tarefa com o número {numero}.")


def marcar(tarefas, numero, concluida, agora=None):
    """Conclui (True) ou reabre (False) a tarefa com esse número.

    Concluir guarda o dia; reabrir apaga. Repetir a mesma ação não muda nada.
    """
    agora = agora or datetime.now()
    tarefa = achar(tarefas, numero)
    if tarefa.get("repete"):
        return marcar_vez(tarefa, concluida, agora)
    if tarefa["concluida"] == concluida:
        return tarefa
    tarefa["concluida"] = concluida
    if concluida:
        tarefa["concluida_em"] = agora.date().isoformat()
    else:
        tarefa.pop("concluida_em", None)
        silenciar(tarefa, agora)
    return tarefa


def silenciar(tarefa, agora):
    """Um lembrete que ficou no passado não deve tocar agora."""
    lembrete = tarefa.get("lembrete")
    if lembrete and datetime.fromisoformat(lembrete) <= agora:
        tarefa["avisado"] = lembrete


def editar(tarefas, pedido, agora):
    """Muda só o que foi pedido. Devolve o antes e o depois de cada campo."""
    tarefa = achar(tarefas, pedido.numero)
    if tarefa["concluida"]:
        raise ValueError(f"A tarefa {pedido.numero} já foi concluída. Reabra antes.")
    antes = campos(tarefa)
    if pedido.descricao is not None:
        tarefa["descricao"] = conferir_descricao(pedido.descricao)
    parar = pedido.repete and pedido.repete.lower() in ("não", "nao")
    if parar:
        tarefa.pop("repete", None)
    if pedido.sem_prazo:
        if tarefa.get("repete") or (pedido.repete and not parar):
            raise ValueError("Uma tarefa que se repete precisa de um dia.")
        tarefa["prazo"] = None
    elif pedido.prazo:
        levar_para(tarefa, entender_prazo(pedido.prazo, agora.date()))
        silenciar(tarefa, agora)
    if pedido.repete and not parar:
        repetir(tarefa, pedido.repete, agora.date())
    if pedido.sem_lembrete:
        tirar_lembrete(tarefas, pedido.numero)
    elif pedido.lembrete:
        lembrar(tarefas, pedido.numero, entender_momento(pedido.lembrete, agora))
    depois = campos(tarefa)
    return [f"{k}: {antes[k]} → {depois[k]}" for k in antes if antes[k] != depois[k]]


def campos(tarefa):
    """O que se vê de uma tarefa, em palavras."""
    prazo, lembrete, repete = (tarefa.get(c) for c in ("prazo", "lembrete", "repete"))
    return {
        "Tarefa": em_uma_linha(tarefa["descricao"]),
        "Prazo": mostrar_dia(date.fromisoformat(prazo)) if prazo else "sem prazo",
        "Repete": mostrar_repeticao(repete) if repete else "não",
        "Avisar": mostrar_momento(datetime.fromisoformat(lembrete)) if lembrete else "não",
    }


# O lembrete fica em "lembrete" (2026-12-25T14:30). Depois do aviso, "avisado"
# recebe uma cópia dele. Se o lembrete mudar, os dois ficam diferentes e ele
# volta a valer, sem precisar desmarcar nada.


def lembrar(tarefas, numero, momento):
    tarefa = achar(tarefas, numero)
    if tarefa["concluida"]:
        raise ValueError(f"A tarefa {numero} já foi concluída.")
    tarefa["lembrete"] = momento.isoformat(timespec="minutes")
    return tarefa


def adiar(tarefas, numero, minutos, agora):
    """Adia a partir de agora ou, se o lembrete ainda não chegou, a partir dele."""
    if not 1 <= minutos <= 60 * 24 * 365:
        raise ValueError("Adie entre 1 minuto e 1 ano.")
    atual = achar(tarefas, numero).get("lembrete")
    if not atual:
        raise ValueError(f"A tarefa {numero} não tem lembrete para adiar.")
    inicio = max(agora, datetime.fromisoformat(atual))
    return lembrar(tarefas, numero, inicio + timedelta(minutes=minutos))


def tirar_lembrete(tarefas, numero):
    tarefa = achar(tarefas, numero)
    tarefa.pop("lembrete", None)
    tarefa.pop("avisado", None)
    return tarefa


def lembretes_vencidos(tarefas, agora):
    """Lembretes que já chegaram e ainda não foram avisados, do mais antigo ao novo."""
    achados = [
        {
            "id": f'tarefa-{t["numero"]}-{t["lembrete"]}',
            "numero": t["numero"],
            "descricao": em_uma_linha(t["descricao"]),
            "lembrete": t["lembrete"],
        }
        for t in tarefas
        if not t["concluida"]
        and t.get("lembrete")
        and t["lembrete"] != t.get("avisado")
        and datetime.fromisoformat(t["lembrete"]) <= agora
    ]
    return sorted(achados, key=lambda a: a["lembrete"])


def marcar_avisado(tarefas, numero, lembrete):
    """Só marca se o lembrete ainda é o mesmo: ele pode ter sido adiado no meio."""
    tarefa = achar(tarefas, numero)
    if tarefa.get("lembrete") != lembrete:
        return False
    tarefa["avisado"] = lembrete
    return True


def montar_lembretes(tarefas, dia=None):
    abertas = [t for t in tarefas if not t["concluida"] and t.get("lembrete")]
    if dia:
        abertas = [t for t in abertas if t["lembrete"].startswith(dia.isoformat())]
    linhas = []
    for tarefa in sorted(abertas, key=lambda t: t["lembrete"]):
        momento = mostrar_momento(datetime.fromisoformat(tarefa["lembrete"]))
        fim = " (já avisado)" if tarefa["lembrete"] == tarefa.get("avisado") else ""
        linhas.append(f"{momento}  {descrever(tarefa)}{fim}")
    return "\n".join(linhas) or f'Nenhum lembrete{" hoje" if dia else ""}.'


def montar_concluidas(tarefas, dias, hoje):
    """Concluídas nos últimos dias, contando hoje."""
    if dias < 1:
        raise ValueError("Use pelo menos 1 dia.")
    feitas = [t for t in tarefas if t["concluida"]]
    # Comparar os textos funciona porque a data começa pelo ano.
    inicio = date.fromordinal(max(1, hoje.toordinal() - dias + 1)).isoformat()
    recentes = [
        (t["concluida_em"], descrever(t)) for t in feitas if t.get("concluida_em", "") >= inicio
    ]
    for tarefa in tarefas:
        vezes = [f["em"] for f in tarefa.get("feitas", []) if f["em"] >= inicio]
        if vezes:
            quantas = f" ({len(vezes)} vezes)" if len(vezes) > 1 else ""
            texto = f'[{tarefa["numero"]}] {em_uma_linha(tarefa["descricao"])}{quantas}'
            recentes.append((vezes[-1], texto))
    linhas = [
        f"{mostrar_dia(date.fromisoformat(dia))}  {texto}"
        for dia, texto in sorted(recentes, key=lambda r: r[0])
    ]
    partes = ["\n".join(linhas) or "Nenhuma tarefa concluída no período."]
    sem_data = sum("concluida_em" not in t for t in feitas)
    if sem_data:
        partes.append(f"Sem data de conclusão, fora da conta: {sem_data}.")
    return "\n\n".join(partes)


def montar_lista(tarefas, hoje):
    """Separa as tarefas abertas em grupos, do mais urgente ao menos."""
    grupos = {
        "ATRASADAS": [],
        "HOJE": [],
        "PRÓXIMOS 7 DIAS": [],
        "DEPOIS": [],
        "SEM PRAZO": [],
    }
    abertas = [t for t in tarefas if not t["concluida"]]

    def quando(tarefa):
        # Sem prazo, vale o dia do lembrete, se ele ainda não passou.
        lembrete = (tarefa.get("lembrete") or "")[:10]
        return tarefa["prazo"] or (lembrete if lembrete >= hoje.isoformat() else "")

    # Datas no formato 2026-12-25 ficam na ordem certa mesmo como texto.
    for tarefa in sorted(abertas, key=quando):
        if not quando(tarefa):
            grupo = "SEM PRAZO"
        else:
            faltam = (date.fromisoformat(quando(tarefa)) - hoje).days
            if faltam < 0:
                grupo = "ATRASADAS"
            elif faltam == 0:
                grupo = "HOJE"
            elif faltam <= 7:
                grupo = "PRÓXIMOS 7 DIAS"
            else:
                grupo = "DEPOIS"
        grupos[grupo].append("  " + descrever(tarefa, com_lembrete=True))

    partes = [
        "\n".join([titulo, *linhas]) for titulo, linhas in grupos.items() if linhas
    ]
    return "\n\n".join(partes) or "Nenhuma tarefa aberta."


def descrever(tarefa, com_lembrete=False):
    notas = []
    if tarefa["prazo"]:
        notas.append(f'prazo: {mostrar_dia(date.fromisoformat(tarefa["prazo"]))}')
    if tarefa.get("repete"):
        notas.append(mostrar_repeticao(tarefa["repete"]))
    if com_lembrete and tarefa.get("lembrete"):
        notas.append(f'lembrete: {mostrar_momento(datetime.fromisoformat(tarefa["lembrete"]))}')
    # Limpa também aqui: tarefas antigas podem ter sido salvas com quebra de linha.
    texto = f'[{tarefa["numero"]}] {em_uma_linha(tarefa["descricao"])}'
    return texto + (f' ({", ".join(notas)})' if notas else "")


def para_a_tela(tarefas, hoje):
    """As abertas e as feitas hoje, com o que o painel Tarefas mostra."""
    saida = []
    for tarefa in tarefas:
        repete = tarefa.get("repete")
        if repete:
            feita = feita_hoje(tarefa, hoje)
        else:
            feita = tarefa.get("concluida_em") == hoje.isoformat()
        if tarefa["concluida"] and not feita:
            continue
        espera = bool(repete) and feita  # o prazo já é o da próxima vez
        saida.append({
            "numero": tarefa["numero"],
            "descricao": em_uma_linha(tarefa["descricao"]),
            "feita": feita,
            "prazo": tarefa["feitas"][-1]["prazo"] if espera else tarefa["prazo"],
            "volta": tarefa["prazo"] if espera else None,
            "lembrete": tarefa.get("lembrete"),
            "repete": mostrar_repeticao(repete) if repete else None,
            "dias": repete.get("dias") if repete else None,
            "ultimas": ultimas_vezes(tarefa, hoje) if repete else [],
        })
    return saida


# ---------- 5. Ligar o que você digita às ações ----------


def ler_comando():
    leitor = argparse.ArgumentParser(description="Lista de tarefas do Cortana")
    leitor.add_argument(
        "--conferir", action="store_true", help="mostra o que mudaria, sem gravar"
    )
    comandos = leitor.add_subparsers(dest="comando", required=True)

    novo = comandos.add_parser("adicionar", help="cria uma tarefa")
    novo.add_argument("descricao")
    muda = comandos.add_parser("editar", help="muda uma tarefa aberta")
    muda.add_argument("numero", type=int)
    muda.add_argument("--descricao")
    muda.add_argument("--sem-prazo", action="store_true")
    muda.add_argument("--sem-lembrete", action="store_true")
    for leitura in (novo, muda):
        leitura.add_argument("--prazo", help="hoje, amanhã, sexta, 25/12 ou 25/12/2026")
        leitura.add_argument("--lembrete", help='"amanhã 9h" ou "25/12/2026 14:30"')
        leitura.add_argument("--repete", help='"todo dia", "seg, qua e sex", "todo mês"')

    comandos.add_parser("listar", help="mostra as tarefas abertas")
    comandos.add_parser("json", help="as abertas e as feitas hoje, em JSON")
    for nome, ajuda in [
        ("concluir", "marca como feita"),
        ("reabrir", "desfaz a conclusão"),
        ("apagar", "tira da lista para sempre"),
    ]:
        comandos.add_parser(nome, help=ajuda).add_argument("numero", type=int)

    feitas = comandos.add_parser("concluidas", help="mostra as concluídas")
    feitas.add_argument("--dias", type=int, default=7)
    quando = comandos.add_parser("lembrar", help="marca a hora de avisar")
    quando.add_argument("numero", type=int)
    quando.add_argument("momento", help='"amanhã 9h" ou "25/12/2026 14:30"')
    depois = comandos.add_parser("adiar", help="adia o lembrete")
    depois.add_argument("numero", type=int)
    depois.add_argument("minutos", type=int)
    comandos.add_parser("tirar-lembrete", help="apaga o lembrete").add_argument(
        "numero", type=int
    )
    lembretes = comandos.add_parser("lembretes", help="mostra os das tarefas abertas")
    lembretes.add_argument("--hoje", action="store_true", help="só os de hoje")
    comandos.add_parser("vencidos", help="lembretes a avisar agora, em JSON")
    avisado = comandos.add_parser("avisado", help="registra que o aviso foi dado")
    avisado.add_argument("numero", type=int)
    avisado.add_argument("lembrete", help="o valor que veio em vencidos")
    return leitor.parse_args()


def ler(pedido, tarefas, agora):
    """Comandos que só leem. Devolve o texto, ou None se o comando muda a lista."""
    if pedido.comando == "listar":
        return montar_lista(tarefas, agora.date())
    if pedido.comando == "concluidas":
        return montar_concluidas(tarefas, pedido.dias, agora.date())
    if pedido.comando == "lembretes":
        return montar_lembretes(tarefas, agora.date() if pedido.hoje else None)
    if pedido.comando == "vencidos":
        return json.dumps(lembretes_vencidos(tarefas, agora), ensure_ascii=False)
    if pedido.comando == "json":
        return json.dumps(para_a_tela(tarefas, agora.date()), ensure_ascii=False)
    return None


def mudar(pedido, dados, agora):
    """Comandos que mudam a lista. Devolve a mensagem para mostrar."""
    tarefas = dados["tarefas"]
    if pedido.comando == "adicionar":
        prazo = entender_prazo(pedido.prazo, agora.date()) if pedido.prazo else None
        tarefa = adicionar(tarefas, pedido.descricao, prazo, dados["proximo"])
        dados["proximo"] += 1
        # Se algo daqui para baixo estiver errado, nada é gravado.
        if pedido.repete:
            repetir(tarefa, pedido.repete, agora.date())
        if pedido.lembrete:
            lembrar(tarefas, tarefa["numero"], entender_momento(pedido.lembrete, agora))
        texto = f"Adicionada: {descrever(tarefa)}"
        if pedido.lembrete:
            texto += f'\nLembrete: {campos(tarefa)["Avisar"]}'
        return texto
    if pedido.comando == "editar":
        antes = descrever(achar(tarefas, pedido.numero))
        mudou = editar(tarefas, pedido, agora)
        if not mudou:
            return "Nada a mudar: a tarefa já está assim."
        return "\n".join([f"Mudada: {antes}", *mudou])
    if pedido.comando == "apagar":
        tarefa = achar(tarefas, pedido.numero)
        tarefas.remove(tarefa)
        return f"Apagada: {descrever(tarefa)}"
    if pedido.comando == "concluir":
        tarefa = marcar(tarefas, pedido.numero, True, agora)
        titulo = "Feita. A próxima vez" if tarefa.get("repete") else "Concluída"
        return f"{titulo}: {descrever(tarefa)}"
    if pedido.comando == "reabrir":
        return f"Reaberta: {descrever(marcar(tarefas, pedido.numero, False, agora))}"
    if pedido.comando == "tirar-lembrete":
        return f"Sem lembrete: {descrever(tirar_lembrete(tarefas, pedido.numero))}"
    if pedido.comando == "avisado":
        if marcar_avisado(tarefas, pedido.numero, pedido.lembrete):
            return "Aviso registrado."
        return "Nada a registrar: o lembrete mudou."
    if pedido.comando == "lembrar":
        momento = entender_momento(pedido.momento, agora)
        tarefa = lembrar(tarefas, pedido.numero, momento)
    else:
        tarefa = adiar(tarefas, pedido.numero, pedido.minutos, agora)
    momento = datetime.fromisoformat(tarefa["lembrete"])
    return f"Lembrete: {mostrar_momento(momento)}  {descrever(tarefa)}"


def conferir(pedido, dados, agora):
    """O que a tela mostra antes do "Aprovar": o mesmo que vai ser gravado."""
    if pedido.comando == "adicionar":
        mudar(pedido, dados, agora)
        descricao, *outros = campos(dados["tarefas"][-1]).items()
        return "\n".join([descricao[1], *(f"{k}: {v}" for k, v in outros if v != "não")])
    tarefa = achar(dados["tarefas"], pedido.numero)
    texto, antes = descrever(tarefa), json.dumps(tarefa)
    mudou = mudar(pedido, dados, agora)
    if pedido.comando != "apagar" and json.dumps(tarefa) == antes:
        esta = {"concluir": "já está feita", "reabrir": "já está aberta"}
        raise ValueError(f'{texto} {esta.get(pedido.comando, "já está assim")}.')
    if pedido.comando == "editar":
        return mudou.removeprefix("Mudada: ")
    if tarefa.get("repete") and pedido.comando != "apagar":
        texto += f'\n{"Volta em" if pedido.comando == "concluir" else "Volta para"} {campos(tarefa)["Prazo"]}'
    return texto


def main():
    pedido = ler_comando()
    agora = datetime.now()
    try:
        dados = carregar()
        pular_perdidas(dados["tarefas"], agora.date())
        texto = ler(pedido, dados["tarefas"], agora)
        if texto is None and pedido.conferir:
            texto = conferir(pedido, dados, agora)
        elif texto is None:
            with trancado(ARQUIVO):
                dados = carregar()  # outra mudança pode ter terminado na espera
                pular_perdidas(dados["tarefas"], agora.date())
                texto = mudar(pedido, dados, agora)
                salvar(dados)
        print(texto)
    except json.JSONDecodeError:
        sys.exit(f"O arquivo {ARQUIVO} está danificado. Nada foi alterado.")
    except ValueError as erro:
        sys.exit(str(erro))


if __name__ == "__main__":
    main()
