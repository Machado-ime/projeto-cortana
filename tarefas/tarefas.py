#!/usr/bin/env python3
"""Lista de tarefas do Cortana.

Uso:
  tarefas.py adicionar "Entregar relatório" --prazo sexta
  tarefas.py listar
  tarefas.py concluir 1
  tarefas.py reabrir 1

Prazos aceitos: hoje, amanhã, um dia da semana, 25/12 ou 25/12/2026.
"""

# "import" traz ferramentas prontas que já vêm com o Python.
import argparse  # entende o que você digita depois do nome do script
import json  # grava e lê dados em um arquivo de texto
import os
import sys
import unicodedata  # diz de que tipo é cada caractere
from datetime import date, timedelta  # faz contas com datas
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
    """Grava em um arquivo temporário e só então troca pelo verdadeiro.

    Assim, se algo falhar no meio, a lista antiga continua inteira.
    """
    ARQUIVO.parent.mkdir(parents=True, exist_ok=True)
    temporario = ARQUIVO.with_suffix(".tmp")
    texto = json.dumps(tarefas, ensure_ascii=False, indent=2)
    temporario.write_text(texto, encoding="utf-8")
    temporario.replace(ARQUIVO)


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


def marcar(tarefas, numero, concluida):
    """Conclui (True) ou reabre (False) a tarefa com esse número."""
    for tarefa in tarefas:
        if tarefa["numero"] == numero:
            tarefa["concluida"] = concluida
            return tarefa
    raise ValueError(f"Não existe tarefa com o número {numero}.")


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

    comandos.add_parser("listar", help="mostra as tarefas abertas")
    for nome, ajuda in [
        ("concluir", "marca como feita"),
        ("reabrir", "desfaz a conclusão"),
    ]:
        comandos.add_parser(nome, help=ajuda).add_argument("numero", type=int)
    return leitor.parse_args()


def main():
    pedido = ler_comando()
    hoje = date.today()
    try:
        tarefas = carregar()
        if pedido.comando == "listar":
            print(montar_lista(tarefas, hoje))
            return
        if pedido.comando == "adicionar":
            prazo = entender_prazo(pedido.prazo, hoje) if pedido.prazo else None
            tarefa = adicionar(tarefas, pedido.descricao, prazo)
            mensagem = "Adicionada"
        elif pedido.comando == "concluir":
            tarefa = marcar(tarefas, pedido.numero, True)
            mensagem = "Concluída"
        else:
            tarefa = marcar(tarefas, pedido.numero, False)
            mensagem = "Reaberta"
        salvar(tarefas)
        print(f"{mensagem}: {descrever(tarefa)}")
    except json.JSONDecodeError:
        sys.exit(f"O arquivo {ARQUIVO} está danificado. Nada foi alterado.")
    except ValueError as erro:
        sys.exit(str(erro))


if __name__ == "__main__":
    main()
