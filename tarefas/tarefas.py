#!/usr/bin/env python3
"""Lista de tarefas do Cortana.

Uso:
  tarefas.py adicionar "Entregar relatório" --prazo sexta
  tarefas.py listar
  tarefas.py concluir 1
  tarefas.py reabrir 1
  tarefas.py concluidas --dias 7
  tarefas.py lembrar 1 "sexta 14:30"
  tarefas.py adicionar "Ligar para a oficina" --lembrete "amanhã 9h"
  tarefas.py adiar 1 10            (10 minutos)
  tarefas.py tirar-lembrete 1
  tarefas.py lembretes

Para o programa que mostra os avisos (ver LEIA-ME.md):
  tarefas.py vencidos
  tarefas.py avisado 1 2026-12-25T14:30

Prazos aceitos: hoje, amanhã, um dia da semana, 25/12 ou 25/12/2026.
Lembretes: o mesmo, seguido da hora (14:30, 14h ou 14h30).
"""

# "import" traz ferramentas prontas que já vêm com o Python.
import argparse  # entende o que você digita depois do nome do script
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


# ---------- 1. Ler e gravar o arquivo ----------


def carregar():
    """Lê as tarefas do arquivo. Se ele ainda não existe, a lista é vazia."""
    if not ARQUIVO.exists():
        return []
    return json.loads(ARQUIVO.read_text(encoding="utf-8"))


def salvar(tarefas):
    gravar_json(ARQUIVO, tarefas)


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


# ---------- 3. As ações ----------


def em_uma_linha(texto):
    """Troca quebras de linha e caracteres de controle por espaço.

    Sem isso, uma descrição poderia imitar um grupo (como "ATRASADAS") na lista.
    "Cc" são os caracteres de controle (Enter, tab...). "Zl" e "Zp" são os
    separadores de linha e de parágrafo do Unicode.
    """
    return "".join(
        " " if unicodedata.category(c) in ("Cc", "Zl", "Zp") else c for c in texto
    )


def adicionar(tarefas, descricao, prazo):
    descricao = em_uma_linha(descricao).strip()
    if not descricao:
        raise ValueError("A tarefa precisa de uma descrição.")
    # O número nunca é reaproveitado: é sempre o maior já usado mais 1.
    numero = max((t["numero"] for t in tarefas), default=0) + 1
    tarefa = {
        "numero": numero,
        "descricao": descricao,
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
    if tarefa["concluida"] == concluida:
        return tarefa
    tarefa["concluida"] = concluida
    if concluida:
        tarefa["concluida_em"] = agora.date().isoformat()
    else:
        tarefa.pop("concluida_em", None)
        # Um lembrete que passou com a tarefa concluída não deve tocar agora.
        lembrete = tarefa.get("lembrete")
        if lembrete and datetime.fromisoformat(lembrete) <= agora:
            tarefa["avisado"] = lembrete
    return tarefa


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


def montar_lembretes(tarefas):
    abertas = [t for t in tarefas if not t["concluida"] and t.get("lembrete")]
    linhas = []
    for tarefa in sorted(abertas, key=lambda t: t["lembrete"]):
        momento = mostrar_momento(datetime.fromisoformat(tarefa["lembrete"]))
        fim = " (já avisado)" if tarefa["lembrete"] == tarefa.get("avisado") else ""
        linhas.append(f"{momento}  {descrever(tarefa)}{fim}")
    return "\n".join(linhas) or "Nenhum lembrete."


def montar_concluidas(tarefas, dias, hoje):
    """Concluídas nos últimos dias, contando hoje."""
    if dias < 1:
        raise ValueError("Use pelo menos 1 dia.")
    feitas = [t for t in tarefas if t["concluida"]]
    # Comparar os textos funciona porque a data começa pelo ano.
    inicio = date.fromordinal(max(1, hoje.toordinal() - dias + 1)).isoformat()
    recentes = [t for t in feitas if t.get("concluida_em", "") >= inicio]
    linhas = []
    for tarefa in sorted(recentes, key=lambda t: t["concluida_em"]):
        dia = date.fromisoformat(tarefa["concluida_em"])
        linhas.append(f"{DIAS[dia.weekday()][:3]} {dia:%d/%m/%Y}  {descrever(tarefa)}")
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
    # Datas no formato 2026-12-25 ficam na ordem certa mesmo como texto.
    for tarefa in sorted(abertas, key=lambda t: t["prazo"] or ""):
        if tarefa["prazo"] is None:
            grupo = "SEM PRAZO"
        else:
            faltam = (date.fromisoformat(tarefa["prazo"]) - hoje).days
            if faltam < 0:
                grupo = "ATRASADAS"
            elif faltam == 0:
                grupo = "HOJE"
            elif faltam <= 7:
                grupo = "PRÓXIMOS 7 DIAS"
            else:
                grupo = "DEPOIS"
        grupos[grupo].append("  " + descrever(tarefa))

    partes = [
        "\n".join([titulo, *linhas]) for titulo, linhas in grupos.items() if linhas
    ]
    return "\n\n".join(partes) or "Nenhuma tarefa aberta."


def descrever(tarefa):
    # Limpa também aqui: tarefas antigas podem ter sido salvas com quebra de linha.
    texto = f'[{tarefa["numero"]}] {em_uma_linha(tarefa["descricao"])}'
    if tarefa["prazo"]:
        prazo = date.fromisoformat(tarefa["prazo"])
        texto += f" (prazo: {DIAS[prazo.weekday()][:3]} {prazo:%d/%m/%Y})"
    return texto


# ---------- 4. Ligar o que você digita às ações ----------


def ler_comando():
    leitor = argparse.ArgumentParser(description="Lista de tarefas do Cortana")
    comandos = leitor.add_subparsers(dest="comando", required=True)

    novo = comandos.add_parser("adicionar", help="cria uma tarefa")
    novo.add_argument("descricao")
    novo.add_argument("--prazo", help="hoje, amanhã, sexta, 25/12 ou 25/12/2026")
    novo.add_argument("--lembrete", help='"amanhã 9h" ou "25/12/2026 14:30"')

    comandos.add_parser("listar", help="mostra as tarefas abertas")
    for nome, ajuda in [
        ("concluir", "marca como feita"),
        ("reabrir", "desfaz a conclusão"),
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
    comandos.add_parser("lembretes", help="mostra os lembretes das tarefas abertas")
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
        return montar_lembretes(tarefas)
    if pedido.comando == "vencidos":
        return json.dumps(lembretes_vencidos(tarefas, agora), ensure_ascii=False)
    return None


def mudar(pedido, tarefas, agora):
    """Comandos que mudam a lista. Devolve a mensagem para mostrar."""
    if pedido.comando == "adicionar":
        prazo = entender_prazo(pedido.prazo, agora.date()) if pedido.prazo else None
        # Entende o lembrete antes de criar: se ele estiver errado, nada é gravado.
        momento = entender_momento(pedido.lembrete, agora) if pedido.lembrete else None
        tarefa = adicionar(tarefas, pedido.descricao, prazo)
        texto = f"Adicionada: {descrever(tarefa)}"
        if momento:
            lembrar(tarefas, tarefa["numero"], momento)
            texto += f"\nLembrete: {mostrar_momento(momento)}"
        return texto
    if pedido.comando == "concluir":
        return f"Concluída: {descrever(marcar(tarefas, pedido.numero, True, agora))}"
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


def main():
    pedido = ler_comando()
    try:
        texto = ler(pedido, carregar(), datetime.now())
        if texto is None:
            with trancado(ARQUIVO):
                tarefas = carregar()
                texto = mudar(pedido, tarefas, datetime.now())
                salvar(tarefas)
        print(texto)
    except json.JSONDecodeError:
        sys.exit(f"O arquivo {ARQUIVO} está danificado. Nada foi alterado.")
    except ValueError as erro:
        sys.exit(str(erro))


if __name__ == "__main__":
    main()
