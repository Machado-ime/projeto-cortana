import io
import json
import time
import zipfile

from conftest import HOJE, receita
from fastapi.testclient import TestClient

from backend.ia import Ollama


def esperar(c, r):
    assert r.status_code == 202, r.text
    for _ in range(200):
        t = c.get(f'/api/trabalhos/{r.json()["id"]}').json()
        if t["estado"] not in ("na fila", "rodando"):
            return t
        time.sleep(0.02)
    raise AssertionError("não terminou")


def opcao(nome, tipo="almoço", minutos=20, ings=("300 g peito de frango", "200 g arroz")):
    return {"nome": nome, "tipo": tipo, "minutos": minutos, "ingredientes": list(ings)}


NOMES = ["Frango xadrez", "Refogado caseiro", "Assado da casa", "Sopa verde", "Omelete simples", "Prato colorido", "Ensopado leve",
         "Escondidinho", "Risoto rápido", "Panelada", "Torta salgada", "Quibe assado"]
PREPARO = {"preparo_min": 5, "cozimento_min": 15, "passos": ["Tempere o frango.", "Cozinhe com o arroz."], "armazenamento": "Geladeira, 3 dias."}


def preparar(web, **k):
    assert web.patch("/api/preferencias", json={"restricoes_confirmadas": True, "tipos": ["almoço"], "porcoes": 2, **k}).status_code == 200


# --- acesso
def test_acesso(app, web, cortana, tmp_path):
    anonimo = TestClient(app, base_url="http://localhost:5180")
    assert anonimo.get("/api/despensa").status_code == 401
    assert anonimo.get("/api/despensa", headers={"Authorization": "Bearer errado"}).status_code == 401
    assert TestClient(app, base_url="http://mal.example").get("/").status_code == 421
    assert web.get("/api/despensa", headers={"Origin": "http://mal.example"}).status_code == 403
    assert web.get("/api/despensa").status_code == 200 and cortana.get("/api/despensa").status_code == 200
    leitor = TestClient(app, base_url="http://localhost:5180", headers={"Authorization": "Bearer " + (tmp_path / "segredos/leitura.token").read_text()})
    assert leitor.get("/api/despensa").status_code == 200
    assert leitor.post("/api/despensa", json={"itens": [{"nome": "x", "quantidade": 1}]}).status_code == 403
    assert oct((tmp_path / "segredos/cortana.token").stat().st_mode)[-3:] == "600"


def test_cortana_nao_muda_preferencias_nem_apaga(cortana):
    assert cortana.patch("/api/preferencias", json={"restricoes": []}).status_code == 403
    for metodo, rota in (("put", "/api/precos"), ("post", "/api/backups"), ("delete", "/api/refeicoes/1"), ("post", "/api/receitas/1/arquivar"), ("get", "/api/exportar")):
        r = cortana.request(metodo, rota, json={"nome": "x", "centavos": 1, "quantidade": 1, "unidade": "g"} if metodo == "put" else None)
        assert r.status_code == 403, rota


def test_cortana_confirma_em_dois_passos(web, cortana):
    r = cortana.post("/api/despensa", json={"itens": [{"nome": "Ovos", "quantidade": 12, "unidade": "un"}]})
    assert r.status_code == 202 and r.json()["efeito_previsto"][0]["quantidade"] == 12
    assert web.get("/api/despensa").json() == []
    c = r.json()["codigo"]
    assert cortana.post(f"/api/pendencias/{c}/confirmar").status_code == 200
    assert cortana.post(f"/api/pendencias/{c}/confirmar").status_code == 409
    assert web.get("/api/despensa").json()[0]["quantidade"] == 12
    assert web.get("/api/atividade").json()[0]["origem"] == "Cortana"
    assert cortana.patch("/api/despensa/99", json={"quantidade": 1}).status_code == 404  # erro aparece antes de pedir confirmação


def test_entrada_invalida(web):
    for corpo in ({"itens": []}, {"itens": [{"nome": "x", "quantidade": 0}]}, {"itens": [{"nome": "x", "quantidade": 1, "unidade": "baldes"}]},
                  {"itens": [{"nome": "x", "quantidade": 1, "validade": "2026-02-31"}]}, {"itens": [{"nome": "x", "quantidade": 1, "surpresa": 1}]}):
        r = web.post("/api/despensa", json=corpo)
        assert r.status_code == 422 and r.json()["erro"]


# --- IA
def test_exige_confirmar_restricoes(web):
    assert web.post("/api/opcoes", json={}).status_code == 409


def test_fluxo_completo(web, ia):
    preparar(web)
    ia.respostas = [{"opcoes": [opcao(n) for n in NOMES[i:i + 4]]} for i in (0, 4, 8)]
    t = esperar(web, web.post("/api/opcoes", json={"quantidade": 10}))
    p = t["resultado"]
    assert t["estado"] == "pronto" and len(p["opcoes"]) == 10 and p["estado"] == "opções"
    assert web.get("/api/historico").json() == [] and web.get("/api/receitas").json() == []  # proposta não grava nada
    ia.respostas = [PREPARO, PREPARO]
    p = esperar(web, web.post(f'/api/propostas/{p["id"]}/receitas', json={"opcoes": [1, 2]}))["resultado"]
    assert p["estado"] == "receitas prontas"
    plano = web.post(f'/api/propostas/{p["id"]}/confirmar', json={}).json()
    assert len(plano["refeicoes"]) == 2 and len(web.get("/api/receitas").json()) == 2
    assert web.post(f'/api/propostas/{p["id"]}/confirmar', json={}).json()["id"] == plano["id"]
    assert len(web.get("/api/historico").json()) == 2  # confirmar de novo não duplica
    ia.respostas = [{"opcoes": [opcao(n) for n in NOMES[i:i + 4]]} for i in (0, 4, 8)]
    novas = esperar(web, web.post("/api/opcoes", json={}))["resultado"]["opcoes"]
    assert not {o["nome"] for o in novas} & {m["nome"] for m in plano["refeicoes"]}


def test_ia_que_erra_e_barrada(web, ia):
    preparar(web, restricoes=["sem lactose"], tempo_maximo_min=30)
    ruins = [opcao("Frango com queijo", ings=("300 g frango", "100 g queijo")), opcao("Assado longo", minutos=90), opcao("Sem conta", ings=("frango", "arroz")),
             opcao("Exagero", ings=("9000 g frango", "100 g arroz"))]
    enganosa = opcao("Frango com brócolis")
    ia.respostas = [{"opcoes": ruins}, {"opcoes": [enganosa]}, {}] + [{"opcoes": [opcao(n) for n in NOMES[i:i + 4]]} for i in (0, 4, 8)]
    r = esperar(web, web.post("/api/opcoes", json={}))["resultado"]
    assert len(r["opcoes"]) == 10 and len(r["recusadas"]) == 5
    assert not {"Frango com queijo", "Assado longo"} & {o["nome"] for o in r["opcoes"]}
    leite = {**PREPARO, "passos": ["Junte o leite.", "Cozinhe."]}
    ia.respostas = [leite, leite, leite]
    t = esperar(web, web.post(f'/api/propostas/{r["id"]}/receitas', json={"opcoes": [1]}))
    assert t["estado"] == "erro" and "restrições" in t["erro"]


def test_flexivel_usa_o_que_vence(web, ia):
    preparar(web)
    web.post("/api/despensa", json={"itens": [{"nome": "Abobrinha", "quantidade": 2, "unidade": "un", "validade": "2026-12-24"}]})
    ia.respostas = [{"opcoes": [opcao("Abobrinha recheada", ings=("2 un abobrinha", "200 g carne")), *(opcao(n) for n in NOMES[i:i + 3])]} for i in (0, 3, 6, 9)]
    r = esperar(web, web.post("/api/opcoes", json={}))["resultado"]
    assert "Abobrinha" in ia.pedidos[0] and r["opcoes"][0]["flexivel"]


def test_pedido_ambiguo_pergunta(web, ia):
    preparar(web)
    ia.respostas = [{"sobre_comida": False, "tipos": [], "tempo_maximo_min": 30, "ingredientes": ["salmão"], "evitar": [], "estilo": "x"}]
    r = esperar(web, web.post("/api/opcoes", json={"pedido": "aquilo lá de sempre"}))["resultado"]
    assert "Não entendi" in r["duvida"]


def test_semana_vira_proposta(web, ia):
    preparar(web)
    ia.respostas = [{"opcoes": [opcao(n) for n in NOMES[i:i + 4]]} for i in (0, 4, 8)] + [PREPARO] * 3
    r = esperar(web, web.post("/api/semana", json={"refeicoes": 3}))["resultado"]
    assert r["estado"] == "receitas prontas" and len(r["receitas"]) == 3 and web.get("/api/planos").json() == []


def test_sem_ia_o_resto_funciona(web, ia):
    preparar(web)
    ia.ligada = False
    assert not web.get("/api/estado").json()["ia"]["disponivel"]
    t = esperar(web, web.post("/api/opcoes", json={}))
    assert t["estado"] == "erro"
    r = web.post("/api/receitas", json=receita(tipo="almoço")).json()
    t = esperar(web, web.post("/api/opcoes", json={}))
    assert t["resultado"]["opcoes"][0]["receita_id"] == r["id"] and "desligada" in " ".join(t["resultado"]["avisos"])
    plano = web.post("/api/planos", json={"refeicoes": [{"receita_id": r["id"]}]}).json()
    assert web.post(f'/api/planos/{plano["id"]}/lista').json()["pendentes"] > 0
    assert web.post(f'/api/refeicoes/{plano["refeicoes"][0]["id"]}/cozida').status_code == 200


def test_ollama_so_neste_computador():
    for ruim in ("https://ollama.com", "http://192.168.0.5:11434", "http://127.0.0.1.mal.example"):
        try:
            Ollama(ruim)
        except ValueError:
            continue
        raise AssertionError(ruim)


# --- formatos originais
def test_importa_e_exporta_original(web):
    cfg = {"dietary_preferences": "Protein Focused", "dietary_restrictions": ["peanut"], "weekly_budget": "75 USD", "meal_type_preference": "30-min dinners, fast lunches",
           "week_start_day": "Sunday"}
    r = web.post("/api/importar", json={"nome": "meal-planner-config.json", "texto": json.dumps(cfg)}).json()
    p = web.get("/api/preferencias").json()
    assert p["orcamento_centavos"] is None and "não está em reais" in " ".join(r["avisos"])
    assert p["tipos"] == ["almoço", "jantar"] and p["inicio_semana"] == "domingo" and not p["restricoes_confirmadas"]
    csv = "item,quantity,expiry_date,added_date\narroz,1.5 kg,,12-01-2026\novos,12,12-30-2026,12-20-2026\n"
    assert web.post("/api/importar", json={"nome": "pantry-fridge.csv", "texto": csv}).status_code == 200
    ruim = web.post("/api/importar", json={"nome": "pantry-fridge.csv", "texto": csv + "leite,muito,,\n"})
    assert ruim.status_code == 422 and "Linha 4" in ruim.json()["erro"]
    d = web.get("/api/despensa").json()
    assert [(i["nome"], i["quantidade"], i["validade"], i["incluido_em"]) for i in d] == [("ovos", 12, "2026-12-30", "2026-12-20"), ("arroz", 1.5, None, "2026-12-01")]
    hist = "[12-13-2026] \n - Dinner: Chili (4)\n - Lunch: Salad Jar (2)\n"
    for _ in range(2):
        assert web.post("/api/importar", json={"nome": "12-13-2026.txt", "texto": hist}).status_code == 200
    assert len(web.get("/api/historico").json()) == 2
    z = zipfile.ZipFile(io.BytesIO(web.get("/api/exportar").content))
    assert "ovos,12 un,12-30-2026,12-20-2026" in z.read("pantry-fridge.csv").decode()
    assert "- jantar: Chili (4)" in z.read("meal-history/12-13-2026.txt").decode()
    web.patch("/api/preferencias", json={"orcamento_centavos": 25000})
    texto = zipfile.ZipFile(io.BytesIO(web.get("/api/exportar").content)).read("meal-planner-config.json").decode()
    web.patch("/api/preferencias", json={"orcamento_centavos": None})
    web.post("/api/importar", json={"nome": "meal-planner-config.json", "texto": texto})
    assert web.get("/api/preferencias").json()["orcamento_centavos"] == 25000


def test_reinicio_mantem_tudo(web, tmp_path, ia):
    from backend.api import criar_app
    web.post("/api/despensa", json={"itens": [{"nome": "Arroz", "quantidade": 1, "unidade": "kg"}]})
    with TestClient(criar_app(tmp_path / "dados", tmp_path / "segredos", 5180, ia, lambda: HOJE), base_url="http://localhost:5180") as novo:
        novo.get("/")
        assert novo.get("/api/despensa").json()[0]["nome"] == "Arroz"
