"""Fichas e agente: amarela espera, laranja espera de um dia que passou, vermelha diz o que falta, verde conta. A resposta do modelo é inventada aqui."""
import json
from datetime import datetime

import pytest
from conftest import receita
from fastapi.testclient import TestClient

from backend.agente import ESQUEMA
from backend.api import criar_app

REFEICAO = "almoço"


def frase(web, texto, **mais):
    r = web.post("/api/fichas", json={"texto": texto, **mais})
    assert r.status_code == 200, r.json()
    return r.json()["fichas"]


def dia(web):
    return web.get("/api/registro").json()


def item(alimento, codigo=None, q=1, medida=None, dita=None, certeza="certa", outros=(), trecho=None):
    return {"trecho": trecho or alimento, "alimento": alimento, "codigo": codigo, "certeza": certeza, "outros": list(outros), "quantidade": q, "medida": medida, "medida_dita": dita}


def pelo_agente(cliente, texto, resposta, **mais):
    """O caminho inteiro da Cortana: pedido, resposta do modelo e fichas."""
    p = cliente.post("/api/agente/pedido", json={"texto": texto, **mais}).json()
    r = cliente.post(f'/api/agente/{p["id"]}/resposta', json={"resposta": resposta if isinstance(resposta, str) else json.dumps(resposta), "modelo": "falso", "ms": 1200})
    return p, r, cliente.post("/api/fichas", json={"interpretacao": p["id"]})


def historico(web):
    return [json.loads(x) for x in web.get("/api/agente/historico").text.splitlines()]


def codigo_de(web, nome):
    return next(a["codigo"] for a in web.get("/api/alimentos", params={"busca": nome}).json() if a["nome"] == nome)


def test_so_conta_depois_de_aprovada(web):
    f, = frase(web, "2 ovos e 1 pão francês")
    assert (f["cor"], f["estado"], f["nome"], f["refeicao"], f["pronta"], f["por"]) == ("amarela", "aguardando", "Ovo cozido e pão francês", REFEICAO, True, "regras")
    assert round(f["total"]["kcal"]) == 281 and [i["quanto"] for i in f["itens"]] == ["2 unidades (90 g)", "1 unidade (50 g)"]
    d = dia(web)
    assert d["itens"] == 0 and d["total"]["kcal"] == 0 and [x["cor"] for x in d["fichas"]] == ["amarela"] and all(s["itens"] == 0 for s in d["semana"])
    r = web.post(f'/api/fichas/{f["id"]}/aprovar').json()
    assert round(r["total_do_dia"]["kcal"]) == 281 and r["ficha"]["cor"] == "verde" and {i["ficha"] for i in r["itens"]} == {f["id"]}
    assert web.post(f'/api/fichas/{f["id"]}/aprovar').status_code == 409  # dois cliques não contam em dobro
    assert dia(web)["itens"] == 2


def test_vermelha_diz_o_que_falta_e_recarrega(web):
    f, = frase(web, "2 ovos e 200 ml de suco de seriguela")
    assert (f["cor"], f["faltando"], f["pronta"]) == ("vermelha", ["suco de seriguela"], False)
    assert f["itens"][1]["pergunta"] == '"suco de seriguela" não está cadastrado.'
    r = web.post(f'/api/fichas/{f["id"]}/aprovar')
    assert r.status_code == 409 and "suco de seriguela" in r.json()["erro"]
    f = web.post(f'/api/fichas/{f["id"]}/recarregar').json()
    assert f["cor"] == "vermelha"  # ainda não cadastrou: continua, e pode tentar quantas vezes quiser
    web.post("/api/alimentos", json={"nome": "Bolo de seriguela", "base": 100, "kcal": 300})
    assert web.post(f'/api/fichas/{f["id"]}/recarregar').json()["cor"] == "vermelha"  # outra comida não serve
    web.post("/api/alimentos", json={"nome": "Suco de seriguela integral", "marca": "X", "base": 200, "unidade": "ml", "kcal": 90})
    assert dia(web)["fichas"][0]["cor"] == "vermelha"  # quem procura de novo é o botão
    f = web.post(f'/api/fichas/{f["id"]}/recarregar').json()
    assert (f["cor"], f["pronta"], f["itens"][1]["quanto"], f["itens"][1]["valores"]["kcal"]) == ("amarela", True, "200 ml", 90)
    assert f["total"]["faltam"]["proteina"] == 1  # o que o rótulo não diz continua faltando, não vira zero
    assert web.post(f'/api/fichas/{f["id"]}/aprovar').json()["ficha"]["cor"] == "verde"


def test_tirar_o_que_falta_tambem_resolve(web):
    f, = frase(web, "2 ovos e 1 xyzxyz")
    assert f["cor"] == "vermelha" and web.delete(f'/api/fichas/{f["id"]}/itens/2').json()["cor"] == "amarela"
    assert web.delete(f'/api/fichas/{f["id"]}/itens/1').status_code == 422


def test_quantidade_que_ninguem_disse_fica_em_branco(web):
    f, = frase(web, "arroz e 1 banana")
    a = f["itens"][0]
    assert (f["cor"], f["pronta"], a["quantidade"], a["falta"], a["costume"]) == ("amarela", False, None, "quantidade", None)
    assert "Quanto de Arroz" in web.post(f'/api/fichas/{f["id"]}/aprovar').json()["erro"]
    f = web.patch(f'/api/fichas/{f["id"]}/itens/1', json={"quantidade": 100, "medida": "g"}).json()
    assert f["pronta"] and f["itens"][0]["quanto"] == "100 g"
    web.post(f'/api/fichas/{f["id"]}/aprovar')
    g, = frase(web, "arroz")
    assert g["itens"][0]["costume"]["texto"] == "100 g" and g["itens"][0]["quantidade"] is None


def test_mudar_a_ficha(web):
    f, = frase(web, "2 ovos")
    u = f'/api/fichas/{f["id"]}'
    assert web.patch(u, json={"nome": "Lanche rápido", "refeicao": "lanche", "data": "2026-12-21"}).json()["nome"] == "Lanche rápido"
    assert dia(web)["fichas"] == [] and dia(web)["esperando"] == [{"data": "2026-12-21", "fichas": 1}]  # não fica esquecida
    assert web.patch(u, json={"data": "2026-12-25"}).json()["cor"] == "amarela"  # ainda vem: espera, mas não dá para confirmar
    r = web.post(u + "/aprovar")
    assert r.status_code == 409 and "ainda não chegou" in r.json()["erro"]
    assert web.patch(u, json={"data": "2026-12-21"}).json()["cor"] == "laranja"
    f = web.post(u + "/itens", json={"codigo": codigo_de(web, "Banana-prata")}).json()
    assert [i["falta"] for i in f["itens"]] == [None, "quantidade"]
    assert web.patch(u + "/itens/2", json={"quantidade": 1, "medida": "balde"}).status_code == 422
    assert web.patch(u + "/itens/2", json={"quantidade": 1}).json()["pronta"]
    assert web.patch(u + "/itens/9", json={"quantidade": 1}).status_code == 404
    r = web.post(u + "/aprovar").json()
    assert r["data"] == "2026-12-21" and [i["refeicao"] for i in r["itens"]] == ["lanche"] * 2
    assert web.patch(u, json={"nome": "x"}).status_code == 409


def test_adicionar_receita_espera_a_confirmacao(tmp_path):
    agora = [datetime(2026, 12, 22, 12, 30)]
    with TestClient(criar_app(tmp_path / "d", tmp_path / "s", 5180, lambda: agora[0].date(), lambda: agora[0]), base_url="http://localhost:5180") as web:
        web.get("/")
        codigo = f'receita:{web.post("/api/receitas", json=receita("Sopa de teste")).json()["id"]}'
        por = lambda data, **mais: web.post("/api/fichas/adicionar", json={"codigo": codigo, "quantidade": 1, "medida": "porção", "refeicao": "jantar", "data": data} | mais)
        ver = lambda data: web.get("/api/registro", params={"data": data}).json()
        ontem, hoje, amanha = (por(d).json() for d in ("2026-12-21", None, "2026-12-23"))
        assert [(f["data"], f["cor"], f["nome"], f["pronta"]) for f in (ontem, hoje, amanha)] == [
            ("2026-12-21", "laranja", "Sopa de teste", True), ("2026-12-22", "amarela", "Sopa de teste", True), ("2026-12-23", "amarela", "Sopa de teste", True)]
        assert all(s["itens"] == 0 for s in dia(web)["semana"]) and [f["id"] for f in ver("2026-12-23")["fichas"]] == [amanha["id"]]
        assert web.post(f'/api/fichas/{amanha["id"]}/aprovar').status_code == 409
        assert web.post(f'/api/fichas/{ontem["id"]}/aprovar').json()["ficha"]["cor"] == "verde" and len(ver("2026-12-21")["refeicoes"][4]["itens"]) == 1
        # a noite não acaba à meia-noite: só às 4h o dia passa, e nada conta sozinho
        agora[0] = datetime(2026, 12, 23, 3, 59)
        assert [ver(d)["fichas"][0]["cor"] for d in ("2026-12-22", "2026-12-23")] == ["amarela", "amarela"]
        assert web.post(f'/api/fichas/{amanha["id"]}/aprovar').status_code == 409
        agora[0] = datetime(2026, 12, 23, 4)
        assert [ver(d)["fichas"][0]["cor"] for d in ("2026-12-22", "2026-12-23")] == ["laranja", "amarela"] and ver("2026-12-22")["itens"] == ver("2026-12-23")["itens"] == 0
        assert [web.post(f'/api/fichas/{f["id"]}/aprovar').json()["ficha"]["cor"] for f in (hoje, amanha)] == ["verde", "verde"]
        assert [por(None, **ruim).status_code for ruim in ({"medida": "balde"}, {"quantidade": 0}, {"codigo": "receita:99"})] + [por("amanhã").status_code] == [422, 422, 404, 422]


def test_calendario_de_ontem_aos_proximos_cinco_dias(web, cortana):
    ovo = codigo_de(web, "Ovo cozido")
    por = lambda data, refeicao="almoço": web.post("/api/fichas/adicionar", json={"codigo": ovo, "quantidade": 1, "medida": "unidade", "refeicao": refeicao, "data": data}).json()
    ontem, _, depois = por("2026-12-21"), por("2026-12-22", "jantar"), por("2026-12-27")
    por("2026-12-28"), por("2026-12-20")  # fora dos sete dias
    web.post(f'/api/fichas/{por("2026-12-22", "café da manhã")["id"]}/aprovar')
    web.post("/api/registro", json={"itens": [{"codigo": ovo, "quantidade": 2, "medida": "unidade", "refeicao": "almoço"}]})
    frase(web, "1 copo de seriguela roxa", refeicao="ceia")
    d = web.get("/api/calendario").json()
    assert d["hoje"] == "2026-12-22" and [x["data"] for x in d["dias"]] == [f"2026-12-{n}" for n in range(21, 28)]
    assert [[(f["refeicao"], f["cor"]) for f in x["fichas"]] for x in d["dias"]] == [[("almoço", "laranja")], [("café da manhã", "verde"), ("almoço", "verde"), ("jantar", "amarela"), ("ceia", "vermelha")], [], [], [], [], [("almoço", "amarela")]]
    assert d["dias"][0]["fichas"][0]["id"] == ontem["id"] and d["dias"][6]["fichas"][0]["id"] == depois["id"] and d["dias"][1]["fichas"][1]["itens"][0]["quanto"] == "2 unidades (90 g)"
    assert cortana.get("/api/calendario").status_code == 403


def test_so_a_tela_poe_ficha_em_dia_que_vem(web, cortana):
    assert frase(web, "2 ovos", data="2026-12-24")[0]["cor"] == "amarela"
    assert web.post("/api/agente/pedido", json={"texto": "2 ovos", "data": "2026-12-24"}).status_code == 200
    assert cortana.post("/api/fichas", json={"texto": "2 ovos", "data": "2026-12-24"}).status_code == 422
    assert cortana.post("/api/fichas/adicionar", json={"codigo": codigo_de(web, "Ovo cozido"), "quantidade": 1, "medida": "unidade"}).status_code == 403
    assert cortana.get("/api/registro", params={"data": "2026-12-24"}).status_code == 422


def test_reabrir_leva_o_que_foi_corrigido(web):
    f, = frase(web, "2 ovos e 1 banana")
    u = f'/api/fichas/{f["id"]}'
    ids = [i["id"] for i in web.post(u + "/aprovar").json()["itens"]]
    web.patch(f"/api/registro/{ids[0]}", json={"quantidade": 3})
    f = web.post(u + "/reabrir").json()
    assert f["cor"] == "amarela" and [i["quantidade"] for i in f["itens"]] == [3, 1] and dia(web)["itens"] == 0
    ids = [i["id"] for i in web.post(u + "/aprovar").json()["itens"]]
    for i in ids:
        web.delete(f"/api/registro/{i}")
    assert dia(web)["fichas"] == []  # sem nenhum item, não sobra ficha verde vazia


def test_excluir_e_desfazer(web):
    f, = frase(web, "2 ovos")
    u = f'/api/fichas/{f["id"]}'
    web.delete(u)
    assert dia(web)["fichas"] == [] and web.post(u + "/aprovar").status_code == 409
    assert web.post(u + "/reabrir").json()["cor"] == "amarela" and len(dia(web)["fichas"]) == 1
    web.post(u + "/aprovar")
    assert web.delete(u).status_code == 409


def test_repetir_espera_a_confirmacao(web):
    f, = frase(web, "ontem no jantar 2 ovos")
    web.post(f'/api/fichas/{f["id"]}/aprovar')
    r = web.post("/api/registro/repetir", json={"de": "2026-12-21", "refeicao": "jantar"}).json()
    assert (r["cor"], r["data"], r["refeicao"], r["nome"], r["pronta"]) == ("amarela", "2026-12-22", "jantar", "Ovo cozido", True) and r["id"] != f["id"] and dia(web)["itens"] == 0
    assert web.post("/api/registro/repetir", json={"de": "2026-12-21", "refeicao": "ceia"}).status_code == 404
    g, = frase(web, "o mesmo de ontem no jantar")
    assert g["refeicao"] == "jantar" and g["pronta"] and g["itens"][0]["quantidade"] == 2


def test_repete_no_jantar_o_almoco_do_mesmo_dia(web):
    """Leva o que já foi confirmado e o que ainda espera."""
    f, = frase(web, "2 ovos", refeicao="almoço")
    web.post(f'/api/fichas/{f["id"]}/aprovar')
    frase(web, "1 pão francês", refeicao="almoço")
    r = web.post("/api/registro/repetir", json={"de": "2026-12-22", "refeicao": "almoço", "para": "2026-12-22", "para_refeicao": "jantar"}).json()
    assert (r["refeicao"], r["cor"], r["nome"]) == ("jantar", "amarela", "Ovo cozido e pão francês") and [(i["n"], i["quanto"]) for i in r["itens"]] == [(1, "2 unidades (90 g)"), (2, "1 unidade (50 g)")]
    assert len(web.post(f'/api/fichas/{r["id"]}/aprovar').json()["itens"]) == 2
    assert [len(x["itens"]) for x in dia(web)["refeicoes"]] == [0, 0, 1, 0, 2, 0]  # o almoço continua como estava


def test_o_que_foi_anotado_sem_ficha_pode_ganhar_uma(web, cortana):
    ovo = codigo_de(web, "Ovo cozido")
    web.post("/api/registro", json={"itens": [{"codigo": ovo, "quantidade": 2, "medida": "unidade", "refeicao": "almoço"}, {"codigo": ovo, "quantidade": 1, "medida": "unidade", "refeicao": "jantar"}]})
    corpo = {"data": "2026-12-22", "refeicao": "almoço"}
    assert cortana.post("/api/registro/reabrir", json=corpo).status_code == 403
    r = web.post("/api/registro/reabrir", json=corpo).json()
    assert (r["cor"], r["itens"][0]["quanto"], dia(web)["itens"]) == ("amarela", "2 unidades (90 g)", 1)
    assert web.post("/api/registro/reabrir", json=corpo).status_code == 404
    web.post(f'/api/fichas/{r["id"]}/aprovar')
    assert dia(web)["itens"] == 2


def test_o_que_nao_e_comida(web):
    for texto in ("hoje", "o mesmo de anteontem no almoço"):
        assert web.post("/api/fichas", json={"texto": texto}).status_code == 422
    assert web.post("/api/fichas", json={}).status_code == 422 and dia(web)["fichas"] == []


def test_o_agente_monta_as_fichas(web, cortana):
    ovo, pao, arroz = (codigo_de(web, n) for n in ("Ovo cozido", "Pão francês", "Arroz branco cozido"))
    p, r, f = pelo_agente(cortana, "ontem no café comi dois ovos e um pão, e almocei um balde de arroz com suco de caju", {"dia": "ontem", "refeicoes": [
        {"nome": "Pão com ovos", "refeicao": "café da manhã", "itens": [item("ovo", ovo, 2, "unidade", "unidade"), item("pão", pao, 1, "unidade", "unidade", certeza="duvidosa", outros=[arroz, "taco:99999"])]},
        {"nome": "Arroz com suco", "refeicao": "almoço", "itens": [item("arroz", arroz, 1, None, "balde"), item("suco de caju", None, None)]}]})
    assert p["esquema"] == ESQUEMA and f"{ovo} | Ovo cozido" in p["pergunta"] and p["pergunta"].endswith("com suco de caju") and "# Como dar o nome da ficha" in p["sistema"]
    assert r.status_code == 200 and f.status_code == 200
    a, b = f.json()["fichas"]
    assert (a["nome"], a["cor"], a["refeicao"], a["data"], a["por"], a["origem"]) == ("Pão com ovos", "laranja", "café da manhã", "2026-12-21", "agente", "Cortana")
    assert a["pronta"] and a["itens"][1]["pergunta"] == 'Confira: "pão" é Pão francês?' and [o["codigo"] for o in a["itens"][1]["outros"]] == [arroz]
    assert (b["cor"], b["faltando"], b["itens"][0]["falta"], b["itens"][0]["pergunta"]) == ("vermelha", ["suco de caju"], "medida", "Quanto pesa 1 balde de Arroz branco cozido?")
    assert [x["id"] for x in cortana.post("/api/fichas", json={"interpretacao": p["id"]}).json()["fichas"]] == [a["id"], b["id"]]  # pedir de novo não repete
    # guardar o peso da medida dita resolve o item
    web.put(f"/api/alimentos/{arroz}/medidas", json={"nome": "balde", "quantidade": 500})
    assert web.patch(f'/api/fichas/{b["id"]}/itens/1', json={"medida": "balde"}).json()["itens"][0]["quanto"] == "1 balde (500 g)"


def test_so_a_tela_aprova_e_muda(web, cortana):
    f, = frase(web, "2 ovos")
    u = f'/api/fichas/{f["id"]}'
    assert [cortana.post(u + x).status_code for x in ("/aprovar", "/reabrir", "/recarregar")] == [403] * 3
    assert [cortana.patch(u, json={"nome": "x"}).status_code, cortana.delete(u).status_code, cortana.patch(u + "/itens/1", json={"quantidade": 1}).status_code, cortana.get("/api/agente/historico").status_code] == [403] * 4


def test_resposta_que_nao_serve(web, cortana):
    ovo = codigo_de(web, "Ovo cozido")
    _, r, f = pelo_agente(cortana, "2 ovos", "não sei")
    assert r.status_code == 502 and f.status_code == 409
    _, r, f = pelo_agente(cortana, "2 ovos", {"dia": None, "refeicoes": [{"nome": "", "refeicao": "brunch", "itens": [item("ovo", "meu:999", -3, "tonelada", None)]}]})
    f = f.json()["fichas"][0]  # código inventado, quantidade negativa e refeição que não existe
    assert (f["cor"], f["nome"], f["refeicao"], f["itens"][0]["quantidade"]) == ("vermelha", "Ovo", REFEICAO, None)
    _, _, f = pelo_agente(cortana, "bom dia", {"dia": None, "refeicoes": []})
    assert f.status_code == 422
    p = cortana.post("/api/agente/pedido", json={"texto": "2 ovos"}).json()
    corpo = {"resposta": "", "modelo": "falso", "ms": 5, "erro": "demorou"}
    assert cortana.post(f'/api/agente/{p["id"]}/resposta', json=corpo).json()["falhou"] and cortana.post(f'/api/agente/{p["id"]}/resposta', json=corpo).status_code == 409
    assert cortana.post("/api/agente/pedido", json={"texto": "o mesmo de ontem no almoço"}).json() == {"regras": True}
    assert ovo


def test_tudo_fica_guardado_com_a_correcao(web, cortana):
    ovo, banana = codigo_de(web, "Ovo cozido"), codigo_de(web, "Banana-prata")
    resposta = {"dia": None, "refeicoes": [{"nome": "Shake", "refeicao": None, "itens": [item("shake da tarde", ovo, 1, "unidade", "unidade", "duvidosa")]}]}
    p, _, f = pelo_agente(cortana, "1 shake da tarde", resposta)
    u = f'/api/fichas/{f.json()["fichas"][0]["id"]}'
    web.patch(u + "/itens/1", json={"codigo": banana})
    web.post(u + "/aprovar")
    x, = historico(web)
    assert ([m["content"] for m in x["messages"]], json.loads(x["raw_response"]), x["model"], x["ms"], x["status"]) == ([p["sistema"], p["pergunta"]], resposta, "falso", 1200, "corrected")
    assert x["final"]["refeicoes"] == [{"nome": "Shake", "refeicao": None, "itens": [{**resposta["refeicoes"][0]["itens"][0], "codigo": banana, "certeza": "certa"}]}]
    # da próxima vez, o agente já recebe como ela chama esse alimento
    p = cortana.post("/api/agente/pedido", json={"texto": "tomei um shake da tarde"}).json()
    assert f'{banana} | Banana-prata | ela já comeu, ela chama de "shake tarde"' in p["pergunta"] or 'ela chama de "shake' in p["pergunta"]


def test_situacao_de_cada_exemplo(web, cortana):
    ovo = codigo_de(web, "Ovo cozido")
    certa = {"dia": None, "refeicoes": [{"nome": "Ovos", "refeicao": None, "itens": [item("ovo", ovo, 2, "unidade", "unidade")]}]}
    ids = [pelo_agente(cortana, "2 ovos", certa)[2].json()["fichas"][0]["id"] for _ in range(3)]
    pelo_agente(cortana, "2 ovos", "não sei")
    pelo_agente(cortana, "bom dia", {"dia": None, "refeicoes": []})
    web.post(f"/api/fichas/{ids[0]}/aprovar")
    web.delete(f"/api/fichas/{ids[1]}")
    xs = historico(web)
    assert [x["status"] for x in xs] == ["approved", "discarded", "pending", "error", "no_card"]
    assert [bool(x["final"]) for x in xs] == [True, False, False, False, False] and len({x["instructions"] for x in xs}) == 1


def test_exporta_o_historico(web, cortana):
    import io
    import zipfile
    pelo_agente(cortana, "2 ovos", {"dia": None, "refeicoes": []})
    z = zipfile.ZipFile(io.BytesIO(web.get("/api/exportar").content))
    assert json.loads(z.read("agente.jsonl").decode())["messages"][1]["content"].endswith("2 ovos")


@pytest.mark.parametrize("texto,nomes", [("no almoço 100 g de arroz e no jantar 2 ovos", ["Arroz branco cozido", "Ovo cozido"])])
def test_uma_ficha_por_refeicao(web, texto, nomes):
    assert [(f["refeicao"], f["nome"]) for f in frase(web, texto)] == list(zip(("almoço", "jantar"), nomes))
