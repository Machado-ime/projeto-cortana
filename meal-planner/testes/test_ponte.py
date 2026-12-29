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
    assert r == {"contou": False, "falta": "ele confirmar na tela, em Nutrição", "fichas": [{
        "nome": "Ovo cozido e pão francês", "refeicao": "café da manhã", "dia": "2026-12-22", "cor": "amarela", "itens": ["Ovo cozido, 2 unidades (90 g)", "Pão francês, 1 unidade (50 g)"]}]}
    d = ponte.get_food_log()
    assert d["refeicoes"] == "nada anotado" and d["esperando_aprovacao"] == r["fichas"]
    web.post(f'/api/fichas/{web.get("/api/registro").json()["fichas"][0]["id"]}/aprovar')
    web.put("/api/metas", json={"metas": [{"nutriente": "proteina", "minimo": 120}]})  # guardada, mas a Cortana não a vê
    assert ponte.get_food_log() == {"data": "2026-12-22", "refeicoes": {"café da manhã": ["Ovo cozido, 2 unidades (90 g)", "Pão francês, 1 unidade (50 g)"]}}


def test_a_cortana_nao_ve_nutrientes(ponte):
    visto = f'{ponte.search_foods("ovo cozido")} {ponte.search_foods("arroz")} {asyncio.run(s.mcp.list_tools())}'.lower()
    visto = visto.replace("proteínas", "")  # é o nome de uma categoria de receita
    assert "ovo cozido" in visto and not any(p in visto for p in ("kcal", "caloria", "proteina", "proteína", "gordura", "carboidrato", "nutriente", "metas"))


def test_o_que_falta_aparece_na_ficha(ponte, web):
    f, = ponte.log_food("1 whey e arroz")["fichas"]
    assert f["cor"] == "vermelha" and f["nao_cadastrados"] == ["whey"] and f["itens"] == ['"whey" não está cadastrado.', "Quanto de Arroz branco cozido?"]
    with pytest.raises(ToolError, match="Não achei nenhum alimento"):
        ponte.log_food("hoje")
    assert web.get("/api/registro").json()["itens"] == 0


def test_cadastra_sem_inventar(ponte):
    r = ponte.add_food("Whey", marca="X", medida="scoop", medida_vale=30)
    assert r["efeito_previsto"] == {"nome": "Whey", "marca": "X", "medidas": "1 scoop = 30 g", "fonte": "Cadastrado por você"}
    ponte.confirm_change(r["codigo"])
    assert ponte.search_foods("whey")["alimentos"][0]["marca"] == "X"
    assert ponte.log_food("1 whey")["fichas"][0]["itens"] == ["Whey, 1 scoop (30 g)"]
    with pytest.raises(ToolError, match="quanto vale 1 pote"):
        ponte.add_food("Iogurte", medida="pote")
    assert "nada parecido" in ponte.search_foods("xyzxyz")["alimentos"]
    with pytest.raises(ToolError, match="Você já tem"):
        ponte.add_food("Whey", marca="X")


def test_a_cortana_salva_a_ficha_da_receita(ponte, web):
    r = ponte.create_recipe("Couve", "Legumes", [s.Ingrediente(nome="Leite", quantidade=2, ate=3, unidade="colher de sopa", obs="morno"), s.Ingrediente(nome="Sal")], ["Asse."], "2 a 3 porções", "20 minutos")
    assert r["gravado"] is False and r["efeito_previsto"]["ingredientes"] == ["Leite: 2 a 3 colher de sopa (morno)", "Sal: a gosto"]
    ponte.confirm_change(r["codigo"])
    ponte.confirm_change(ponte.create_recipe("Iogurte", "Prontos")["codigo"])
    web.post("/api/receitas/1/comentarios", json={"texto": "Mais sal."})
    assert ponte.get_recipe(1)["comentarios"] == ["2026-12-22: Mais sal."] and "ingredientes" not in ponte.get_recipe(2)
    assert [x["ficha"] for x in ponte.search_recipes(categoria="Prontos")["receitas"]] == ["REC-0002"]
    ponte.confirm_change(ponte.update_recipe(1, tempo="25")["codigo"])
    assert ponte.get_recipe(1)["tempo"] == "25 min" and ponte.get_recipe(1)["comentarios"]
