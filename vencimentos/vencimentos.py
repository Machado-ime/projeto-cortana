#!/usr/bin/env python3
"""Vencimentos e renovações do Cortana: seguro, documentos, contas.

Uso:
  vencimentos.py adicionar "Seguro do carro" 14/03/2027
  vencimentos.py adicionar "Aluguel" 31/01/2026 --repete mensal
  vencimentos.py adicionar "Domínio do site" 29/02/2024 --repete anual
  vencimentos.py listar
  vencimentos.py proximos --dias 14
  vencimentos.py resolver 1                (já paguei ou já renovei)
  vencimentos.py reabrir 1                 (desfaz o último "resolver")
  vencimentos.py remover 1

Para os programas que usam a lista (ver LEIA-ME.md):
  vencimentos.py json --dias 7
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
from datetime import date, timedelta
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
# Quantos dias antes avisar. O 0 é no próprio dia.
AVISAR_UNICO = [30, 2, 0]
AVISAR_REPETIDO = [2, 0]
# Por quantos dias cobrar o que venceu e ainda não foi marcado como resolvido.
COBRAR = 7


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


# "resolvidos" guarda as datas que você já pagou ou renovou e o dia em que marcou.
# O que se repete volta na próxima data; o único sai da lista no dia seguinte.


def em_aberto(item, hoje):
    """A última data que passou e a próxima, sem as já resolvidas."""
    if item.get("resolvidos"):
        desde = date.fromisoformat(item["resolvidos"][-1]["data"]) + timedelta(days=1)
    else:
        # Antes de ser cadastrado, o item não tinha o que cobrar.
        desde = date.fromisoformat(item["criado"])
    ultima, proxima = ultima_e_proxima(item, max(hoje, desde))
    return ultima if ultima and ultima >= desde else None, proxima


def vez_atual(item, hoje):
    """A data que a lista mostra, ou None se o único já foi resolvido.

    O que passou sem ser resolvido vem antes da próxima data, por uma semana.
    """
    ultima, proxima = em_aberto(item, hoje)
    if ultima and (proxima is None or (hoje - ultima).days <= COBRAR):
        return ultima
    return proxima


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

    Com o computador desligado no dia certo, o aviso sai na volta. Se mais de um
    se perdeu, sai um só.
    """
    antecedencias = AVISAR_UNICO if item["repete"] == "nao" else AVISAR_REPETIDO
    pendentes = []
    for data in em_aberto(item, hoje):
        if data is None:
            continue
        faltam = (data - hoje).days
        # Você já soube desta data, e ela passou faz tempo: avisar de novo só atrapalha.
        if faltam < -COBRAR and (item["avisado"] or "").startswith(data.isoformat()):
            continue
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


def resolver(dados, numero, data, hoje):
    """Já foi pago ou renovado. Sem data, vale a que a lista mostra."""
    item = achar(dados, numero)
    try:
        vez = date.fromisoformat(data) if data else vez_atual(item, hoje)
    except ValueError:
        raise ValueError("Use a data que veio na lista, como 2027-03-14.") from None
    if vez is None or vez not in em_aberto(item, hoje):
        de = f" de {mostrar_data(vez)}" if vez else ""
        raise ValueError(f"O vencimento {numero}{de} já está resolvido.")
    feitos = item.setdefault("resolvidos", [])
    feitos.append({"data": vez.isoformat(), "em": hoje.isoformat()})
    del feitos[:-24]  # dois anos, no que é todo mês
    return item


def reabrir(dados, numero, data=None):
    """Desfaz o último "resolver" ou, com a data, o dela e os que vieram depois."""
    item = achar(dados, numero)
    feitos = item.get("resolvidos", [])
    ficam = [r for r in feitos if r["data"] < data] if data else feitos[:-1]
    if ficam == feitos:
        raise ValueError(f"O vencimento {numero} já está em aberto.")
    item["resolvidos"] = ficam
    return item


def tirar_encerrados(dados, hoje):
    """O único resolvido fica na lista até o fim do dia, para dar tempo de desfazer."""
    def encerrado(item):
        feitos = item["repete"] == "nao" and item.get("resolvidos")
        return feitos and feitos[-1]["em"] < hoje.isoformat()

    dados["itens"] = [i for i in dados["itens"] if not encerrado(i)]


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
    vez = vez_atual(item, hoje)
    data = vez or date.fromisoformat(item["data"])
    repete = "" if item["repete"] == "nao" else f', {item["repete"]}'
    falta = faltam_por_extenso((data - hoje).days) if vez else "resolvido"
    return f'[{item["numero"]}] {em_uma_linha(item["nome"])} ({mostrar_data(data)}{repete}): {falta}'


def montar(itens, hoje, vazio):
    def quando(item):
        return vez_atual(item, hoje) or date.max  # o já resolvido fica no fim

    return "\n".join(descrever(i, hoje) for i in sorted(itens, key=quando)) or vazio


def proximos(dados, dias, hoje):
    """O que vence de hoje até daqui a tantos dias, e o que venceu sem ser resolvido."""
    if dias < 0:
        raise ValueError("O número de dias não pode ser negativo.")
    achados = []
    for item in dados["itens"]:
        vez = vez_atual(item, hoje)
        if vez and (vez - hoje).days <= dias:
            achados.append(item)
    return achados


def para_a_tela(dados, dias, hoje):
    """Os próximos e os resolvidos hoje, com o que o painel Tarefas mostra."""
    perto = proximos(dados, dias, hoje)
    saida = []
    for item in dados["itens"]:
        vezes = [
            (r["data"], True) for r in item.get("resolvidos", []) if r["em"] == hoje.isoformat()
        ]
        if item in perto:
            vezes.append((vez_atual(item, hoje).isoformat(), False))
        for data, resolvido in vezes:
            saida.append({
                "numero": item["numero"],
                "nome": em_uma_linha(item["nome"]),
                "data": data,
                "repete": {"mensal": "todo mês", "anual": "todo ano"}.get(item["repete"]),
                "resolvido": resolvido,
            })
    return sorted(saida, key=lambda v: (v["data"], v["numero"]))


# ---------- 6. Ligar o que você digita às ações ----------


def ler_comando():
    leitor = argparse.ArgumentParser(description="Vencimentos do Cortana")
    comandos = leitor.add_subparsers(dest="comando", required=True)
    novo = comandos.add_parser("adicionar", help="cria um vencimento")
    novo.add_argument("nome")
    novo.add_argument("data", help="14/03 ou 14/03/2027")
    novo.add_argument("--repete", choices=["nao", "mensal", "anual"], default="nao")
    comandos.add_parser("listar", help="mostra todos")
    for nome, ajuda in [
        ("proximos", "mostra os que vencem logo"),
        ("json", "os que vencem logo e os resolvidos hoje, em JSON"),
    ]:
        comandos.add_parser(nome, help=ajuda).add_argument("--dias", type=int, default=14)
    for nome, ajuda in [
        ("resolver", "já foi pago ou renovado"),
        ("reabrir", 'desfaz o "resolver"'),
        ("remover", "apaga um"),
    ]:
        comando = comandos.add_parser(nome, help=ajuda)
        comando.add_argument("numero", type=int)
        if nome != "remover":
            comando.add_argument("--data", help="2027-03-14; sem ela, a que a lista mostra")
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
    if pedido.comando == "json":
        return json.dumps(para_a_tela(dados, pedido.dias, hoje), ensure_ascii=False)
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
    if pedido.comando == "resolver":
        item = resolver(dados, pedido.numero, pedido.data, hoje)
        feito = mostrar_data(date.fromisoformat(item["resolvidos"][-1]["data"]))
        proxima = vez_atual(item, hoje)
        fim = f"A próxima data: {mostrar_data(proxima)}." if proxima else "Sai da lista amanhã."
        return f'Resolvido: [{pedido.numero}] {em_uma_linha(item["nome"])}, de {feito}. {fim}'
    if pedido.comando == "reabrir":
        return f"Em aberto de novo: {descrever(reabrir(dados, pedido.numero, pedido.data), hoje)}"
    marcar_avisado(dados, pedido.numero, pedido.chave)
    return "Aviso registrado."


def main():
    pedido = ler_comando()
    hoje = date.today()
    try:
        dados = carregar()
        tirar_encerrados(dados, hoje)
        texto = ler(pedido, dados, hoje)
        if texto is None:
            with trancado(ARQUIVO):
                dados = carregar()  # outra mudança pode ter terminado na espera
                tirar_encerrados(dados, hoje)
                texto = mudar(pedido, dados, hoje)
                gravar_json(ARQUIVO, dados)
        print(texto)
    except json.JSONDecodeError:
        sys.exit(f"O arquivo {ARQUIVO} está danificado. Nada foi alterado.")
    except ValueError as erro:
        sys.exit(str(erro))


if __name__ == "__main__":
    main()
