#!/usr/bin/env python3
"""Vencimentos e renovações do Cortana: seguro, documentos, contas.

Uso:
  vencimentos.py adicionar "Seguro do carro" 14/03/2027
  vencimentos.py adicionar "Aluguel" 31/01/2026 --repete mensal
  vencimentos.py adicionar "Domínio do site" 29/02/2024 --repete anual
  vencimentos.py listar
  vencimentos.py proximos --dias 14
  vencimentos.py remover 1

Para o programa que mostra os avisos (ver LEIA-ME.md):
  vencimentos.py avisos
  vencimentos.py avisado 1 2027-03-14/30

Guarde só o nome e a data, nunca número de documento, apólice ou cartão.
"""

import argparse
import calendar  # sabe quantos dias tem cada mês
import json
import os
import re
import sys
from datetime import date
from pathlib import Path

# Reaproveita o que a lista de tarefas já sabe fazer com datas e arquivos.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tarefas"))
from tarefas import DIAS, em_uma_linha, entender_prazo, gravar_json, trancado  # noqa: E402

ARQUIVO = Path(
    os.environ.get("CORTANA_VENCIMENTOS")
    or Path(__file__).resolve().parent / "dados" / "vencimentos.json"
)

# De quantos em quantos meses cada tipo se repete.
MESES = {"mensal": 1, "anual": 12}
# Quantos dias antes avisar.
AVISAR_UNICO = [30, 2]
AVISAR_REPETIDO = [2]


# ---------- 1. Ler o arquivo ----------


def carregar():
    if not ARQUIVO.exists():
        # "proximo" é o próximo número: assim, o de um item removido não volta.
        return {"proximo": 1, "itens": []}
    return json.loads(ARQUIVO.read_text(encoding="utf-8"))


# ---------- 2. As datas ----------


def ocorrencia(item, vez):
    """A data da vez 0, 1, 2... Dia 31 em mês curto vira o último dia do mês.

    Conta sempre a partir da data original. Se contasse a partir da anterior,
    31/01 viraria 28/02 e depois 28/03, perdendo o dia 31.
    """
    inicio = date.fromisoformat(item["data"])
    if item["repete"] == "nao":
        return inicio
    total = inicio.year * 12 + inicio.month - 1 + vez * MESES[item["repete"]]
    ano, mes = total // 12, total % 12 + 1
    return date(ano, mes, min(inicio.day, calendar.monthrange(ano, mes)[1]))


def ultima_e_proxima(item, hoje):
    """A última data que já passou e a próxima (hoje conta como próxima)."""
    inicio = date.fromisoformat(item["data"])
    if inicio >= hoje:
        return None, inicio
    if item["repete"] == "nao":
        return inicio, None
    # Pula direto para perto de hoje e anda até a primeira data que não passou.
    meses = (hoje.year - inicio.year) * 12 + hoje.month - inicio.month
    vez = max(0, meses // MESES[item["repete"]] - 1)
    while ocorrencia(item, vez + 1) < hoje:
        vez += 1
    return ocorrencia(item, vez), ocorrencia(item, vez + 1)


def faltam_por_extenso(dias):
    if dias == 0:
        return "vence hoje"
    if dias > 0:
        return f"falta{'m' if dias > 1 else ''} {dias} dia{'s' if dias > 1 else ''}"
    return f"venceu há {-dias} dia{'s' if dias < -1 else ''}"


# ---------- 3. Os avisos ----------
#
# A chave de um aviso é a data do vencimento e a antecedência: "2027-03-14/30".
# "avisado" guarda a chave do último aviso dado; só valem os que vêm depois dele.


def ordem(chave):
    """Põe os avisos na ordem em que acontecem: o de 30 dias antes do de 2."""
    data, antecedencia = chave.split("/")
    return date.fromisoformat(data).toordinal(), -int(antecedencia)


def avisos_pendentes(item, hoje):
    """Avisos a dar agora, do mais antigo ao mais novo.

    Com o computador desligado no dia certo, o aviso sai na volta. Se os avisos
    de 30 e de 2 dias se perderam, sai um só.
    """
    antecedencias = AVISAR_UNICO if item["repete"] == "nao" else AVISAR_REPETIDO
    pendentes = []
    for data in ultima_e_proxima(item, hoje):
        # Antes de ser cadastrado, o item não tinha o que avisar.
        if data is None or data < date.fromisoformat(item["criado"]):
            continue
        faltam = (data - hoje).days
        chegaram = [a for a in antecedencias if faltam <= a]
        if not chegaram:
            continue
        chave = f"{data.isoformat()}/{min(chegaram)}"
        if item["avisado"] and ordem(chave) <= ordem(item["avisado"]):
            continue
        pendentes.append(
            {
                "id": f'vencimento-{item["numero"]}-{chave}',
                "numero": item["numero"],
                "chave": chave,
                "nome": em_uma_linha(item["nome"]),
                "data": data.isoformat(),
                "faltam": faltam,
                "texto": f'{em_uma_linha(item["nome"])}: {faltam_por_extenso(faltam)} '
                f"({mostrar_data(data)})",
            }
        )
    return pendentes


# ---------- 4. As ações ----------


def achar(dados, numero):
    for item in dados["itens"]:
        if item["numero"] == numero:
            return item
    raise ValueError(f"Não existe vencimento com o número {numero}.")


def adicionar(dados, nome, texto_data, repete, hoje):
    nome = em_uma_linha(nome).strip()
    if not nome:
        raise ValueError("O vencimento precisa de um nome.")
    # Sete algarismos ou mais, mesmo separados por ponto, traço ou espaço.
    if re.search(r"\d(?:[ .\-/]*\d){6}", nome):
        raise ValueError(
            "O nome parece ter número de documento, apólice ou cartão. "
            "Guarde só o nome e a data."
        )
    if texto_data.strip() == "29/02":
        raise ValueError("Para 29/02, escreva também o ano: 29/02/2024, por exemplo.")
    data = entender_prazo(texto_data, hoje)
    if data < hoje and repete == "nao":
        raise ValueError(f"{mostrar_data(data)} já passou.")
    item = {
        "numero": dados["proximo"],
        "nome": nome,
        "data": data.isoformat(),
        "repete": repete,
        "criado": hoje.isoformat(),
        "avisado": None,
    }
    # Cadastrado a menos de 30 dias: o aviso de 30 já perdeu o sentido.
    if repete == "nao" and 2 < (data - hoje).days <= 30:
        item["avisado"] = f"{data.isoformat()}/30"
    dados["proximo"] += 1
    dados["itens"].append(item)
    return item


def remover(dados, numero):
    item = achar(dados, numero)
    dados["itens"].remove(item)
    return item


def marcar_avisado(dados, numero, chave):
    item = achar(dados, numero)
    try:
        nova = ordem(chave)
    except ValueError:
        raise ValueError("Use a chave que veio em avisos.") from None
    # Nunca volta atrás: repetir um registro antigo não faz o aviso sair de novo.
    if not item["avisado"] or nova > ordem(item["avisado"]):
        item["avisado"] = chave
    return item


# ---------- 5. O que aparece na tela ----------


def mostrar_data(data):
    return f"{DIAS[data.weekday()][:3]} {data:%d/%m/%Y}"


def descrever(item, hoje):
    ultima, proxima = ultima_e_proxima(item, hoje)
    data = proxima or ultima
    repete = "" if item["repete"] == "nao" else f', {item["repete"]}'
    return (
        f'[{item["numero"]}] {em_uma_linha(item["nome"])} '
        f"({mostrar_data(data)}{repete}): {faltam_por_extenso((data - hoje).days)}"
    )


def montar(itens, hoje, vazio):
    def quando(item):
        ultima, proxima = ultima_e_proxima(item, hoje)
        return proxima or ultima

    return "\n".join(descrever(i, hoje) for i in sorted(itens, key=quando)) or vazio


def proximos(dados, dias, hoje):
    """O que vence de hoje até daqui a tantos dias, e os únicos já vencidos."""
    if dias < 0:
        raise ValueError("O número de dias não pode ser negativo.")
    achados = []
    for item in dados["itens"]:
        _, proxima = ultima_e_proxima(item, hoje)
        if proxima is None or (proxima - hoje).days <= dias:
            achados.append(item)
    return achados


# ---------- 6. Ligar o que você digita às ações ----------


def ler_comando():
    leitor = argparse.ArgumentParser(description="Vencimentos do Cortana")
    comandos = leitor.add_subparsers(dest="comando", required=True)
    novo = comandos.add_parser("adicionar", help="cria um vencimento")
    novo.add_argument("nome")
    novo.add_argument("data", help="14/03 ou 14/03/2027")
    novo.add_argument("--repete", choices=["nao", "mensal", "anual"], default="nao")
    comandos.add_parser("listar", help="mostra todos")
    perto = comandos.add_parser("proximos", help="mostra os que vencem logo")
    perto.add_argument("--dias", type=int, default=14)
    comandos.add_parser("remover", help="apaga um").add_argument("numero", type=int)
    comandos.add_parser("avisos", help="avisos a dar agora, em JSON")
    avisado = comandos.add_parser("avisado", help="registra que o aviso foi dado")
    avisado.add_argument("numero", type=int)
    avisado.add_argument("chave", help="o valor que veio em avisos")
    return leitor.parse_args()


def ler(pedido, dados, hoje):
    """Comandos que só leem. Devolve o texto, ou None se o comando muda algo."""
    if pedido.comando == "listar":
        return montar(dados["itens"], hoje, "Nenhum vencimento guardado.")
    if pedido.comando == "proximos":
        achados = proximos(dados, pedido.dias, hoje)
        return montar(achados, hoje, f"Nada vence em {pedido.dias} dias.")
    if pedido.comando == "avisos":
        avisos = [a for i in dados["itens"] for a in avisos_pendentes(i, hoje)]
        return json.dumps(avisos, ensure_ascii=False)
    return None


def mudar(pedido, dados, hoje):
    """Comandos que mudam a lista. Devolve a mensagem para mostrar."""
    if pedido.comando == "adicionar":
        item = adicionar(dados, pedido.nome, pedido.data, pedido.repete, hoje)
        return f"Adicionado: {descrever(item, hoje)}"
    if pedido.comando == "remover":
        return f"Removido: {descrever(remover(dados, pedido.numero), hoje)}"
    marcar_avisado(dados, pedido.numero, pedido.chave)
    return "Aviso registrado."


def main():
    pedido = ler_comando()
    hoje = date.today()
    try:
        texto = ler(pedido, carregar(), hoje)
        if texto is None:
            with trancado(ARQUIVO):
                dados = carregar()
                texto = mudar(pedido, dados, hoje)
                gravar_json(ARQUIVO, dados)
        print(texto)
    except json.JSONDecodeError:
        sys.exit(f"O arquivo {ARQUIVO} está danificado. Nada foi alterado.")
    except ValueError as erro:
        sys.exit(str(erro))


if __name__ == "__main__":
    main()
