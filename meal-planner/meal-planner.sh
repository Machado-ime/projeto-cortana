#!/usr/bin/env bash
# Instala, liga, desliga e consulta o Meal Planner. Uso: ./meal-planner.sh ajuda
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
unset PYTHONPATH
UNIDADES="$HOME/.config/systemd/user"
MODELO="${MODELO:-gemma4:e2b}"

case "${1:-ajuda}" in
  instalar)
    [ -d .venv ] || python3 -m venv --without-pip .venv
    pip --python .venv/bin/python install --quiet --require-virtualenv -r requisitos.txt
    mkdir -p "$UNIDADES" && cp servicos/*.service "$UNIDADES/"
    systemctl --user daemon-reload
    systemctl --user enable --now ollama meal-planner
    [ -x "$HOME/.local/ollama/bin/ollama" ] && "$HOME/.local/ollama/bin/ollama" pull "$MODELO"
    ;;
  ligar) systemctl --user start ollama meal-planner && echo "Pronto: http://localhost:5180" ;;
  desligar) systemctl --user stop meal-planner ollama && echo "Meal Planner e IA local desligados. Seus dados continuam guardados." ;;
  reiniciar) systemctl --user restart meal-planner ;;
  estado)
    for s in meal-planner ollama; do printf '%-14s %s\n' "$s" "$(systemctl --user is-active "$s" || true)"; done
    curl -s -o /dev/null -m 3 -w 'tela           %{http_code}\n' http://localhost:5180/ || true
    ;;
  registro) journalctl --user -u meal-planner -n "${2:-50}" --no-pager ;;
  testar) .venv/bin/python -m pytest ;;
  *) echo "Uso: ./meal-planner.sh instalar | ligar | desligar | reiniciar | estado | registro | testar" ;;
esac
