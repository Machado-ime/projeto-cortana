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
    assert {"get_food_log", "search_foods", "log_food", "add_food", "confirm_change", "get_meal_plan", "create_recipe"} <= set(ferramentas) and len(ferramentas) == 22 and "generate_meal_options" not in ferramentas
    assert "colação" in str(ferramentas["create_recipe"].input_schema) and "ceia" in str(ferramentas["log_food"].input_schema)


def test_cria_ficha_que_so_conta_aprovada(ponte, web):
    r = ponte.log_food("2 ovos e 1 pão francês fresquinho", refeicao="café da manhã")
    assert r == {"contou": False, "falta": "ele aprovar na tela, em Nutrição", "fichas": [{
        "nome": "Ovo cozido e pão francês", "refeicao": "café da manhã", "dia": "2026-12-22", "cor": "laranja", "itens": ["Ovo cozido, 2 unidades (90 g)", "Pão francês, 1 unidade (50 g)"],
        "se_aprovar_conta": "281 kcal, 16 g de proteína, 10 g de gordura, 30 g de carboidrato, 1,1 g de fibra"}]}
    d = ponte.get_food_log()
    assert d["total"] == "nada anotado" and "refeicoes" not in d and d["esperando_aprovacao_e_fora_do_total"] == r["fichas"]
    web.post(f'/api/fichas/{web.get("/api/registro").json()["fichas"][0]["id"]}/aprovar')
    web.put("/api/metas", json={"metas": [{"nutriente": "proteina", "minimo": 120}, {"refeicao": "almoço", "nutriente": "kcal", "maximo": 700}]})
    d = ponte.get_food_log()
    assert d["refeicoes"]["café da manhã"]["itens"][1].startswith("Pão francês, 1 unidade (50 g)") and d["metas"] == ["proteína: faltam 104 g"]
    assert d["refeicoes"]["almoço"] == {"metas": ["calorias: restam 700 kcal"]} and "esperando_aprovacao_e_fora_do_total" not in d


def test_o_que_falta_aparece_na_ficha(ponte, web):
    f, = ponte.log_food("1 whey e arroz")["fichas"]
    assert f["cor"] == "vermelha" and f["nao_cadastrados"] == ["whey"] and f["itens"] == ['"whey" não está cadastrado.', "Quanto de Arroz branco cozido?"]
    with pytest.raises(ToolError, match="Não achei nenhum alimento"):
        ponte.log_food("hoje")
    assert web.get("/api/registro").json()["itens"] == 0


def test_cadastra_sem_inventar(ponte):
    r = ponte.add_food("Whey", 30, marca="X", kcal=120, proteina=24, medida="scoop")
    assert r["efeito_previsto"] == {"nome": "Whey", "marca": "X", "em_30_g": "120 kcal, 24 g de proteína, gordura sem valor, carboidrato sem valor, fibra sem valor",
                                    "medidas": "1 scoop = 30 g, 1 porção = 30 g", "fonte": "Cadastrado por você"}
    ponte.confirm_change(r["codigo"])
    assert ponte.search_foods("whey")["alimentos"][0]["marca"] == "X"
    assert ponte.log_food("1 whey")["fichas"][0]["se_aprovar_conta"].startswith("120 kcal, 24 g de proteína, pelo menos 0 g de gordura")
    assert "nada parecido" in ponte.search_foods("xyzxyz")["alimentos"]
    with pytest.raises(ToolError, match="Você já tem"):
        ponte.add_food("Whey", 30, marca="X", kcal=1)
