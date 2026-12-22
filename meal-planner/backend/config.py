"""Caminhos e ajustes. Cada um pode ser trocado por variável de ambiente (usado nos testes)."""
import os
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DADOS = Path(os.environ.get("MEAL_PLANNER_DADOS", RAIZ / "data"))
SEGREDOS = Path(os.environ.get("MEAL_PLANNER_SEGREDOS", Path.home() / ".config/cortana/meal-planner"))
PORTA = int(os.environ.get("MEAL_PLANNER_PORTA", "5180"))
OLLAMA = os.environ.get("MEAL_PLANNER_OLLAMA", "http://127.0.0.1:11434")
