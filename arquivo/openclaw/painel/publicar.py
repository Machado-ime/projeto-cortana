"""Publica o painel da Cortana no dashboard do OpenClaw.

Uso (dentro da pasta do projeto):

    python3 painel/publicar.py

O que ele faz, em ordem:
  1. lê o arquivo cortana-painel.html;
  2. pede ao OpenClaw para gravar esse conteúdo no widget "cortana-painel";
  3. confere se o widget ficou mesmo no dashboard.

Rodar de novo ATUALIZA o mesmo widget, porque o nome é sempre igual.
Não usa IA e não gasta o seu plano. Também não lida com senha nem token:
quem cuida disso é o próprio comando "openclaw".
"""

import json
import shutil
import subprocess
import sys
from pathlib import Path

CONVERSA = "agent:main:cortana"  # a conversa dona do dashboard
NOME = "cortana-painel"          # nome estável: não mude, senão vira outro widget
ARQUIVO = Path(__file__).with_name("cortana-painel.html")


def chamar(metodo, parametros):
    """Pede algo ao OpenClaw e devolve a resposta como dicionário."""
    programa = shutil.which("openclaw") or str(Path.home() / ".npm-global/bin/openclaw")
    resposta = subprocess.run(
        [programa, "gateway", "call", metodo, "--json", "--params", json.dumps(parametros)],
        capture_output=True,
        text=True,
    )
    if resposta.returncode != 0:
        sys.exit(f"O OpenClaw recusou '{metodo}':\n{resposta.stdout}{resposta.stderr}")
    return json.loads(resposta.stdout)


def main():
    chamar("board.widget.put", {
        "sessionKey": CONVERSA,
        "name": NOME,
        "title": "Cortana",
        "content": {"kind": "html", "html": ARQUIVO.read_text(encoding="utf-8")},
        "presentation": "full-bleed",      # sem moldura em volta
        "placement": {"size": "full"},     # ocupa o dashboard inteiro
    })

    quadro = chamar("board.get", {"sessionKey": CONVERSA})
    widget = next((w for w in quadro["widgets"] if w["name"] == NOME), None)
    if widget is None:
        sys.exit("O widget não apareceu no dashboard.")
    print(f"Painel publicado: {NOME}, revisão {widget['revision']}.")


if __name__ == "__main__":
    main()
