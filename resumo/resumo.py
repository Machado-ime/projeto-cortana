#!/usr/bin/env python3
"""Resumo da manhã do Cortana: junta agenda, tarefas, lembretes, vencimentos e clima.

Uso:
  resumo.py                          mostra tudo, sem mudar nada
  resumo.py semana                   resumo da semana, pronto para ler
  resumo.py clima hoje|amanha|semana previsão do tempo
  resumo.py configurar "Cidade, Estado"  guarda a cidade do clima (uma vez)
"""

# Não usa IA. Só reúne os dados; quem escreve o resumo é a Cortana.
import json
import os
import re
import subprocess  # roda outro programa e lê o que ele escreveu
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

PROJETO = Path(__file__).resolve().parent.parent
CIDADE = Path(os.environ.get("CORTANA_CIDADE") or Path.home() / ".config" / "cortana" / "cidade.json")
DIAS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]

# Códigos de tempo da Organização Meteorológica Mundial, usados pelo Open-Meteo.
CEU = {
    0: "céu limpo", 1: "poucas nuvens", 2: "parcialmente nublado", 3: "nublado",
    45: "neblina", 48: "neblina com geada", 51: "garoa fraca", 53: "garoa", 55: "garoa forte",
    56: "garoa congelante", 57: "garoa congelante forte", 61: "chuva fraca", 63: "chuva",
    65: "chuva forte", 66: "chuva congelante", 67: "chuva congelante forte", 71: "neve fraca",
    73: "neve", 75: "neve forte", 77: "grãos de neve", 80: "pancadas de chuva fracas",
    81: "pancadas de chuva", 82: "pancadas de chuva fortes", 85: "pancadas de neve",
    86: "pancadas de neve fortes", 95: "trovoadas", 96: "trovoadas com granizo",
    99: "trovoadas com granizo forte",
}


class Falha(Exception):
    """Uma fonte não respondeu. O texto explica o motivo, sem dados secretos."""


# ---------- 1. As fontes ----------


def rodar(script, *comando):
    """Roda um dos scripts da Cortana e devolve o que ele mostrou."""
    try:
        r = subprocess.run([sys.executable, str(PROJETO / script), *comando],
                           capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        raise Falha("o script não respondeu") from None
    if r.returncode != 0:
        # Só a última linha: é a mensagem escrita para o usuário.
        raise Falha((r.stderr.strip().splitlines() or ["erro sem explicação"])[-1])
    return "\n".join(t for t in (r.stdout.strip(), r.stderr.strip()) if t)


def buscar(url):
    try:
        with urllib.request.urlopen(url, timeout=15) as resposta:
            return json.loads(resposta.read(200_000))
    except (OSError, ValueError):
        raise Falha("o serviço de clima não respondeu") from None


PERIODOS = [("madrugada", 0, 6), ("manhã", 6, 12), ("tarde", 12, 18), ("noite", 18, 24)]


def clima(agora, dias=range(1)):
    """Uma linha para cada dia: 0 é hoje, 1 é amanhã, até 6."""
    if not CIDADE.exists():
        raise Falha('a cidade não foi escolhida. É no terminal: python3 resumo/resumo.py configurar "Cidade, Estado"')
    try:
        c = json.loads(CIDADE.read_text(encoding="utf-8"))
        consulta = urllib.parse.urlencode({
            "latitude": c["latitude"], "longitude": c["longitude"], "timezone": "auto", "forecast_days": 7,
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
            "hourly": "precipitation_probability",
        })
    except (ValueError, KeyError, TypeError):
        raise Falha("o arquivo da cidade está danificado") from None
    dados = buscar(f"https://api.open-meteo.com/v1/forecast?{consulta}")
    try:
        return "\n".join(tempo_do_dia(dados, agora, n) for n in dias)
    except (KeyError, IndexError, TypeError, AttributeError):
        raise Falha("a previsão veio em um formato inesperado") from None


def tempo_do_dia(dados, agora, n):
    dia = agora.date() + timedelta(days=n)
    d = {campo: valores[n] for campo, valores in dados["daily"].items()}
    if d["time"] != dia.isoformat():
        raise Falha("a previsão recebida não é de hoje")
    nome = ("Hoje", "Amanhã")[n] if n < 2 else f"{DIAS[dia.weekday()][:3].capitalize()} {dia:%d/%m}"
    chuva, quando = d["precipitation_probability_max"], []
    horas = dados.get("hourly", {}).get("precipitation_probability", [])[n * 24:(n + 1) * 24]
    if n < 2 and len(horas) == 24 and None not in horas:
        # De hoje, só interessa o que ainda vem. E "80%" sozinho não diz se dá para sair de manhã.
        falta = agora.hour if n == 0 else 0
        chuva = max(horas[falta:])
        quando = [f"{p} {pior}%" for p, de, ate in PERIODOS if ate > falta and (pior := max(horas[max(de, falta):ate])) >= 30]
    return (f"{nome}: {CEU.get(d['weather_code'], 'condição não informada')}, "
            f"de {d['temperature_2m_min']:.0f} a {d['temperature_2m_max']:.0f} °C, "
            + ("chance de chuva não informada" if chuva is None else f"chance de chuva {chuva}%")
            + (f" ({', '.join(quando)})" if quando else ""))


# ---------- 2. Juntar ----------


def montar(agora, fontes):
    """Uma falha aparece no texto, para nunca parecer um dia livre."""
    partes = [f"AGORA: {DIAS[agora.weekday()]}, {agora:%d/%m/%Y %H:%M}"]
    for nome, ler in fontes:
        try:
            partes.append(f"== {nome} (lida) ==\n{ler()}")
        except Falha as motivo:
            partes.append(f"== {nome} (FALHOU) ==\nNão foi lida: {motivo}")
    return "\n\n".join(partes)


def manha(agora):
    return montar(agora, [
        ("AGENDA DE HOJE", lambda: rodar("agenda/agenda.py", "hoje")),
        ("TAREFAS ABERTAS", lambda: rodar("tarefas/tarefas.py", "listar")),
        ("LEMBRETES DE HOJE", lambda: rodar("tarefas/tarefas.py", "lembretes", "--hoje")),
        ("VENCIMENTOS EM 7 DIAS", lambda: rodar("vencimentos/vencimentos.py", "proximos", "--dias", "7")),
        ("CLIMA DE HOJE", lambda: clima(agora)),
    ])


# ---------- 3. O resumo da semana ----------
#
# Vai direto para a tela, sem passar pela IA. Por isso já sai pronto para ler.


def tarefas_da_semana():
    """De "listar", fica com as atrasadas e as dos próximos 7 dias e conta o resto."""
    texto = rodar("tarefas/tarefas.py", "listar")
    if texto == "Nenhuma tarefa aberta.":
        return texto
    mostrar, outras, grupo = [], 0, None
    for linha in texto.splitlines():
        if linha in ("ATRASADAS", "HOJE", "PRÓXIMOS 7 DIAS", "DEPOIS", "SEM PRAZO"):
            grupo = linha
            if grupo not in ("DEPOIS", "SEM PRAZO"):
                mostrar.append(grupo)
        elif linha.startswith("  [") and grupo in ("DEPOIS", "SEM PRAZO"):
            outras += 1
        elif linha.startswith("  [") and grupo:
            mostrar.append(linha)
        elif linha:
            # Melhor avisar do que esconder uma tarefa sem querer.
            raise Falha("a lista de tarefas veio em um formato inesperado")
    if not mostrar:
        mostrar.append("Nenhuma atrasada nem com prazo nos próximos 7 dias.")
    if outras:
        mostrar.append(f"Outras abertas, para depois ou sem prazo: {outras}.")
    return "\n".join(mostrar)


def agenda_da_semana(hoje):
    """De "mes", fica com hoje e os próximos 7 dias ("semana" para um dia antes)."""
    linhas = rodar("agenda/agenda.py", "mes").splitlines()
    if not linhas or not linhas[0].startswith("Período: "):
        raise Falha("a agenda veio em um formato inesperado")
    dias = {f"{hoje + timedelta(days=n):%d/%m}" for n in range(8)}
    mostrar, dentro = [], False
    for linha in linhas[1:]:
        titulo = re.match(r"(?:SEG|TER|QUA|QUI|SEX|SÁB|DOM) (\d\d/\d\d)(?: \(|$)", linha)
        if titulo:
            dentro = titulo[1] in dias
        if linha.startswith("Aviso:") or (dentro and linha):
            mostrar.append(linha)
    if all(linha.startswith("Aviso:") for linha in mostrar):
        mostrar.insert(0, "Nenhum compromisso.")
    return "\n".join(mostrar)


def montar_semana(agora, fontes):
    partes = [f"RESUMO DA SEMANA: {DIAS[agora.weekday()]}, {agora:%d/%m/%Y}"]
    for nome, ler in fontes:
        try:
            partes.append(f"== {nome} ==\n{ler()}")
        except Falha as motivo:
            partes.append(f"== {nome} ==\nFALHOU, não foi lida: {motivo}")
    return "\n\n".join(partes)


def semana(agora):
    return montar_semana(agora, [
        ("CONCLUÍDAS NOS ÚLTIMOS 7 DIAS", lambda: rodar("tarefas/tarefas.py", "concluidas", "--dias", "7")),
        ("TAREFAS ABERTAS", tarefas_da_semana),
        ("AGENDA: HOJE E PRÓXIMOS 7 DIAS", lambda: agenda_da_semana(agora.date())),
        ("VENCIMENTOS EM 14 DIAS", lambda: rodar("vencimentos/vencimentos.py", "proximos", "--dias", "14")),
    ])


# ---------- 4. Configurar a cidade ----------


def escolher(resultados, estado):
    """A única cidade que serve. Com nomes repetidos, exige o estado."""
    if estado:
        resultados = [r for r in resultados if estado.lower() in r.get("admin1", "").lower()]
    if not resultados:
        raise Falha("não encontrei essa cidade no Brasil")
    if len({r.get("admin1") for r in resultados}) > 1:
        estados = ", ".join(sorted({r.get("admin1", "?") for r in resultados}))
        raise Falha(f'há mais de uma. Repita com o estado por extenso, como "Cidade, Estado": {estados}')
    return resultados[0]


def configurar(texto):
    cidade, _, estado = (p.strip() for p in texto.partition(","))
    consulta = urllib.parse.urlencode({"name": cidade, "count": 20, "language": "pt", "countryCode": "BR"})
    achados = buscar(f"https://geocoding-api.open-meteo.com/v1/search?{consulta}").get("results", [])
    iguais = [r for r in achados if r.get("name", "").lower() == cidade.lower()]
    r = escolher(iguais, estado)
    CIDADE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    CIDADE.write_text(json.dumps({"nome": f"{r['name']}, {r['admin1']}", "latitude": r["latitude"],
                                  "longitude": r["longitude"]}, ensure_ascii=False), encoding="utf-8")
    print(f"Guardada: {r['name']}, {r['admin1']}")


def main():
    argumentos = sys.argv[1:]
    if len(argumentos) == 2 and argumentos[0] == "configurar":
        try:
            return configurar(argumentos[1])
        except Falha as motivo:
            sys.exit(f"Nada foi guardado: {motivo}.")
    if argumentos == ["semana"]:
        return print(semana(datetime.now()))
    dias = {"hoje": range(1), "amanha": range(1, 2), "semana": range(7)}
    if len(argumentos) == 2 and argumentos[0] == "clima" and argumentos[1] in dias:
        try:
            linhas = clima(datetime.now(), dias[argumentos[1]]).splitlines()
        except Falha as motivo:
            sys.exit(f"Não consegui ver a previsão do tempo: {motivo}.")
        return print(*(linhas if len(linhas) == 1 else ["PRÓXIMOS 7 DIAS", *(f"  {linha}" for linha in linhas)]), sep="\n")
    if argumentos:
        sys.exit(__doc__)
    print(manha(datetime.now()))


if __name__ == "__main__":
    main()
