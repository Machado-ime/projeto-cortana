import io
import json
import zipfile

from conftest import HOJE, receita
from fastapi.testclient import TestClient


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


# --- planejar sem IA
def test_planeja_cozinha_e_lista(web, cortana):
    r = web.post("/api/receitas", json=receita(tipo="almoço")).json()
    plano = web.post("/api/planos", json={"refeicoes": [{"receita_id": r["id"]}]}).json()
    assert web.post(f'/api/planos/{plano["id"]}/lista').json()["pendentes"] > 0
    assert web.post(f'/api/refeicoes/{plano["refeicoes"][0]["id"]}/cozida').status_code == 200
    assert [cortana.post(f"/api/{rota}", json={}).status_code for rota in ("opcoes", "semana", "propostas/1/confirmar")] == [405] * 3  # o que inventava refeições saiu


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


def test_reinicio_mantem_tudo(web, tmp_path):
    from backend.api import criar_app
    web.post("/api/despensa", json={"itens": [{"nome": "Arroz", "quantidade": 1, "unidade": "kg"}]})
    with TestClient(criar_app(tmp_path / "dados", tmp_path / "segredos", 5180, lambda: HOJE), base_url="http://localhost:5180") as novo:
        novo.get("/")
        assert novo.get("/api/despensa").json()[0]["nome"] == "Arroz"
