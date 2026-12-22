"""A porta da Cortana, com a API de verdade por trás e sem rede."""
import asyncio

import pytest
from mcp.server.mcpserver.exceptions import ToolError

from ponte_mcp import servidor as s


@pytest.fixture
def ponte(cortana, monkeypatch):
    def pedir(metodo, url, json=None, headers=None, params=None, **_):
        return cortana.request(metodo, url.split("5180", 1)[1], json=json, params=params)

    monkeypatch.setattr(s.httpx, "request", pedir)
    monkeypatch.setattr(s, "_chave", lambda: "")
    monkeypatch.setattr(s.config, "PORTA", 5180)
    return s


def test_ferramentas_e_refeicoes():
    ferramentas = {t.name: t for t in asyncio.run(s.mcp.list_tools())}
    assert {"get_food_log", "search_foods", "log_food", "add_food", "confirm_change", "get_meal_plan", "create_recipe"} <= set(ferramentas) and len(ferramentas) == 26
    assert "colação" in str(ferramentas["create_recipe"].input_schema) and "ceia" in str(ferramentas["log_food"].input_schema)


def test_registra_so_depois_de_confirmar(ponte, web):
    r = ponte.log_food("2 ovos e 1 pão francês fresquinho", refeicao="café da manhã")
    assert r["precisa_confirmar"] and not r["gravado"]
    assert r["efeito_previsto"] == {
        "dia": "22/12/2026", "comeu": ["Café da manhã: Ovo cozido, 2 unidades (90 g): 131 kcal, 12 g de proteína, 8,6 g de gordura",
                                       "Café da manhã: Pão francês, 1 unidade (50 g): 150 kcal, 4 g de proteína, 1,6 g de gordura"],
        "atenção": ['Em "1 pão francês fresquinho", não considerei "fresquinho".'],
        "o_dia_fica_com": "281 kcal, 16 g de proteína, 10 g de gordura, 30 g de carboidrato, 1,1 g de fibra"}
    assert ponte.get_food_log() == {"data": "2026-12-22", "total": "nada anotado"}
    assert ponte.confirm_change(r["codigo"]) == {"gravado": True}
    web.put("/api/metas", json={"metas": [{"nutriente": "proteina", "minimo": 120}, {"refeicao": "almoço", "nutriente": "kcal", "maximo": 700}]})
    d = ponte.get_food_log()
    assert d["refeicoes"]["café da manhã"]["itens"][1].startswith("Pão francês, 1 unidade (50 g)") and d["metas"] == ["proteína: faltam 104 g"]
    assert d["refeicoes"]["almoço"] == {"metas": ["calorias: restam 700 kcal"]}


def test_duvida_vira_pergunta(ponte, web):
    r = ponte.log_food("1 whey e arroz")
    assert not r["gravado"] and [p["trecho"] for p in r["perguntas"]] == ["1 whey", "arroz"] and "codigo" not in r
    assert ponte.log_food("hoje") == {"gravado": False, "instrucao": "Não achei nenhum alimento na frase."}
    assert web.get("/api/registro").json()["itens"] == 0


def test_cadastra_sem_inventar(ponte):
    r = ponte.add_food("Whey", 30, marca="X", kcal=120, proteina=24, medida="scoop")
    assert r["efeito_previsto"] == {"nome": "Whey", "marca": "X", "em_30_g": "120 kcal, 24 g de proteína, gordura sem valor, carboidrato sem valor, fibra sem valor",
                                    "medidas": "1 scoop = 30 g, 1 porção = 30 g", "fonte": "Cadastrado por você"}
    ponte.confirm_change(r["codigo"])
    assert ponte.search_foods("whey")["alimentos"][0]["marca"] == "X"
    assert ponte.log_food("1 whey")["efeito_previsto"]["o_dia_fica_com"].startswith("120 kcal, 24 g de proteína, pelo menos 0 g de gordura")
    assert "nada parecido" in ponte.search_foods("xyzxyz")["alimentos"]
    with pytest.raises(ToolError, match="Você já tem"):
        ponte.add_food("Whey", 30, marca="X", kcal=1)
