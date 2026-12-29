"""A ficha de receita: só o começo, com ingredientes ou completa."""
import contextlib
import sqlite3
import zipfile
import io
import json
from pathlib import Path

import pytest

from backend.banco import ESQUEMA, MIGRACOES, Banco, ErroRegra
from backend.api import NovaReceita
from backend.servico import CATEGORIAS_RECEITA, TIPOS, Planner, ler_rendimento
from backend.unidades import UNIDADES
from conftest import HOJE

COUVE = {"nome": "Couve assada", "categoria": "Legumes", "rendimento": "2 a 3 porções", "tempo": "20 a 25 minutos", "dicas": ["Seque bem.", ""], "passos": ["Lave.", "Asse."], "ingredientes": [
    {"nome": "Couve-flor", "quantidade": 1, "unidade": "un", "obs": "em floretes"}, {"nome": "Leite", "quantidade": 2, "ate": 3, "unidade": "colher de sopa"},
    {"nome": "Páprica"}, {"nome": "Leite", "quantidade": 1, "unidade": "l"}]}


def test_ficha_so_com_o_comeco(web):
    r = web.post("/api/receitas", json={"nome": "Iogurte pronto", "categoria": "Prontos"}).json()
    assert r["ficha"] == "REC-0001" and (r["ingredientes"], r["passos"], r["comentarios"], r["rendimento"], r["tempo"], r["porcoes"]) == ([], [], [], "", "", 1)
    item = web.get("/api/alimentos/receita:1").json()
    assert item["proteina"] is None and item["kcal"] is None  # sem ingredientes não é zero
    x = web.post("/api/registro", json={"itens": [{"codigo": "receita:1", "quantidade": 1, "medida": "porção"}]}).json()
    assert x["itens"][0]["kcal"] is None
    p = web.post("/api/planos", json={"refeicoes": [{"receita_id": 1}]}).json()
    assert web.post(f'/api/planos/{p["id"]}/lista').status_code == 200 and web.post(f'/api/refeicoes/{p["refeicoes"][0]["id"]}/cozida').status_code == 200
    assert web.post("/api/receitas", json={"nome": "Sem categoria"}).status_code == 422 and web.post("/api/receitas", json={"nome": "X", "categoria": "Sopas"}).status_code == 422


def test_ficha_completa_guarda_a_ordem_e_o_que_foi_escrito(web):
    r = web.post("/api/receitas", json=COUVE).json()
    assert [(i["nome"], i["quantidade"], i.get("ate"), i["unidade"], i.get("obs")) for i in r["ingredientes"]] == [
        ("Couve-flor", 1, None, "un", "em floretes"), ("Leite", 2, 3, "colher de sopa", None), ("Páprica", None, None, "a gosto", None), ("Leite", 1, None, "l", None)]
    assert r["rendimento"] == "2 a 3 porções" and r["porcoes"] == 2 and r["dicas"] == ["Seque bem."]
    dobro = web.get(f'/api/receitas/{r["id"]}?porcoes=4').json()
    assert dobro["rendimento"] == "4 porções" and [(i["quantidade"], i.get("ate")) for i in dobro["ingredientes"]] == [(2, None), (4, 6), (None, None), (2, None)]
    assert web.get(f'/api/receitas/{r["id"]}/nutrientes').status_code == 200
    m = web.patch(f'/api/receitas/{r["id"]}', json={"rendimento": "4", "tempo": "30", "ingredientes": []}).json()
    assert (m["rendimento"], m["porcoes"], m["tempo"], m["ingredientes"], m["passos"]) == ("4 porções", 4, "30 min", [], ["Lave.", "Asse."])
    assert web.patch(f'/api/receitas/{r["id"]}', json={"porcoes": 1}).json()["rendimento"] == "1 porção"
    assert [x["nome"] for x in web.get("/api/receitas?categoria=Legumes").json()] == ["Couve assada"] and web.get("/api/receitas?categoria=Frutas").json() == []


@pytest.mark.parametrize("ruim", [{"quantidade": 3, "ate": 2}, {"ate": 2}, {"quantidade": 0}, {"quantidade": 1, "unidade": "balde"}])
def test_ingrediente_que_nao_faz_sentido(web, ruim):
    assert web.post("/api/receitas", json={**COUVE, "ingredientes": [{"nome": "Leite", **ruim}]}).status_code == 422


def test_ingrediente_escolhido_com_faixa_e_a_gosto(web):
    r = web.post("/api/receitas", json={**COUVE, "ingredientes": [{"nome": "x", "codigo": "taco:488", "quantidade": 2, "ate": 3, "medida": "unidade", "obs": "batidos"}, {"nome": "x", "codigo": "taco:463"}]}).json()
    ovo, queijo = r["ingredientes"]
    assert (ovo["vezes"], ovo["ate"], ovo["quantidade"], ovo["obs"]) == (2, 3, 90, "batidos") and (queijo["nome"], queijo["unidade"]) == ("Queijo muçarela", "a gosto")
    p = web.post("/api/planos", json={"refeicoes": [{"receita_id": r["id"]}]}).json()
    itens = {i["nome"]: i for i in web.post(f'/api/planos/{p["id"]}/lista').json()["itens"]}
    assert itens["Ovo cozido"]["quantidade"] == 135 and itens["Queijo muçarela"]["quantidade"] is None  # compra pelo maior da faixa


def test_comentarios_sao_um_historico(web, cortana):
    r = web.post("/api/receitas", json=COUVE).json()
    for t in ("Mais parmesão.", "Escorrer melhor."):
        c = web.post(f'/api/receitas/{r["id"]}/comentarios', json={"texto": t}).json()
    web.patch(f'/api/receitas/{r["id"]}', json={"nome": "Couve nova", "ingredientes": []})
    vistos = web.get(f'/api/receitas/{r["id"]}').json()["comentarios"]
    assert [(x["data"], x["texto"]) for x in vistos] == [(HOJE.isoformat(), "Escorrer melhor."), (HOJE.isoformat(), "Mais parmesão.")]
    with zipfile.ZipFile(io.BytesIO(web.get("/api/exportar").content)) as z:
        assert len(json.loads(z.read(next(n for n in z.namelist() if n.startswith("recipes/"))))["comentarios"]) == 2
    assert len(web.delete(f'/api/comentarios/{c["id"]}').json()["comentarios"]) == 1 and web.delete(f'/api/comentarios/{c["id"]}').status_code == 404
    assert web.post("/api/receitas/9/comentarios", json={"texto": "x"}).status_code == 404 and web.post(f'/api/receitas/{r["id"]}/comentarios', json={"texto": "  "}).status_code == 422
    assert cortana.post(f'/api/receitas/{r["id"]}/comentarios', json={"texto": "x"}).status_code == 403


def test_o_numero_da_ficha_nao_se_repete(web):
    for n in range(2):
        r = web.post("/api/receitas", json={"nome": "Igual", "categoria": "Frutas"}).json()
        assert r["ficha"] == f"REC-000{n + 1}"
        web.post(f'/api/receitas/{r["id"]}/arquivar')


@pytest.mark.parametrize("texto,fica,porcoes", [("", "", 1), ("2 a 3 porções", "2 a 3 porções", 2), ("1,5", "1,5 porção", 1.5), ("4", "4 porções", 4), ("1 pote de 250 g", "1 pote de 250 g", 1),
                                               ("6 bolinhos (3 porções)", "6 bolinhos (3 porções)", 3), ("0", "0", 1), ("4 pessoas", "4 pessoas", 4)])
def test_rendimento(texto, fica, porcoes):
    assert ler_rendimento(texto) == (fica, porcoes)


def test_receita_antiga_vira_ficha(tmp_path):
    (tmp_path / "meal-planner.sqlite").touch()
    with contextlib.closing(sqlite3.connect(tmp_path / "meal-planner.sqlite")) as c:
        c.executescript(ESQUEMA + "".join(MIGRACOES[v] for v in range(2, 7)))
        for nome, preparo, fogo in (("a", 10, 20), ("b", None, None), ("c", 5, None)):
            c.execute("INSERT INTO receitas (nome, chave, tipo, porcoes, preparo_min, cozimento_min, ingredientes, passos, origem, criada_em, atualizada_em) VALUES (?,?,'jantar',2,?,?,?,'[]','usuário','2026-12-01','2026-12-01')",
                      (nome, nome, preparo, fogo, '[{"nome": "arroz", "quantidade": 1, "unidade": "kg"}]'))
        c.execute("PRAGMA user_version = 6")
        c.commit()
    p = Planner(Banco(tmp_path), lambda: HOJE)
    assert [(r["tempo"], r["rendimento"], r["categoria"], len(r["ingredientes"])) for r in p.receitas()] == [
        ("10 min de preparo e 20 min de cozimento", "2 porções", "Prontos", 1), ("", "2 porções", "Prontos", 1), ("5 min", "2 porções", "Prontos", 1)]
    with pytest.raises(ErroRegra):
        p.criar_receita({"nome": "x"})


def test_guia_acompanha_o_formato_do_servidor(web):
    """O guia que ele cola em outra IA diz as mesmas categorias, unidades e limites, e o exemplo dele é aceito."""
    guia = (Path(__file__).parents[1] / "frontend" / "guia-receita.md").read_text(encoding="utf-8")
    assert f"destas: {', '.join(CATEGORIAS_RECEITA)}." in guia and f"no singular: {', '.join(UNIDADES)}." in guia
    assert f"({', '.join(TIPOS[:-1])} ou {TIPOS[-1]})" in guia
    limite = lambda campo: next(m.max_length for m in NovaReceita.model_fields[campo].metadata if hasattr(m, "max_length"))
    assert f"{limite('ingredientes')} ingredientes, {limite('passos')} passos e {limite('dicas')} dicas" in guia
    exemplo = guia.split("## Exemplo preenchido")[1].split("```")[1]
    comeco, *partes = exemplo.split("\n## ")
    campos = dict(x.split(": ", 1) for x in comeco.splitlines() if ": " in x)
    partes = {p.splitlines()[0]: [x.split(" ", 1)[1] for x in p.splitlines()[1:] if x.strip()] for p in partes}
    ingredientes = []
    for q, un, nome, obs in ([c.strip() for c in x.split("|")] for x in partes["Ingredientes"]):
        de, _, ate = q.partition(" a ") if q != "a gosto" else ("", "", "")
        ingredientes.append({"nome": nome, "obs": obs, **({"quantidade": float(de), "unidade": un} if de else {}), **({"ate": float(ate)} if ate else {})})
    r = web.post("/api/receitas", json={"nome": comeco.strip().splitlines()[0].removeprefix("# "), "categoria": campos["Categoria"], "rendimento": campos["Rendimento"], "tempo": campos["Tempo de preparo"],
                                        "tipo": campos["Refeição mais comum"], "obs": campos["O que é"], "ingredientes": ingredientes, "passos": partes["Modo de preparo"], "dicas": partes["Dicas"]})
    assert r.status_code == 200, r.text
    assert len(r.json()["ingredientes"]) == 4 and r.json()["ingredientes"][3]["unidade"] == "a gosto"
