"""A despensa, as reservas das fichas que esperam e a lista de compras."""
import sqlite3

import pytest
from mcp.server.mcpserver.exceptions import ToolError

from backend.banco import Banco
from conftest import HOJE
from test_ponte import ponte  # noqa: F401

AMANHA, DEPOIS, ONTEM = "2026-12-23", "2026-12-24", "2026-12-21"


def nova(web, nome, ingredientes=(), categoria="Proteínas", **k):
    ings = [dict(zip(("nome", "quantidade", "unidade"), i)) if isinstance(i, tuple) else {"nome": i} for i in ingredientes]
    return web.post("/api/receitas", json={"nome": nome, "categoria": categoria, "ingredientes": ings, **k}).json()["id"]


def programar(web, rid, data=AMANHA, quantidade=1, refeicao="almoço"):
    r = web.post("/api/fichas/adicionar", json={"codigo": f"receita:{rid}", "quantidade": quantidade, "medida": "porção", "refeicao": refeicao, "data": data})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def guardar(web, nome, quantidade, unidade="un", **k):
    return web.post("/api/despensa", json={"itens": [{"nome": nome, "quantidade": quantidade, "unidade": unidade, **k}]}).json()[0]["id"]


estoque = lambda web: {i["nome"]: (i["livre"], i["reservado"], i["unidade"]) for i in web.get("/api/estoque").json()["itens"]}
compras = lambda web: {i["nome"]: (i["quantidade"], i["unidade"]) for i in web.get("/api/compras").json()["itens"]}


def test_reserva_o_que_tem_e_compra_so_o_que_falta(web):
    guardar(web, "arroz", 1, "kg")
    guardar(web, "Ovos", 1)
    rid = nova(web, "Mexido", [("Arroz", 200, "g"), ("Ovo", 2, "un"), ("Água", 1, "l"), "Sal"], porcoes=1)
    f = programar(web, rid)
    assert estoque(web) == {"arroz": (0.8, 0.2, "kg"), "Ovos": (0, 1, "un")}
    assert compras(web) == {"Ovo": (1, "un"), "Sal": (None, None)}  # água não se compra; a gosto só se não houver
    uso = web.get("/api/estoque").json()["itens"][0]["usos"][0]
    assert (uso["nome"], uso["data"], uso["refeicao"], uso["quantidade"]) == ("Mexido", AMANHA, "almoço", 0.2)
    guardar(web, "sal", 1)
    assert "Sal" not in compras(web)
    # as refeições se somam, a mais próxima primeiro
    programar(web, rid, DEPOIS, 5)
    assert estoque(web)["arroz"] == (0, 1, "kg") and compras(web) == {"Ovo": (11, "un"), "Arroz": (200, "g")}
    comprar = {x["id"]: x["comprar"] for d in web.get("/api/calendario").json()["dias"] for x in d["fichas"]}
    assert comprar == {f: ["Ovo"], f + 1: ["Arroz", "Ovo"]}


def test_opcional_reserva_se_houver_mas_nao_se_compra(web):
    rid = web.post("/api/receitas", json={"nome": "Salada fria", "categoria": "Folhas", "rendimento": "1 porção", "ingredientes": [
        {"nome": "Pepino", "quantidade": 1}, {"nome": "Gengibre", "obs": "ralado, opcional"}, {"nome": "Limão", "quantidade": 2, "obs": "Opcional"}]}).json()["id"]
    guardar(web, "Limão", 1)
    f = programar(web, rid)
    assert compras(web) == {"Pepino": (1, "un")} and estoque(web)["Limão"] == (0, 1, "un")
    assert [x["comprar"] for d in web.get("/api/calendario").json()["dias"] for x in d["fichas"] if x["id"] == f] == [["Pepino"]]


def test_mudar_o_dia_ou_excluir_solta_a_reserva(web):
    guardar(web, "Arroz", 500, "g")
    f = programar(web, nova(web, "Arroz solto", [("arroz", 300, "g")], porcoes=1))
    assert estoque(web)["Arroz"] == (200, 300, "g")
    web.patch(f"/api/fichas/{f}", json={"data": ONTEM})  # laranja não reserva: é para os dias que vêm
    assert estoque(web)["Arroz"] == (500, 0, "g")
    web.patch(f"/api/fichas/{f}", json={"data": DEPOIS})
    assert estoque(web)["Arroz"] == (200, 300, "g")
    web.delete(f"/api/fichas/{f}")
    assert estoque(web)["Arroz"] == (500, 0, "g") and compras(web) == {}


def test_confirmar_tira_da_despensa_e_reabrir_devolve(web):
    guardar(web, "Arroz", 500, "g", validade="2027-01-10")
    guardar(web, "Ovo", 2)
    f = programar(web, nova(web, "Mexido", [("arroz", 300, "g"), ("ovo", 2, "un"), "sal"], porcoes=1), HOJE.isoformat())
    assert web.post(f"/api/fichas/{f}/aprovar").status_code == 200
    assert estoque(web) == {"Arroz": (200, 0, "g")} and compras(web) == {}
    web.post(f"/api/fichas/{f}/reabrir")
    assert estoque(web) == {"Arroz": (200, 300, "g"), "Ovo": (0, 2, "un")}
    assert web.get("/api/despensa").json()[0]["validade"] == "2027-01-10"
    web.post(f"/api/fichas/{f}/aprovar")
    item = web.get("/api/registro").json()["refeicoes"][2]["itens"][0]
    web.patch(f'/api/registro/{item["id"]}', json={"quantidade": 0.5})  # comeu só metade
    assert estoque(web) == {"Arroz": (350, 0, "g"), "Ovo": (1, 0, "un")}
    web.delete(f'/api/registro/{item["id"]}')
    assert estoque(web) == {"Arroz": (500, 0, "g"), "Ovo": (2, 0, "un")}


def test_o_que_ja_estava_no_registro_nao_mexe_na_despensa(web, tmp_path):
    guardar(web, "Banana", 3)
    x = web.post("/api/registro", json={"itens": [{"codigo": "taco:182", "quantidade": 1, "medida": "unidade"}]}).json()["itens"][0]
    assert estoque(web)["Banana"] == (2, 0, "un")
    with Banco(tmp_path / "dados").escrita() as c:
        c.execute("UPDATE registros SET baixa = NULL")  # anotado antes desta versão
    web.patch(f'/api/registro/{x["id"]}', json={"quantidade": 2})
    web.delete(f'/api/registro/{x["id"]}')
    assert estoque(web)["Banana"] == (2, 0, "un")


def test_comprado_entra_na_despensa_ja_reservado(web):
    programar(web, nova(web, "Mexido", [("arroz", 300, "g"), ("azeite", 1, "colher de chá"), "sal"], porcoes=1))
    itens = {i["nome"]: i for i in web.get("/api/compras").json()["itens"]}
    assert itens["azeite"]["unidade"] == "colher de chá" and itens["arroz"]["usos"][0]["nome"] == "Mexido"
    r = web.post("/api/compras/comprar", json={"id": itens["arroz"]["id"], "quantidade": 1, "unidade": "kg"}).json()
    assert r["comprado"]["quantidade"] == 1 and [i["nome"] for i in r["comprados"]] == ["arroz"]
    for n in ("azeite", "sal"):  # sem medida de compra: entra 1 unidade, e ter em casa basta
        web.post("/api/compras/comprar", json={"id": itens[n]["id"]})
    assert estoque(web) == {"arroz": (0.7, 0.3, "kg"), "azeite": (1, 0, "un"), "sal": (1, 0, "un")} and compras(web) == {}
    assert web.post("/api/compras/comprar", json={"id": itens["arroz"]["id"]}).status_code == 404  # tocar duas vezes não compra duas
    web.post(f'/api/compras/{r["comprado"]["id"]}/desfazer')
    assert "arroz" not in estoque(web) and compras(web) == {"arroz": (300, "g")}


def test_acrescentar_a_mao(web):
    web.post("/api/compras", json={"nome": "Detergente"})
    web.post("/api/compras", json={"nome": "Leite", "quantidade": 2, "unidade": "l"})
    i = {x["nome"]: x["id"] for x in web.get("/api/compras").json()["itens"]}
    r = web.post("/api/compras/comprar", json={"id": i["Leite"]}).json()
    assert estoque(web)["Leite"] == (2, 0, "l")
    web.post(f'/api/compras/{r["comprado"]["id"]}/desfazer')
    assert compras(web) == {"Detergente": (None, None), "Leite": (2, "l")}
    assert web.delete(f'/api/compras/{i["Detergente"]}').status_code == 200 and web.delete("/api/compras/falta:x").status_code == 404
    assert compras(web) == {"Leite": (2, "l")}


def test_pronto_vale_como_receita_e_como_alimento(web):
    rid = nova(web, "Iogurte da marca", categoria="Prontos", rendimento="1 garrafa")
    f = programar(web, rid, HOJE.isoformat())
    assert compras(web) == {"Iogurte da marca": (1, "un")}
    sem = {a["nome"]: a["codigo"] for a in web.get("/api/estoque").json()["sem"]}
    assert sem == {"Iogurte da marca": f"receita:{rid}"}
    guardar(web, "Iogurte da marca", 2)
    assert estoque(web) == {"Iogurte da marca": (1, 1, "un")} and compras(web) == {}
    assert web.get("/api/estoque").json()["sem"] == [] and web.get("/api/estoque").json()["itens"][0]["alimento"]["codigo"] == f"receita:{rid}"
    web.post(f"/api/fichas/{f}/aprovar")
    assert estoque(web) == {"Iogurte da marca": (1, 0, "un")}


def test_pronto_com_ingredientes_usa_o_que_ja_esta_feito(web):
    rid = nova(web, "Molho da casa", [("mostarda", 100, "g")], "Prontos", porcoes=1)
    programar(web, rid)
    assert compras(web) == {"mostarda": (100, "g")}
    guardar(web, "Molho da casa", 1)
    assert compras(web) == {} and estoque(web) == {"Molho da casa": (0, 1, "un")}


def test_converte_medidas_e_avisa_quando_nao_sabe(web):
    guardar(web, "Manteiga", 200, "g")
    guardar(web, "Granola", 1, "pacote")
    programar(web, nova(web, "Pão na chapa", [("manteiga", 1, "colher de sopa"), ("granola", 30, "g"), ("alho", 2, "dente")], porcoes=1))
    livre, reservado, _ = estoque(web)["Manteiga"]
    assert 5 < reservado < 40 and livre + reservado == pytest.approx(200)
    itens = {i["nome"]: i for i in web.get("/api/compras").json()["itens"]}
    assert set(itens) == {"granola", "alho"} and itens["granola"]["notas"] == ["1 pacote em casa, mas não sei comparar com g; confira"]


def test_vencido_nao_conta_para_o_dia(web):
    guardar(web, "Leite", 1, "l", validade=AMANHA)
    rid = nova(web, "Vitamina", [("leite", 200, "ml")], porcoes=1)
    programar(web, rid, AMANHA)
    assert compras(web) == {}
    programar(web, rid, DEPOIS)
    assert compras(web) == {"leite": (200, "ml")} and estoque(web)["Leite"] == (0.8, 0.2, "l")
    assert web.get("/api/compras").json()["itens"][0]["notas"] == ["1 l em casa, vencido"]


def test_receita_da_porcoes_e_faixa(web):
    r = web.post("/api/receitas", json={"nome": "Purê", "categoria": "Legumes", "rendimento": "4 porções", "ingredientes": [{"nome": "Batata", "quantidade": 600, "ate": 800, "unidade": "g"}, {"nome": "Leite", "quantidade": 0.5, "unidade": "l"}]}).json()
    programar(web, r["id"], quantidade=2)
    assert compras(web) == {"Batata": (400, "g"), "Leite": (250, "ml")}


def test_frase_de_amanha_tambem_reserva(web):
    guardar(web, "Ovos", 12)
    web.post("/api/fichas", json={"texto": "2 ovos cozidos e 1 whey", "data": AMANHA, "refeicao": "lanche"})
    assert estoque(web)["Ovos"] == (10, 2, "un") and compras(web) == {"whey": (1, "un")}


def test_alimento_tem_nome_foto_e_a_lista_antiga(web):
    rid = nova(web, "Couve assada", [("Couve-flor", 1, "un"), "Páprica"], "Legumes")
    a = {x["nome"]: x for x in web.get("/api/comidas").json()}
    assert a["Couve-flor"]["detalhe"] == "taco:117" and a["Páprica"]["detalhe"] is None and a["Couve-flor"]["foto"] is None
    codigo = a["Páprica"]["codigo"]
    assert web.put(f"/api/fotos/{codigo}", content=b"\xff\xd8\xff" + b"0" * 20).status_code == 200
    assert web.get(f"/api/fotos/{codigo}").status_code == 200 and web.get("/api/exportar").status_code == 200
    ings = web.get(f"/api/receitas/{rid}").json()["ingredientes"]
    assert ings[1]["alimento"]["foto"] and ings[0]["alimento"]["codigo"].startswith("comida:")
    assert web.delete(f"/api/fotos/{codigo}").status_code == 200 and web.put("/api/fotos/comida:999", content=b"\xff\xd8\xff").status_code == 404
    web.patch(f"/api/receitas/{rid}", json={"ingredientes": ings and [{"nome": "Brócolis", "quantidade": 1}]})
    assert "Brócolis" in {x["nome"] for x in web.get("/api/comidas").json()}


def test_versao_7_ganha_os_alimentos_das_receitas(web, tmp_path):
    nova(web, "Mexido", [("Arroz", 1, "g"), "Água"])
    guardar(web, "Feijão", 1, "kg")
    b = Banco(tmp_path / "dados").fazer_backup("teste")
    c = sqlite3.connect(b)
    c.executescript("DROP TABLE comidas; DROP TABLE compras; ALTER TABLE registros DROP COLUMN baixa; PRAGMA user_version = 7;")
    c.close()
    assert web.post(f"/api/backups/{b.name}/restaurar").status_code == 200
    assert [a["nome"] for a in web.get("/api/comidas").json()] == ["Arroz", "Feijão"] and estoque(web) == {"Feijão": (1, 0, "kg")}


def test_a_cortana_programa_e_compra_com_aprovacao(ponte, web):  # noqa: F811
    rid = nova(web, "Mexido", [("arroz", 300, "g")], porcoes=1, tipo="jantar")
    r = ponte.save_meal_plan([ponte.ItemPlano(receita_id=rid, data=AMANHA)])
    visto = {"refeicoes": [{"nome": "Mexido", "refeicao": "jantar", "dia": AMANHA, "falta_comprar": ["arroz"]}]}
    assert r["gravado"] is False and r["efeito_previsto"] == visto and ponte.get_meal_plan() == {"refeicoes": []}
    ponte.confirm_change(r["codigo"])
    assert ponte.get_meal_plan() == visto and web.get("/api/calendario").json()["dias"][2]["fichas"][0]["cor"] == "amarela"
    item = ponte.get_shopping_list()["secoes"]["Mercearia"][0]
    assert item["para"] == [f"Mexido, {AMANHA}"] and ponte.generate_shopping_list() == ponte.get_shopping_list()
    c = ponte.mark_shopping_item_purchased(item["item_id"], 1, "kg")
    assert c["efeito_previsto"] == {"comprou": "arroz", "entra_na_despensa": "1 kg"} and estoque(web) == {}
    ponte.confirm_change(c["codigo"])
    assert ponte.get_pantry()["itens"][0]["reservado"] == "0.3 kg" and ponte.get_shopping_list()["pendentes"] == 0
    with pytest.raises(ToolError, match="já passou"):
        ponte.save_meal_plan([ponte.ItemPlano(receita_id=rid, data=ONTEM)])
    for f in (ponte.store_purchases, ponte.register_cooked_meal):
        with pytest.raises(ToolError):
            f(1)
