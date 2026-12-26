import sys
from datetime import date, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from backend.api import criar_app  # noqa: E402
from backend.banco import Banco  # noqa: E402
from backend.ia import IAIndisponivel  # noqa: E402
from backend.servico import Planner  # noqa: E402

HOJE = date(2026, 12, 22)  # uma terça-feira
AGORA = datetime(2026, 12, 22, 12, 30)


class IAFalsa:
    """Responde o que o teste mandar, sem modelo."""

    def __init__(self):
        self.ligada, self.respostas, self.pedidos = True, [], []

    def modelos(self):
        if not self.ligada:
            raise IAIndisponivel("A IA local está desligada.")
        return ["qwen3.5:4b", "gemma4:e2b"]

    def pedir(self, modelo, mensagem, formato, criatividade=0.7, limite=0):
        self.modelos()
        self.pedidos.append(mensagem)
        r = self.respostas.pop(0) if self.respostas else {}
        return r(mensagem) if callable(r) else r


@pytest.fixture
def ia():
    return IAFalsa()


@pytest.fixture
def planner(tmp_path):
    return Planner(Banco(tmp_path / "dados"), lambda: HOJE)


@pytest.fixture
def app(tmp_path, ia):
    return criar_app(tmp_path / "dados", tmp_path / "segredos", 5180, ia, lambda: HOJE, lambda: AGORA)


@pytest.fixture
def web(app):
    """O navegador: abre a página, ganha o cookie e usa a API."""
    with TestClient(app, base_url="http://localhost:5180") as c:
        c.get("/")
        yield c


@pytest.fixture
def cortana(app, web, tmp_path):
    chave = (tmp_path / "segredos/cortana.token").read_text()
    return TestClient(app, base_url="http://127.0.0.1:5180", headers={"Authorization": f"Bearer {chave}"})


def receita(nome="Frango com arroz", tipo="jantar", porcoes=2, ingredientes=None, **k):
    ings = ingredientes or [("peito de frango", 300, "g"), ("arroz", 200, "g")]
    return {"nome": nome, "tipo": tipo, "porcoes": porcoes, "ingredientes": [dict(zip(("nome", "quantidade", "unidade"), i)) for i in ings],
            "passos": ["Cozinhe tudo."], **k}
