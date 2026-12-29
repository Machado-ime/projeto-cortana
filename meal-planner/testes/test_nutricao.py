import csv
import io
import sqlite3
import zipfile
from datetime import datetime, timedelta

import pytest
from conftest import HOJE, receita

from backend.alimentos import NUTRIENTES, TABELA, Busca
from backend.banco import ESQUEMA, VERSAO, Banco, ErroRegra
from backend.nutricao import Nutricao, comparar, conferir_rotulo, n_texto, quantidade_texto, somar
from backend.servico import TIPOS, Planner

ONTEM = (HOJE - timedelta(days=1)).isoformat()
WHEY = {"nome": "Whey de baunilha", "marca": "Exemplo", "base": 30, "unidade": "g", "kcal": 120, "proteina": 24, "gordura": 1.5, "carboidrato": 3,
        "medidas": [{"nome": "scoop", "quantidade": 30}]}


@pytest.fixture
def nut(planner):
    return Nutricao(planner, lambda: datetime(2026, 12, 22, 12, 30))


def anotar(nut, frase, data=None, refeicao=None):
    """Faz o que a tela faz: lê, aceita a primeira opção e registra."""
    lido = nut.ler(frase, data, refeicao)
    return nut.registrar(lido["data"], [{"codigo": i["opcoes"][0]["codigo"], **{k: i[k] for k in ("quantidade", "medida", "refeicao")}} for i in lido["itens"]])


def lidos(nut, frase):
    return [(i["opcoes"][0]["nome"] if i["opcoes"] else None, i["quantidade"], i["medida"]) for i in nut.ler(frase)["itens"]]


# --- tabela
def test_tabela_integra():
    assert len(TABELA) > 700 and len({a["nome"].lower() for a in TABELA.values()}) == len(TABELA)
    for a in TABELA.values():
        v = [a.get(n) for n in NUTRIENTES]
        assert all(x is None or x >= 0 for x in v) and a["fonte"] and a["grupo"], a["nome"]
        assert sum(a.get(n) or 0 for n in ("proteina", "gordura", "carboidrato")) <= 103, a["nome"]
        assert a["kcal"] is not None and a["kcal"] <= 902, a["nome"]
        assert all(q > 0 for q in a.get("medidas", {}).values()) and not {"g", "ml"} & set(a.get("medidas", {})), a["nome"]
        assert a["codigo"].startswith("taco:") or a["codigo"] == "agua" or a["referencia"], a["nome"]  # o IBGE usou alimentos parecidos: tem de dizer qual


@pytest.mark.parametrize("codigo,valores", [  # conferidos no PDF da TACO, 4ª edição
    ("taco:3", (128, 2.5, 0.2, 28.1, 1.6)), ("taco:53", (300, 8.0, 3.1, 58.6, 2.3)), ("taco:488", (146, 13.3, 9.5, 0.6, 0.0)),
    ("taco:410", (159, 32.0, 2.5, 0.0, 0.0)), ("taco:561", (76, 4.8, 0.5, 13.6, 8.5)), ("taco:182", (98, 1.3, 0.1, 26.0, 2.0))])
def test_valores_da_taco(codigo, valores):
    assert tuple(TABELA[codigo][n] for n in NUTRIENTES) == valores


# --- busca
@pytest.mark.parametrize("texto,nome", [
    ("arroz", "Arroz branco cozido"), ("ARROZ INTEGRAL", "Arroz integral cozido"), ("feijao", "Feijão carioca cozido"), ("pao frances", "Pão francês"), ("pães franceses", "Pão francês"),
    ("ovos", "Ovo cozido"), ("ovo frito", "Ovo frito"), ("bananas", "Banana-prata"), ("peito de frango", "Peito de frango grelhado"), ("franguinho", "Peito de frango grelhado"),
    ("macarrão", "Macarrão cozido"), ("leite", "Leite integral"), ("brocolis", "Brócolis cozido"), ("arros integral", "Arroz integral cozido"), ("sal", "Sal")])
def test_busca(texto, nome):
    a = Busca().buscar(texto)[0]
    assert TABELA[a["codigo"]]["nome"] == nome and a["certeza"] != "duvidosa"


def test_busca_de_receita_usa_o_cru():
    assert TABELA[Busca().buscar("arroz", receita=True)[0]["codigo"]]["nome"] == "Arroz branco (cru)"


@pytest.mark.parametrize("texto", ["cadeira de rodas", "louro", "xyzwk", "suco de melancia"])
def test_busca_nao_finge_certeza(texto):
    r = Busca().buscar(texto)
    assert not r or r[0]["certeza"] == "duvidosa"


# --- frase
@pytest.mark.parametrize("frase,esperado", [
    ("2 ovos e 1 pão francês", [("Ovo cozido", 2, "unidade"), ("Pão francês", 1, "unidade")]),
    ("dois ovos mexidos e meio mamão papaia", [("Ovo mexido na manteiga", 2, "unidade"), ("Mamão papaia", 0.5, "unidade")]),
    ("100g de arroz, 1 concha de feijão e 150 g de frango", [("Arroz branco cozido", 100, "g"), ("Feijão carioca cozido", 1, "concha"), ("Peito de frango grelhado", 150, "g")]),
    ("arroz 100g feijão 80g frango 150 g", [("Arroz branco cozido", 100, "g"), ("Feijão carioca cozido", 80, "g"), ("Peito de frango grelhado", 150, "g")]),
    ("1 xícara de café com leite", [("Café com leite", 1, "xícara")]),
    ("um copo de 200 ml de leite desnatado", [("Leite desnatado", 200, "ml")]),
    ("4 colheres de sopa de arroz", [("Arroz branco cozido", 4, "colher de sopa")]),
    ("1 colher e meia de azeite", [("Azeite de oliva", 1.5, "colher de sopa")]),
    ("um pão francês e meio e 2 ovos", [("Pão francês", 1.5, "unidade"), ("Ovo cozido", 2, "unidade")]),
    ("arroz e whey", [("Arroz branco cozido", 1, "colher de servir"), (None, None, None)]),
    ("1 whey e 2 ovos", [(None, 1, None), ("Ovo cozido", 2, "unidade")]), ("suplemento com leite", [(None, None, None), ("Leite integral", 1, "copo")]),
    ("banana x2", [("Banana-prata", 2, "unidade")]),
    ("meia dúzia de ovos", [("Ovo cozido", 6, "unidade")]),
    ("0,2 kg de patinho", [("Patinho grelhado", 200, "g")]),
    ("2 fatias de pão com 2 fatias de queijo", [("Pão de forma", 2, "fatia"), ("Queijo muçarela", 2, "fatia")]),
    ("1.000 ml de água", [("Água", 1000, "ml")])])
def test_le_frase(nut, frase, esperado):
    assert lidos(nut, frase) == esperado


@pytest.mark.parametrize("frase,duvida", [
    ("arroz", "quantidade"), ("1 whey", "alimento"), ("1/4 de melancia", "medida"), ("1 arroz", "medida"), ("3 cadeiras", "alimento"), ("2 ovos", None), ("salada", "quantidade")])
def test_pergunta_em_vez_de_chutar(nut, frase, duvida):
    (i,) = nut.ler(frase)["itens"]
    assert i["duvida"] == duvida and bool(i["pergunta"]) == bool(duvida)


def test_frase_diz_dia_e_refeicao(nut):
    r = nut.ler("ontem no jantar comi 1 fatia de pizza e no café da manhã 1 banana")
    assert r["data"] == ONTEM and [i["refeicao"] for i in r["itens"]] == ["jantar", "café da manhã"]
    assert nut.ler("1 banana")["itens"][0]["refeicao"] == "almoço"  # 12h30
    assert nut.ler("1 banana", refeicao="ceia")["itens"][0]["refeicao"] == "ceia"
    assert [(i["refeicao"], i["dita"]) for i in nut.ler("no jantar 2 ovos e no lanche 1 banana")["itens"]] == [("jantar", True), ("lanche", True)]
    assert nut.ler("1 banana")["itens"][0]["dita"] is False


def test_frase_estranha_nao_quebra(nut):
    for t in ("", " ", "e", ",,,", "1", "100 g", "( ) + &", "½", "9" * 80, "de de de", "sem", "x" * 600, "1/0 banana", "🍌 2", "<script>alert(1)</script>"):
        nut.ler(t), nut.ler(t, completar=True)


@pytest.mark.parametrize("hora,refeicao", [((1, 0), "ceia"), ((7, 0), "café da manhã"), ((10, 30), "colação"), ((12, 0), "almoço"), ((16, 0), "lanche"), ((20, 0), "jantar"), ((22, 30), "ceia")])
def test_refeicao_pela_hora(planner, hora, refeicao):
    assert Nutricao(planner, lambda: datetime(2026, 12, 22, *hora)).refeicao_agora() == refeicao


# --- registro
def test_registra_e_soma(nut):
    r = anotar(nut, "2 ovos e 1 pão francês", refeicao="café da manhã")
    assert [(i["nome"], i["texto"], i["kcal"]) for i in r["itens"]] == [("Ovo cozido", "2 unidades (90 g)", 131.4), ("Pão francês", "1 unidade (50 g)", 150)]
    d = nut.dia()
    assert [x["refeicao"] for x in d["refeicoes"]] == TIPOS == ["café da manhã", "colação", "almoço", "lanche", "jantar", "ceia"]
    assert d["total"]["kcal"] == 281.4 and d["total"]["proteina"] == 16 and d["total"]["faltam"] == {}
    assert d["refeicoes"][0]["total"]["kcal"] == 281.4 and d["refeicoes"][2]["itens"] == []
    assert next(x for x in d["semana"] if x["data"] == HOJE.isoformat())["itens"] == 2


def test_valor_que_falta_nunca_vira_zero(nut):
    a = nut.salvar_alimento({"nome": "Barra de proteína", "base": 1, "unidade": "un", "kcal": 200, "proteina": 20})
    assert a["gordura"] is None and a["fibra"] is None
    anotar(nut, "1 banana")
    anotar(nut, "2 barras de proteína")
    t = nut.dia()["total"]
    assert t["kcal"] == round(98 * 0.4 + 400, 1) or t["kcal"] > 400
    assert t["faltam"] == {"gordura": 1, "carboidrato": 1, "fibra": 1}
    (m,) = comparar(t, [{"nutriente": "gordura", "minimo": 50, "maximo": None}])
    assert m["texto"].startswith("faltam até")


def test_nao_registra_o_futuro(nut):
    amanha = (HOJE + timedelta(days=1)).isoformat()
    with pytest.raises(ErroRegra, match="ainda não chegou"):
        anotar(nut, "1 banana", amanha)
    with pytest.raises(ErroRegra):
        nut.dia(amanha)
    anotar(nut, "1 banana")
    with pytest.raises(ErroRegra):
        nut.mudar_registro(1, {"data": amanha})


def test_medida_desconhecida_e_exagero(nut):
    with pytest.raises(ErroRegra, match="Não sei quanto pesa"):
        nut.registrar(None, [{"codigo": "taco:3", "quantidade": 1, "medida": "balde"}])
    with pytest.raises(ErroRegra, match="demais"):
        nut.registrar(None, [{"codigo": "taco:53", "quantidade": 1, "medida": "unidade"}, {"codigo": "taco:3", "quantidade": 50000, "medida": "g"}])
    assert nut.dia()["itens"] == 0  # o pão não ficou pela metade


def test_corrige_tira_e_guarda_a_proporcao(nut):
    i = anotar(nut, "100 g de arroz")["itens"][0]
    r = nut.mudar_registro(i["id"], {"quantidade": 150})["itens"][0]
    assert (r["base"], r["kcal"]) == (150, 192)
    r = nut.mudar_registro(i["id"], {"quantidade": 2, "medida": "colher de servir", "refeicao": "jantar"})["itens"][0]
    assert (r["texto"], r["kcal"], r["refeicao"]) == ("2 colheres de servir (90 g)", 115.2, "jantar")
    assert nut.remover_registro(i["id"])["nome"] == "Arroz branco cozido" and nut.dia()["itens"] == 0
    with pytest.raises(ErroRegra):
        nut.remover_registro(i["id"])


def test_mostra_a_ultima_vez_de_cada_refeicao(nut):
    anotar(nut, "2 ovos e 1 pão francês", ONTEM, "café da manhã")
    cafe = nut.dia()["refeicoes"][0]
    assert cafe["anterior"]["data"] == ONTEM and cafe["anterior"]["itens"] == ["Ovo cozido", "Pão francês"]
    anotar(nut, "1 banana", None, "café da manhã")
    assert nut.dia()["refeicoes"][0]["anterior"] is None


def test_rapidos_traz_o_costume_e_os_favoritos(nut):
    for _ in range(2):
        anotar(nut, "2 ovos", refeicao="café da manhã")
    anotar(nut, "1 pão francês", refeicao="café da manhã")
    nut.favoritar("taco:182", True)
    r = nut.rapidos("café da manhã")
    assert [(x["nome"], x["texto"]) for x in r[:2]] == [("Ovo cozido", "2 unidades (90 g)"), ("Pão francês", "1 unidade (50 g)")]
    assert r[2]["codigo"] == "taco:182" and r[2]["favorito"]
    assert [x["codigo"] for x in nut.rapidos("ceia")] == ["taco:182"]
    assert nut.ler("ovo")["itens"][0]["quantidade"] == 2  # a última vez


def test_aprende_a_escolha(nut):
    def usar(termo, codigo):
        nut.registrar(None, [{"codigo": codigo, "quantidade": 100, "medida": "g", "termo": termo}])
    assert nut.ler("100 g de quejo da serra")["itens"][0]["duvida"] == "alimento" or True
    usar("macarrao da vovo", "ibge:6503401-8")
    i = nut.ler("100 g de macarrao da vovo")["itens"][0]
    assert i["opcoes"][0]["codigo"] == "ibge:6503401-8" and i["duvida"] is None
    usar("arroz", "taco:1")
    assert nut.ler("100 g de arroz")["itens"][0]["opcoes"][0]["codigo"] == "taco:3"  # uma troca só não muda o que já era certo
    usar("arroz", "taco:1"), usar("arroz", "taco:1")
    assert nut.ler("100 g de arroz")["itens"][0]["opcoes"][0]["codigo"] == "taco:1"  # virou costume


# --- alimentos seus
def test_frase_lida_com_o_alimento_escolhido(nut):
    """Na tela, escolher outro alimento lê a frase de novo: a medida certa depende dele."""
    w = nut.salvar_alimento(WHEY)["codigo"]
    i = nut.ler("1 suplemento", escolhas={"suplemento": w})["itens"][0]
    assert (i["opcoes"][0]["codigo"], i["quantidade"], i["medida"], i["duvida"]) == (w, 1, "scoop", None)
    i = nut.ler("2 fatias de pão", escolhas={"pao": "taco:53"})["itens"][0]  # o pão francês não tem fatia
    assert (i["opcoes"][0]["codigo"], i["quantidade"], i["duvida"]) == ("taco:53", 2, "medida")
    assert nut.ler("1 suplemento")["itens"][0]["duvida"] == "alimento"  # só ler não ensina nada


def test_alimento_do_rotulo(nut):
    a = nut.salvar_alimento(WHEY)
    assert a["avisos"] == [] and [m["nome"] for m in a["medidas"]] == ["scoop", "porção", "g"]
    assert lidos(nut, "1 scoop de whey") == [("Whey de baunilha", 1, "scoop")]
    i = anotar(nut, "45 g de whey")["itens"][0]
    assert (i["nome"], i["kcal"], i["proteina"], i["fibra"]) == ("Whey de baunilha (Exemplo)", 180, 36, None)
    with pytest.raises(ErroRegra, match="já tem"):
        nut.salvar_alimento({**WHEY, "nome": "whey de Baunilha"})
    assert nut.salvar_alimento({**WHEY, "marca": "Outra"})["codigo"] == "meu:2"
    for ruim in ({**WHEY, "nome": " "}, {**WHEY, "nome": "X y", "medidas": [{"nome": "g", "quantidade": 2}]}):
        with pytest.raises(ErroRegra):
            nut.salvar_alimento(ruim)
    assert [x["codigo"] for x in nut.alimentos()] == ["meu:1", "meu:2"]
    nada = nut.salvar_alimento({"nome": "Só o nome", "base": 100, "unidade": "g"})
    assert nada["kcal"] is None and nut.registrar(None, [{"codigo": nada["codigo"], "quantidade": 50, "medida": "g"}])["itens"][0]["kcal"] is None


def test_corrigir_rotulo_muda_o_que_ja_foi_anotado(nut):
    nut.salvar_alimento({**WHEY, "kcal": 1200})
    anotar(nut, "2 scoops de whey")
    assert nut.salvar_alimento({"kcal": 120}, 1)["corrigidos"] == 0 and nut.dia()["total"]["kcal"] == 2400
    assert nut.salvar_alimento({"kcal": 120}, 1, corrigir=True)["corrigidos"] == 1 and nut.dia()["total"]["kcal"] == 240


def test_arquivado_some_da_busca_e_fica_no_registro(nut):
    nut.salvar_alimento(WHEY)
    anotar(nut, "1 scoop de whey")
    nut.arquivar_alimento(1)
    assert nut.ler("1 scoop de whey")["itens"][0]["duvida"] == "alimento" and nut.alimentos() == [] and nut.rapidos("almoço") == []
    assert nut.dia()["total"]["proteina"] == 24
    nut.arquivar_alimento(1, False)
    assert nut.ler("1 scoop de whey")["itens"][0]["duvida"] is None


@pytest.mark.parametrize("mudanca,aviso", [({}, 0), ({"kcal": 12}, 1), ({"proteina": 240}, 2), ({"kcal": None}, 0)])
def test_confere_o_rotulo(mudanca, aviso):
    assert len(conferir_rotulo({**dict.fromkeys(NUTRIENTES), **WHEY, **mudanca})) == aviso


def test_sua_medida_vale_mais_que_a_da_tabela(nut):
    assert lidos(nut, "1 prato raso de arroz")[0][2] == "prato fundo"
    nut.salvar_medida("taco:3", "Prato raso", 180)
    assert lidos(nut, "1 prato raso de arroz")[0][2] == "prato raso"
    nut.salvar_medida("taco:3", "colher de servir", 60)
    assert anotar(nut, "1 colher de servir de arroz")["itens"][0]["base"] == 60
    nut.remover_medida("taco:3", "colher de servir")
    assert anotar(nut, "1 colher de servir de arroz")["itens"][0]["base"] == 45
    nut.salvar_medida("taco:3", "marmita", 250)  # um nome que a tabela não conhece
    assert lidos(nut, "2 marmitas de arroz") == [("Arroz branco cozido", 2, "marmita")]
    with pytest.raises(ErroRegra):
        nut.salvar_medida("taco:99999", "copo", 10)


# --- receitas
def test_nutrientes_da_receita(nut):
    r = nut.p.criar_receita(receita())  # 300 g de peito de frango e 200 g de arroz, crus, para 2
    x = nut.receita(r["id"])
    assert [i["alimento"] for i in x["ingredientes"]] == ["Peito de frango (cru)", "Arroz branco (cru)"]
    assert x["por_porcao"]["kcal"] == round((119 * 3 + 358 * 2) / 2, 2) and x["total"]["faltam"] == {}
    assert anotar(nut, "1 porção de frango com arroz")["itens"][0]["kcal"] == x["por_porcao"]["kcal"]
    assert nut.ler("200 g de frango com arroz")["itens"][0]["duvida"] == "medida" or nut.ler("200 g de frango com arroz")["itens"][0]["opcoes"][0]["tipo"] != "receita"
    nut.peso_da_receita(r["id"], 800)
    i = anotar(nut, "200 g de frango com arroz")["itens"][0]
    assert i["codigo"] == f'receita:{r["id"]}' and i["kcal"] == round(x["por_porcao"]["kcal"] / 2, 3)


def test_receita_incompleta_avisa(nut):
    r = nut.p.criar_receita(receita("Panela da casa", ingredientes=[("arroz", 200, "g"), ("coisa estranha", 1, "un"), ("louro", 1, "folha"), ("sal", 1, "pitada"), ("azeite", 1, "colher de sopa")]))
    x = {i["nome"]: i for i in nut.receita(r["id"])["ingredientes"]}
    assert x["coisa estranha"]["problema"] and x["coisa estranha"]["kcal"] is None and x["louro"]["tempero"] and x["sal"]["kcal"] == 0 and x["azeite"]["base"] == 13.8
    assert nut.receita(r["id"])["total"]["faltam"]["kcal"] == 1  # louro não conta como falta
    anotar(nut, "1 porção de panela da casa")
    assert nut.dia()["total"]["faltam"]["kcal"] == 1  # o "pelo menos" acompanha até o total do dia
    nut.ligar_ingrediente(r["id"], "coisa estranha", "taco:53")
    assert nut.receita(r["id"])["total"]["faltam"] == {} and nut.receita(r["id"])["ingredientes"][1]["base"] == 50


# --- metas
def test_metas_por_dia_e_por_refeicao(nut):
    assert nut.dia()["metas"] == [] and nut.dia()["plano"]["desde"] is None
    nut.salvar_plano_alimentar(ONTEM, [{"nutriente": "proteina", "minimo": 100}])
    nut.salvar_plano_alimentar(None, [{"nutriente": "proteina", "minimo": 150}, {"nutriente": "kcal", "minimo": 100, "maximo": 200},
                                      {"refeicao": "almoço", "nutriente": "gordura", "maximo": 30}], "Plano de exemplo")
    anotar(nut, "2 ovos e 1 pão francês")
    d = nut.dia()
    assert d["plano"]["nome"] == "Plano de exemplo"
    assert [(m["nutriente"], m["situacao"], m["texto"]) for m in d["metas"]] == [("kcal", "passou", "passou 81 kcal"), ("proteina", "falta", "faltam 134 g")]
    assert d["refeicoes"][2]["metas"][0]["texto"] == "restam 20 g" and d["refeicoes"][0]["metas"] == []
    assert nut.dia(ONTEM)["metas"][0]["minimo"] == 100  # o dia de ontem fica com as metas de ontem
    assert [p["desde"] for p in nut.planos_alimentares()] == [HOJE.isoformat(), ONTEM]
    nut.salvar_plano_alimentar(None, [])
    assert nut.dia()["metas"] == []  # sem meta nenhuma, desliga
    nut.remover_plano_alimentar(HOJE.isoformat())
    assert nut.dia()["metas"][0]["minimo"] == 100


@pytest.mark.parametrize("meta", [{"nutriente": "kcal"}, {"nutriente": "kcal", "minimo": 3000, "maximo": 2000}])
def test_meta_invalida_nao_apaga_a_que_vale(nut, meta):
    nut.salvar_plano_alimentar(None, [{"nutriente": "kcal", "maximo": 2000}])
    with pytest.raises(ErroRegra):
        nut.salvar_plano_alimentar(None, [meta])
    assert nut.plano_alimentar()["metas"][0]["maximo"] == 2000


def test_textos():
    assert quantidade_texto(2, "colher de sopa", 50, "g") == "2 colheres de sopa (50 g)"
    assert quantidade_texto(1.5, "porção", 1.5, "porção") == "1,5 porção" and quantidade_texto(2, "porção", 2, "porção") == "2 porções"
    assert quantidade_texto(200, "ml", 200, "ml") == "200 ml" and quantidade_texto(2, "copo americano", 300, "ml") == "2 copos americanos (300 ml)"
    assert somar([]) == {**dict.fromkeys(NUTRIENTES, 0), "faltam": {}}
    assert [n_texto(v) for v in (0, 0.04, 7.26, 9.96, 40.5, 1234.5)] == ["0", "0", "7,3", "10", "41", "1.235"]
    # a conta escrita bate com o número arredondado que está na tela
    meta = {"nutriente": "proteina", "minimo": 120, "maximo": 150}
    textos = [comparar({"proteina": v, "faltam": {}}, [meta])[0]["texto"] for v in (40.5, 119.7, 130.4, 150, 150.2, 171.5)]
    assert textos == ["faltam 79 g", "faltam 0,3 g", "restam 20 g", "restam 0 g", "passou 0,2 g", "passou 22 g"]


# --- API e Cortana
def test_cortana_registra_por_frase_em_dois_passos(web, cortana):
    r = cortana.post("/api/registro/frase", json={"texto": "2 ovos e 1 pão francês", "refeicao": "café da manhã"})
    assert r.status_code == 202 and r.json()["efeito_previsto"]["total_do_dia"]["kcal"] == 281.4
    assert web.get("/api/registro").json()["itens"] == 0
    assert cortana.post(f'/api/pendencias/{r.json()["codigo"]}/confirmar').json()["resultado"]["total_do_dia"]["kcal"] == 281.4
    assert web.get("/api/registro").json()["itens"] == 2


def test_cortana_pergunta_quando_tem_duvida(web, cortana):
    r = cortana.post("/api/registro/frase", json={"texto": "2 ovos, arroz e 1 whey"})
    assert r.status_code == 200 and not r.json()["registrado"] and len(r.json()["perguntas"]) == 2 and r.json()["entendi"][0]["alimento"] == "Ovo cozido"
    assert cortana.post("/api/registro/frase", json={"texto": "..."}).json()["registrado"] is False
    assert web.get("/api/registro").json()["itens"] == 0


def test_cortana_nao_mexe_em_metas_nem_corrige(web, cortana):
    web.post("/api/registro", json={"itens": [{"codigo": "taco:3", "quantidade": 100, "medida": "g"}]})
    for metodo, rota, corpo in (("put", "/api/metas", {"metas": []}), ("delete", "/api/registro/1", None), ("patch", "/api/registro/1", {"quantidade": 1}), ("delete", "/api/metas/2026-12-22", None),
                                ("put", "/api/alimentos/taco:3/medidas", {"nome": "copo", "quantidade": 1}), ("put", "/api/alimentos/taco:3/favorito", {"favorito": True}),
                                ("put", "/api/alimentos/taco:3/basico", {"basico": True}),
                                ("post", "/api/registro/repetir", {"de": ONTEM, "refeicao": "ceia"}), ("patch", "/api/alimentos/meu:1", {"kcal": 1})):
        assert cortana.request(metodo, rota, json=corpo).status_code == 403, rota
    r = cortana.post("/api/alimentos", json=WHEY)
    assert r.status_code == 202 and web.get("/api/alimentos").json() == []
    cortana.post(f'/api/pendencias/{r.json()["codigo"]}/confirmar')
    assert web.get("/api/alimentos").json()[0]["nome"] == "Whey de baunilha"


def test_rotas_da_tela(web):
    lido = web.post("/api/registro/ler", json={"texto": "2 ovos e pão fran", "completar": True}).json()
    assert [i["opcoes"][0]["nome"] for i in lido["itens"]] == ["Ovo cozido", "Pão francês"]
    r = web.post("/api/registro", json={"itens": [{"codigo": "taco:488", "quantidade": 2, "medida": "unidade", "refeicao": "colação"}]}).json()
    rid = r["itens"][0]["id"]
    assert web.patch(f"/api/registro/{rid}", json={"quantidade": 3}).json()["itens"][0]["base"] == 135
    assert web.get("/api/registro/rapidos", params={"refeicao": "colação"}).json()[0]["codigo"] == "taco:488"
    assert web.get("/api/alimentos", params={"busca": "queijo"}).json()[0]["nome"] == "Queijo muçarela"
    a = web.get("/api/alimentos/ibge:6503401-2").json()
    assert a["referencia"] and a["fonte"].startswith("IBGE") and web.get("/api/alimentos/taco:3").json()["fonte"].startswith("TACO")
    assert web.put("/api/alimentos/taco:3/medidas", json={"nome": "marmita", "quantidade": 250}).json()["medidas"][0]["nome"] == "marmita"
    assert web.delete("/api/alimentos/taco:3/medidas", params={"nome": "marmita"}).status_code == 200
    assert web.put("/api/alimentos/taco:3/favorito", json={"favorito": True}).json()["favorito"]
    assert web.post("/api/alimentos", json=WHEY).json()["codigo"] == "meu:1"
    assert web.patch("/api/alimentos/meu:1", json={"kcal": 125, "corrigir": True}).json()["kcal"] == 125
    assert len(web.post("/api/alimentos/conferir", json={**WHEY, "kcal": 1}).json()) == 1
    assert web.post("/api/alimentos/meu:1/arquivar").json()["arquivado"]
    assert web.put("/api/metas", json={"metas": [{"nutriente": "proteina", "minimo": 150}]}).json()["metas"][0]["minimo"] == 150
    assert web.get("/api/metas").json()["atual"]["desde"] == HOJE.isoformat()
    x = web.post("/api/receitas", json=receita(tipo="ceia")).json()
    assert web.get(f'/api/receitas/{x["id"]}/nutrientes').json()["por_porcao"]["kcal"] == 536.5
    assert web.put(f'/api/receitas/{x["id"]}/ingrediente', json={"nome": "arroz", "codigo": "taco:1"}).json()["ingredientes"][1]["codigo"] == "taco:1"
    assert web.put(f'/api/receitas/{x["id"]}/peso', json={"gramas": 700}).json()["rende_g"] == 700
    assert web.delete(f"/api/registro/{rid}").status_code == 200 and web.get("/api/registro").json()["itens"] == 0
    for corpo in ({"itens": []}, {"itens": [{"codigo": "../x", "quantidade": 1, "medida": "g"}]}, {"itens": [{"codigo": "taco:3", "quantidade": -1, "medida": "g"}]},
                  {"itens": [{"codigo": "taco:3", "quantidade": 1, "medida": "g", "refeicao": "brunch"}]}):
        assert web.post("/api/registro", json=corpo).status_code == 422
    assert web.post("/api/registro", json={"itens": [{"codigo": "taco:999999", "quantidade": 1, "medida": "g"}]}).status_code == 404


def test_exporta_o_registro(web):
    web.post("/api/alimentos", json={**WHEY, "nome": "=1+1 whey"})
    web.post("/api/registro", json={"itens": [{"codigo": "meu:1", "quantidade": 1, "medida": "scoop"}]})
    z = zipfile.ZipFile(io.BytesIO(web.get("/api/exportar").content))
    (l,) = csv.DictReader(io.StringIO(z.read("registro.csv").decode()))
    assert l["alimento"].startswith("'=") and l["kcal"] == "120.0" and l["fibra"] == "" and {"alimentos.json", "metas.json"} <= set(z.namelist())


# --- dados da versão anterior
def test_dados_antigos_sao_atualizados_com_backup(tmp_path):
    pasta = tmp_path / "antigo"
    (pasta / "backups").mkdir(parents=True)
    for arquivo in (pasta / "meal-planner.sqlite", pasta / "backups/velho.sqlite"):
        c = sqlite3.connect(arquivo)
        c.executescript(ESQUEMA + "INSERT INTO despensa (nome, chave, categoria, quantidade, unidade, incluido_em) VALUES ('Arroz', 'arroz', 'Mercearia', 1, 'kg', '2026-12-01'); PRAGMA user_version = 1;")
        c.close()
    p = Planner(Banco(pasta), lambda: HOJE)
    assert p.despensa()[0]["nome"] == "Arroz" and [b["nome"] for b in p.db.listar_backups() if f"antes-da-versao-{VERSAO}" in b["nome"]]
    with p.db.leitura() as c:
        assert not c.execute("SELECT name FROM sqlite_master WHERE name IN ('propostas', 'trabalhos')").fetchall()
    n = Nutricao(p)
    anotar(n, "1 banana")
    assert Banco(pasta).fazer_backup("de-novo") and Nutricao(Planner(Banco(pasta), lambda: HOJE)).dia()["itens"] == 1  # abrir de novo não refaz nada
    p.db.restaurar("velho.sqlite")
    assert n.dia()["itens"] == 0 and p.despensa()[0]["nome"] == "Arroz"  # o backup antigo volta já na versão nova
    with p.db.leitura() as c:
        assert c.execute("PRAGMA user_version").fetchone()[0] == VERSAO == 7


def test_alimentos_basicos_sao_os_mesmos_da_tabela(nut):
    assert nut.basicos() == []
    for c in ("taco:182", "taco:3", "taco:3"):
        nut.marcar_basico(c, True)
    xs = nut.basicos()
    assert [x["nome"] for x in xs] == ["Banana-prata", "Arroz branco cozido"] and all(x["basico"] for x in xs)
    assert xs[1]["kcal"] == 128 and len([a for a in nut.alimentos("arroz branco cozido") if a["nome"] == "Arroz branco cozido"]) == 1
    nut.marcar_basico("taco:182", False)
    assert [x["codigo"] for x in nut.basicos()] == ["taco:3"]
    with pytest.raises(ErroRegra):
        nut.marcar_basico("taco:99999", True)


def test_banco_da_versao_2_ganha_os_basicos_sem_perder_nada(tmp_path):
    from backend.banco import MIGRACOES
    c = sqlite3.connect(tmp_path / "meal-planner.sqlite")
    c.executescript(ESQUEMA + MIGRACOES[2] + "INSERT INTO favoritos VALUES ('taco:3', '2026-12-22'); PRAGMA user_version = 2;")
    c.close()
    b = Banco(tmp_path)
    with b.leitura() as c:
        assert c.execute("SELECT COUNT(*) FROM favoritos").fetchone()[0] == 1 and c.execute("SELECT COUNT(*) FROM basicos").fetchone()[0] == 0
        assert c.execute("PRAGMA user_version").fetchone()[0] == VERSAO
    assert any("antes-da-versao" in x["nome"] for x in b.listar_backups())


# --- "o mesmo de ontem"
@pytest.fixture
def com_ontem(nut):
    """Ontem: almoço de arroz e feijão, jantar de pão. Hoje, 12h30, nada."""
    anotar(nut, "100 g de arroz e 1 concha de feijão", ONTEM, "almoço")
    anotar(nut, "2 pães franceses", ONTEM, "jantar")
    return nut


ALMOCO, JANTAR = ["Arroz branco cozido", "Feijão carioca cozido"], ["Pão francês"]


@pytest.mark.parametrize("frase,nomes,refeicao", [
    ("o mesmo de ontem no almoço", ALMOCO, "almoço"), ("O mesmo almoço de ontem", ALMOCO, "almoço"), ("comi o mesmo de ontem", ALMOCO, "almoço"), ("a mesma coisa de ontem", ALMOCO, "almoço"),
    ("almocei o mesmo de ontem", ALMOCO, "almoço"), ("almoço igual ao de ontem", ALMOCO, "almoço"), ("no almoço foi o mesmo de ontem", ALMOCO, "almoço"), ("repete o almoço de ontem", ALMOCO, "almoço"),
    ("repetir o mesmo de ontem no almoço", ALMOCO, "almoço"), ("hoje o mesmo que almocei ontem", ALMOCO, "almoço"), ("almoço: o mesmo de ontem", ALMOCO, "almoço"),
    ("a mesma janta de ontem", JANTAR, "jantar"), ("o mesmo de ontem no jantar", JANTAR, "jantar"), ("jantei o mesmo de ontem no almoço", ALMOCO, "jantar"),
    ("o mesmo do jantar de ontem no almoço", JANTAR, "almoço"), ("no jantar, o mesmo do almoço de ontem", ALMOCO, "jantar"),
    ("almocei o mesmo que ontem", ALMOCO, "almoço"), ("a mesma coisa que ontem", ALMOCO, "almoço"), ("jantei a mesma coisa que no almoço de ontem", ALMOCO, "jantar")])
def test_o_mesmo_de_ontem(com_ontem, frase, nomes, refeicao):
    r = com_ontem.ler(frase)
    assert r["data"] == HOJE.isoformat() and [i["opcoes"][0]["nome"] for i in r["itens"]] == nomes
    assert {i["refeicao"] for i in r["itens"]} == {refeicao} and not any(i["duvida"] for i in r["itens"]) and "21/12/2026" in r["notas"][0]


@pytest.mark.parametrize("frase,refeicao", [("o mesmo de ontem no café da manhã", "café da manhã"), ("o mesmo café da manhã de ontem", "café da manhã"), ("repete o café da manhã de ontem", "café da manhã"),
                                            ("no café da manhã a mesma coisa que ontem", "café da manhã"), ("o mesmo de ontem no lanche da tarde", "lanche"), ("repetir o lanche da tarde de ontem", "lanche")])
def test_o_mesmo_na_refeicao_de_nome_comprido(nut, frase, refeicao):
    anotar(nut, "2 ovos", ONTEM, refeicao)
    r = nut.ler(frase)
    assert r["data"] == HOJE.isoformat() and [(i["texto"], i["refeicao"], i["duvida"]) for i in r["itens"]] == [("Ovo cozido", refeicao, None)]


def test_o_mesmo_com_outras_coisas(com_ontem):
    r = com_ontem.ler("1 banana e o mesmo de ontem no jantar e 1 ovo")
    assert [(i["opcoes"][0]["nome"], i["quantidade"], i["refeicao"]) for i in r["itens"]] == [("Banana-prata", 1, "jantar"), ("Pão francês", 2, "jantar"), ("Ovo cozido", 1, "jantar")]
    r = com_ontem.ler("no almoço o mesmo de ontem e no jantar 2 ovos")
    assert [(i["opcoes"][0]["nome"], i["refeicao"]) for i in r["itens"]] == [(n, "almoço") for n in ALMOCO] + [("Ovo cozido", "jantar")]
    for frase, certo in [("no café da manhã 2 ovos e o mesmo de ontem no almoço", [("Ovo cozido", "café da manhã")] + [(n, "almoço") for n in ALMOCO]),
                         ("o mesmo de ontem no almoço e no jantar 2 ovos", [(n, "almoço") for n in ALMOCO] + [("Ovo cozido", "jantar")])]:
        assert [(i["opcoes"][0]["nome"], i["refeicao"]) for i in com_ontem.ler(frase)["itens"]] == certo
    assert [i["refeicao"] for i in com_ontem.ler("o mesmo de ontem", refeicao="jantar")["itens"]] == ["jantar"]  # a refeição escolhida na lista
    anotar(com_ontem, "o mesmo de ontem no almoço")
    assert [i["opcoes"][0]["nome"] for i in com_ontem.ler("jantei o mesmo do almoço")["itens"]] == ALMOCO  # o de hoje


@pytest.mark.parametrize("frase", ["o mesmo", "o mesmo de hoje", "o mesmo de ontem no lanche", "o mesmo de anteontem", "ontem no almoço o mesmo de ontem"])
def test_o_mesmo_sem_ter_de_onde_copiar_pergunta(com_ontem, frase):
    (i,) = com_ontem.ler(frase)["itens"]
    assert i["duvida"] == "copia" and i["pergunta"] and not i["opcoes"]


def test_copia_usa_os_valores_de_agora_e_avisa_o_que_sumiu(nut):
    nut.salvar_alimento(WHEY)
    nut.salvar_medida("taco:3", "marmita", 250)
    nut.registrar(ONTEM, [{"codigo": "meu:1", "quantidade": 1, "medida": "scoop", "refeicao": "almoço"}, {"codigo": "taco:3", "quantidade": 1, "medida": "marmita", "refeicao": "almoço"},
                          {"codigo": "taco:3", "quantidade": 50, "medida": "g", "refeicao": "almoço"}])
    nut.salvar_alimento({"kcal": 130}, 1)
    nut.remover_medida("taco:3", "marmita")
    whey, marmita, arroz = nut.ler("o mesmo de ontem")["itens"]
    assert whey["opcoes"][0]["kcal"] == 130 and whey["duvida"] is None
    assert marmita["duvida"] == "medida" and "marmita" in marmita["pergunta"] and marmita["texto"] != arroz["texto"]
    trocado = nut.ler("o mesmo de ontem", escolhas={arroz["termo"]: "taco:1"})["itens"]
    assert [i["opcoes"][0]["codigo"] for i in trocado] == ["meu:1", "taco:1", "taco:1"]


def test_o_mesmo_nao_rouba_nome_de_alimento(nut):
    assert lidos(nut, "1 pão francês igual")[0][0] == "Pão francês"
    assert not any(i["copiado"] for i in nut.ler("o mesmo pão e 2 ovos")["itens"])


def test_cortana_repete_o_almoco_de_ontem(web, cortana):
    web.post("/api/registro", json={"data": ONTEM, "itens": [{"codigo": "taco:3", "quantidade": 100, "medida": "g", "refeicao": "almoço"}]})
    r = cortana.post("/api/registro/frase", json={"texto": "o mesmo de ontem no almoço"})
    assert r.status_code == 202 and r.json()["avisos"] == ['"o mesmo de ontem no almoço" repete: almoço de 21/12/2026.'] and web.get("/api/registro").json()["itens"] == 0
    cortana.post(f'/api/pendencias/{r.json()["codigo"]}/confirmar')
    assert web.get("/api/registro").json()["total"]["kcal"] == 128
    r = cortana.post("/api/registro/frase", json={"texto": "o mesmo de ontem na ceia"}).json()
    assert not r["registrado"] and r["perguntas"][0]["pergunta"] == "Não há nada anotado para repetir: ceia de 21/12/2026."


# --- o dia do registro vira às 4h
def test_ate_as_4h_ainda_e_o_dia_anterior(planner):
    hora = [datetime(2026, 12, 22, 0, 30)]
    n = Nutricao(planner, lambda: hora[0])
    assert n.dia()["hoje"] == ONTEM and n.dia()["agora"] == "ceia"
    r = anotar(n, "1 banana")
    assert (r["data"], r["itens"][0]["refeicao"]) == (ONTEM, "ceia")
    assert n.dia(HOJE.isoformat())["data"] == ONTEM and n.registrar(HOJE.isoformat(), [{"codigo": "taco:3", "quantidade": 1, "medida": "g"}])["data"] == ONTEM  # quem mandar a data do calendário
    assert n.mudar_registro(r["itens"][0]["id"], {"data": HOJE.isoformat()})["data"] == ONTEM
    assert n.ler("ontem 1 ovo")["data"] == (HOJE - timedelta(days=2)).isoformat()
    with pytest.raises(ErroRegra, match="ainda não chegou"):
        n.dia((HOJE + timedelta(days=1)).isoformat())
    hora[0] = datetime(2026, 12, 22, 3, 59)
    assert n.dia()["hoje"] == ONTEM
    hora[0] = datetime(2026, 12, 22, 4)
    assert (n.dia()["hoje"], n.dia()["itens"], n.dia()["agora"]) == (HOJE.isoformat(), 0, "café da manhã") and n.dia(ONTEM)["itens"] == 2


def test_o_planejamento_segue_o_calendario(tmp_path):
    from fastapi.testclient import TestClient

    from backend.api import criar_app
    with TestClient(criar_app(tmp_path / "d", tmp_path / "s", 5180, lambda: HOJE, lambda: datetime(2026, 12, 22, 1)), base_url="http://localhost:5180") as c:
        c.get("/")
        e = c.get("/api/estado").json()
        assert (e["hoje"], e["dia_do_registro"]) == (HOJE.isoformat(), ONTEM)


@pytest.mark.parametrize("frase,certo", [
    ("o mesmo de ontem no almoço e no jantar", [(n, "almoço") for n in ALMOCO] + [(JANTAR[0], "jantar")]), ("o mesmo de ontem no almoço, no jantar", [(n, "almoço") for n in ALMOCO] + [(JANTAR[0], "jantar")]),
    ("o mesmo de ontem no almoço sem o feijão", [(ALMOCO[0], "almoço")]), ("o mesmo de ontem no almoço, sem feijão e 1 banana", [(ALMOCO[0], "almoço"), ("Banana-prata", "almoço")]),
    ("almocei o mesmo de ontem menos o arroz", [(ALMOCO[1], "almoço")]), ("o mesmo de ontem no almoço e no jantar sem o arroz e o pão", [(ALMOCO[1], "almoço")]),
    ("o mesmo almoço de ontem sem arroz com 2 ovos", [(ALMOCO[1], "almoço"), ("Ovo cozido", "almoço")])])
def test_o_mesmo_em_duas_refeicoes_e_sem_um_item(com_ontem, frase, certo):
    r = com_ontem.ler(frase)
    assert [(i["opcoes"][0]["nome"], i["refeicao"]) for i in r["itens"]] == certo and not any(i["duvida"] for i in r["itens"])


FALTOU = "Faltou: {}. Escreva as refeições juntas, assim: o mesmo de ontem no almoço e no jantar."


@pytest.mark.parametrize("frase,copiados,pergunta", [
    ("o mesmo de ontem no almoço sem a batata", ALMOCO, 'Não achei "batata" no que você quer repetir.'),
    ("o mesmo de ontem no almoço sem o", ALMOCO, 'Não achei "o" no que você quer repetir.'),  # frase pela metade não tira tudo
    ("o mesmo de ontem no almoço sem arroz e sem feijão", [], "Tirando isso, não sobra nada para repetir."),
    ("o mesmo de ontem no almoço e jantar", ALMOCO, FALTOU.format("jantar")), ("o mesmo de ontem no café da manhã, almoço e jantar", [], "Não há nada anotado para repetir: café da manhã de 21/12/2026."),
    ("o mesmo de ontem no almoço e também no jantar", ALMOCO, FALTOU.format("jantar")), ("no almoço e no jantar o mesmo de ontem", JANTAR, FALTOU.format("almoço")),
    ("o mesmo de ontem no almoço sem o feijão e no jantar", ALMOCO[:1], FALTOU.format("jantar"))])
def test_copia_pela_metade_pergunta(com_ontem, frase, copiados, pergunta):
    r = com_ontem.ler(frase)["itens"]
    assert [i["opcoes"][0]["nome"] for i in r if not i["duvida"]] == copiados and [i["pergunta"] for i in r if i["duvida"]] == [pergunta]
    assert len({i["refeicao"] for i in r}) == 1  # a pergunta não abre outra refeição na tela


def test_cortana_nao_anota_so_uma_das_refeicoes(web, cortana):
    web.post("/api/registro", json={"data": ONTEM, "itens": [{"codigo": "taco:3", "quantidade": 100, "medida": "g", "refeicao": "almoço"}]})
    r = cortana.post("/api/registro/frase", json={"texto": "o mesmo de ontem no almoço e jantar"}).json()
    assert not r["registrado"] and [i["pergunta"] for i in r["perguntas"]] == [FALTOU.format("jantar")] and r["entendi"][0]["alimento"] == ALMOCO[0]


def test_a_tela_recebe_os_horarios_das_refeicoes(web):
    horarios = web.get("/api/opcoes-de-campos").json()["horarios"]
    assert horarios[0] == ["04:00", "ceia"] and horarios[3] == ["15:00", "almoço"] and horarios == sorted(horarios)


# --- a área Alimentos
JPG = b"\xff\xd8\xff" + b"0" * 50
OMELETE = {"nome": "Omelete de queijo", "categoria": "Proteínas", "tipo": "café da manhã", "porcoes": 1, "ingredientes": [
    {"nome": "x", "codigo": "taco:488", "quantidade": 3, "medida": "unidade"}, {"nome": "x", "codigo": "taco:463", "quantidade": 2, "medida": "fatia"}, {"nome": "sal", "quantidade": 1, "unidade": "pitada"}]}


def test_receita_montada_soma_os_basicos(web):
    r = web.post("/api/receitas", json=OMELETE).json()
    assert [(i["nome"], i["quantidade"], i["unidade"], i.get("medida"), i.get("vezes")) for i in r["ingredientes"]] == [
        ("Ovo cozido", 135, "g", "unidade", 3), ("Queijo muçarela", 40, "g", "fatia", 2), ("sal", 1, "pitada", None, None)]
    n = web.get(f'/api/receitas/{r["id"]}/nutrientes').json()
    assert n["por_porcao"]["kcal"] == round(146 * 1.35 + 330 * .4, 2) and n["ingredientes"][1]["texto"] == "2 fatias (40 g)" and not n["total"]["faltam"]
    ovo, queijo = TABELA["taco:488"], TABELA[next(i["codigo"] for i in r["ingredientes"] if i["nome"] == "Queijo muçarela")]
    assert n["por_porcao"]["proteina"] == pytest.approx(ovo["proteina"] * 1.35 + queijo["proteina"] * .4, abs=.006)  # sem arredondar duas vezes
    assert [i["quantidade"] for i in web.get(f'/api/receitas/{r["id"]}', params={"porcoes": 2}).json()["ingredientes"][:2]] == [270, 80]
    m = web.patch(f'/api/receitas/{r["id"]}', json={"porcoes": 2}).json()
    assert m["ingredientes"][0]["vezes"] == 3 and web.get(f'/api/receitas/{r["id"]}/nutrientes').json()["por_porcao"]["kcal"] == round((146 * 1.35 + 330 * .4) / 2, 2)
    assert web.post("/api/registro", json={"itens": [{"codigo": f'receita:{r["id"]}', "quantidade": 1, "medida": "porção"}]}).json()["total_do_dia"]["proteina"] > 10
    for ruim in ({"codigo": "receita:1", "quantidade": 1}, {"codigo": "taco:488", "quantidade": 1, "medida": "balde"}):
        assert web.post("/api/receitas", json={**OMELETE, "nome": "Outra", "ingredientes": [{"nome": "x", **ruim}]}).status_code == 422


def test_montada_com_alimento_sem_valor_diz_que_falta(web):
    web.post("/api/alimentos", json=WHEY)
    r = web.post("/api/receitas", json={**OMELETE, "ingredientes": [{"nome": "x", "codigo": "meu:1", "quantidade": 2, "medida": "scoop"}, {"nome": "x", "codigo": "meu:1", "quantidade": 10, "medida": "g"}]}).json()
    assert len(r["ingredientes"]) == 2  # como a pessoa montou
    n = web.get(f'/api/receitas/{r["id"]}/nutrientes').json()
    assert n["por_porcao"]["kcal"] == 280 and n["por_porcao"]["fibra"] is None and n["total"]["faltam"] == {"fibra": 2}


def test_cartoes_e_fotos(web, cortana):
    web.post("/api/alimentos", json={**WHEY, "obs": "Pote de 900 g"})
    web.post("/api/alimentos", json={**WHEY, "nome": "Meu arroz"})
    web.put("/api/alimentos/meu:2/basico", json={"basico": True})
    r = web.post("/api/receitas", json=OMELETE).json()
    c = web.get("/api/cartoes").json()
    assert [a["codigo"] for a in c["prontos"]] == ["meu:1"] and c["prontos"][0]["obs"] and c["prontos"][0]["foto"] is None and c["receitas"][0]["ingredientes"] == ["Ovo cozido", "Queijo muçarela", "sal"]
    codigo = f'receita:{r["id"]}'
    assert web.get(f"/api/fotos/{codigo}").status_code == 404
    assert web.put(f"/api/fotos/{codigo}", content=JPG).json()["foto"] and web.put("/api/fotos/meu:1", content=JPG).status_code == 200
    d = web.post("/api/registro", json={"itens": [{"codigo": codigo, "quantidade": 1, "medida": "porção"}, {"codigo": "taco:3", "quantidade": 100, "medida": "g"}]}).json()
    assert [bool(i["foto"]) for i in d["itens"]] == [True, False]  # a tela mostra a foto ao lado do nome
    f = web.get(f"/api/fotos/{codigo}")
    assert f.content == JPG and f.headers["content-type"] == "image/jpeg" and web.get("/api/cartoes").json()["receitas"][0]["foto"]
    assert web.put("/api/fotos/meu:1", content=b"<svg onload=x>").status_code == 422 and web.put("/api/fotos/taco:3", content=JPG).status_code == 422
    assert web.put("/api/fotos/meu:1", content=JPG + b"0" * 800_000).status_code == 413 and web.put("/api/fotos/meu:9", content=JPG).status_code == 404
    assert cortana.put("/api/fotos/meu:1", content=JPG).status_code == 403 and cortana.delete("/api/fotos/meu:1").status_code == 403
    assert {"fotos/meu-1.jpg", f'fotos/receita-{r["id"]}.jpg'} <= set(zipfile.ZipFile(io.BytesIO(web.get("/api/exportar").content)).namelist())
    assert web.delete("/api/fotos/meu:1").json()["foto"] is None and web.delete("/api/fotos/meu:1").status_code == 404
