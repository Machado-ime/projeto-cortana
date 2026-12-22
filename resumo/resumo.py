#!/usr/bin/env python3
"""Resumo da manhã do Cortana: junta agenda de hoje, tarefas abertas e clima.

Uso:
  resumo.py                          mostra os três, sem mudar nada
  resumo.py configurar "Cidade, Estado"  guarda a cidade do clima (uma vez)
"""

# Não usa IA. Só reúne os dados; quem escreve o resumo é a Cortana.
import json
import os
import subprocess  # roda outro programa e lê o que ele escreveu
import sys
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

PROJETO = Path(__file__).resolve().parent.parent
CIDADE = Path(os.environ.get("CORTANA_CIDADE") or Path.home() / ".config" / "cortana" / "cidade.json")
DIAS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]

# Códigos de tempo da Organização Meteorológica Mundial, usados pelo Open-Meteo.
CEU = {
    0: "céu limpo", 1: "quase sem nuvens", 2: "parcialmente nublado", 3: "nublado",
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


# ---------- 1. As três fontes ----------


def rodar(script, comando):
    """Roda um dos scripts da Cortana e devolve o que ele mostrou."""
    try:
        r = subprocess.run([sys.executable, str(PROJETO / script), comando],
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


def clima(hoje):
    if not CIDADE.exists():
        raise Falha('a cidade não foi configurada (resumo.py configurar "Cidade, Estado")')
    try:
        c = json.loads(CIDADE.read_text(encoding="utf-8"))
        consulta = urllib.parse.urlencode({
            "latitude": c["latitude"], "longitude": c["longitude"], "timezone": "auto", "forecast_days": 1,
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        })
        nome = c["nome"]
    except (ValueError, KeyError, TypeError):
        raise Falha("o arquivo da cidade está danificado") from None
    dados = buscar(f"https://api.open-meteo.com/v1/forecast?{consulta}")
    try:
        d = {campo: valores[0] for campo, valores in dados["daily"].items()}
        if d["time"] != hoje.isoformat():
            raise Falha("a previsão recebida não é de hoje")
        chuva = d["precipitation_probability_max"]
        return (f"{nome}: {CEU.get(d['weather_code'], 'condição não informada')}, "
                f"mínima {d['temperature_2m_min']:.0f} °C, máxima {d['temperature_2m_max']:.0f} °C, "
                + (f"chance de chuva {chuva}%" if chuva is not None else "chance de chuva não informada"))
    except (KeyError, IndexError, TypeError, AttributeError):
        raise Falha("a previsão veio em um formato inesperado") from None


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


# ---------- 3. Configurar a cidade ----------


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
    if argumentos:
        sys.exit(__doc__)
    agora = datetime.now()
    print(montar(agora, [
        ("AGENDA DE HOJE", lambda: rodar("agenda/agenda.py", "hoje")),
        ("TAREFAS ABERTAS", lambda: rodar("tarefas/tarefas.py", "listar")),
        ("CLIMA DE HOJE", lambda: clima(agora.date())),
    ]))


if __name__ == "__main__":
    main()
