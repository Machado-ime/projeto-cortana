from datetime import timedelta

import pytest
from conftest import HOJE, receita

from backend import unidades as u
from backend.banco import Banco, ErroRegra
from backend.restricoes import interpretar, violacoes


def dia(n):
    return (HOJE + timedelta(days=n)).isoformat()


def item(nome, q, un, validade=None):
    return {"nome": nome, "quantidade": q, "unidade": un, "validade": validade}


# --- unidades e nomes
@pytest.mark.parametrize("texto,esperado", [
    ("300 g de peito de frango", ("peito de frango", 300, "g")), ("1,5 kg batata", ("batata", 1.5, "kg")),
    ("2 colheres de sopa de azeite", ("azeite", 2, "colher de sopa")), ("3 ovos", ("ovos", 3, "un")),
    ("1/2 xícara de leite", ("leite", 0.5, "xícara")), ("1.000 g arroz", ("arroz", 1000, "g")),
    ("2 dentes de alho", ("alho", 2, "dente")), ("0.5 l leite", ("leite", 0.5, "l"))])
def test_le_ingrediente(texto, esperado):
    i = u.ler_ingrediente(texto)
    assert (i["nome"], i["quantidade"], i["unidade"]) == esperado


@pytest.mark.parametrize("texto", ["sal a gosto", "", "0 g arroz", "-2 un ovo"])
def test_recusa_ingrediente(texto):
    with pytest.raises(ValueError):
        u.ler_ingrediente(texto)


def test_nomes_equivalentes():
    assert u.chave("Tomates maduros") == u.chave("tomate") == u.chave("TOMATE picado")
    assert u.chave("pimenta-do-reino") == u.chave("Pimenta do Reino")
    assert u.chave("limões") == u.chave("limão") and u.chave("pães") == u.chave("pão")
    assert u.chave("leite de coco") != u.chave("leite")


@pytest.mark.parametrize("nome,cat", [("Leite de coco", "Mercearia"), ("leite", "Frios e laticínios"), ("tomate", "Hortifrúti"),
    ("extrato de tomate", "Mercearia"), ("peito de frango", "Açougue e peixaria"), ("pão francês", "Padaria"), ("sal", "Temperos e condimentos"),
    ("ervilha congelada", "Congelados"), ("sabão", "Outros")])
def test_categorias(nome, cat):
    assert u.categoria(nome) == cat


# --- restrições
@pytest.mark.parametrize("regra,ruim", [("sem lactose", "queijo minas"), ("Alergia a amendoim", "paçoca"), ("glúten", "macarrão"), ("vegetariana", "bacon"),
    ("vegano", "ovos"), ("vegano", "mel"), ("não como coentro", "coentro fresco"), ("intolerância à lactose", "creme de leite"), ("frutos do mar", "camarões"),
    ("castanhas", "castanha de caju")])
def test_restricao_barra(regra, ruim):
    assert violacoes([ruim], [regra])


@pytest.mark.parametrize("regra,bom", [("sem lactose", "leite de coco"), ("sem lactose", "leite sem lactose"), ("vegano", "carne de soja"), ("sem glúten", "pão sem glúten"),
    ("sem glúten", "macarrão de arroz"), ("castanhas", "noz-moscada"), ("ovo", "couve"), ("sem lactose", "peito de frango")])
def test_restricao_deixa_passar(regra, bom):
    assert not violacoes([bom], [regra])


def test_dieta_que_o_codigo_nao_confere():
    assert interpretar("diabetes")["tipo"] == "não verificável"


# --- despensa
def test_despensa_soma_sem_duplicar(planner):
    planner.adicionar_despensa([item("Arroz", 1, "kg")])
    planner.adicionar_despensa([item("arroz", 500, "g")])
    (a,) = planner.despensa()
    assert (a["quantidade"], a["unidade"]) == (1.5, "kg")


def test_despensa_separa_validade_e_unidade(planner):
    planner.adicionar_despensa([item("Tomate", 2, "un"), item("Tomate", 300, "g"), item("Tomate", 2, "un", dia(2))])
    assert len(planner.despensa()) == 3


def test_quantidade_negativa_e_zero(planner):
    i = planner.adicionar_despensa([item("Ovo", 6, "un")])[0]
    with pytest.raises(ErroRegra):
        planner.atualizar_despensa(i["id"], {"quantidade": -1})
    with pytest.raises(ErroRegra):
        planner.adicionar_despensa([item("Leite", 1, "l"), item("Ovo", -3, "un")])
    assert [x["nome"] for x in planner.despensa()] == ["Ovo"]  # o leite não ficou pela metade
    planner.atualizar_despensa(i["id"], {"quantidade": 0})
    assert planner.despensa() == []


def test_vencendo_primeiro(planner):
    planner.adicionar_despensa([item("Arroz", 1, "kg"), item("Iogurte", 1, "un", dia(3)), item("Leite", 1, "l", dia(1)), item("Queijo", 200, "g", dia(20))])
    assert [i["nome"] for i in planner.despensa()] == ["Leite", "Iogurte", "Queijo", "Arroz"]
    assert [i["nome"] for i in planner.vencendo()] == ["Leite", "Iogurte"]


# --- receitas
def test_receita_porcoes_busca_e_repetida(planner):
    r = planner.criar_receita(receita())
    assert planner.receita(r["id"], 4)["ingredientes"][0]["quantidade"] == 600
    assert planner.receita(r["id"])["ingredientes"][0]["quantidade"] == 300
    assert planner.receitas("frango") and planner.receitas("ARROZ") and not planner.receitas("peixe")
    with pytest.raises(ErroRegra):
        planner.criar_receita(receita("frango com arroz"))
    planner.arquivar_receita(r["id"])
    assert planner.receitas() == [] and planner.receitas(arquivadas=True)


# --- planejamento, repetição e consumo
def plano(planner, **k):
    r = planner.criar_receita(receita(**k))
    return r, planner.salvar_plano(None, [{"receita_id": r["id"], "porcoes": k.get("porcoes", 2)}])


def test_semana_comeca_no_dia_escolhido(planner):
    assert planner.inicio_da_semana(HOJE).isoformat() == "2026-12-20"  # domingo
    planner.salvar_preferencias({"inicio_semana": "segunda"})
    assert planner.inicio_da_semana(HOJE).isoformat() == "2026-12-21"


def test_plano_acrescenta_na_mesma_semana(planner):
    r, p1 = plano(planner)
    p2 = planner.salvar_plano(None, [{"receita_id": r["id"]}])
    assert p1["id"] == p2["id"] and len(p2["refeicoes"]) == 2
    assert p2["refeicoes"][0]["data"] != p2["refeicoes"][1]["data"]
    with pytest.raises(ErroRegra):
        planner.salvar_plano(None, [{"receita_id": r["id"], "data": dia(30)}])


def test_repeticao_14_dias_e_frequentes(planner):
    a, b = planner.criar_receita(receita("Sopa")), planner.criar_receita(receita("Omelete"))
    for n in (-13, -20, -25, -28):
        planner.salvar_plano(dia(n), [{"receita_id": a["id"] if n == -13 else b["id"], "data": dia(n)}])
    recentes, frequentes = planner.repeticao()
    assert recentes == {"sopa"} and frequentes == {"omelete"}


def test_cozinhar_baixa_o_que_vence_antes(planner):
    planner.adicionar_despensa([item("peito de frango", 200, "g", dia(9)), item("Peito de frango", 0.2, "kg", dia(1)), item("Arroz", 1, "un")])
    _, p = plano(planner)
    r = planner.registrar_cozida(p["refeicoes"][0]["id"])
    frango = [i for i in planner.despensa() if "frango" in i["nome"].lower()]
    assert len(frango) == 1 and frango[0]["quantidade"] == 100 and frango[0]["validade"] == dia(9)
    assert r["nao_baixados"][0]["nome"] == "arroz" and "outra unidade" in r["nao_baixados"][0]["motivo"]
    with pytest.raises(ErroRegra):
        planner.registrar_cozida(p["refeicoes"][0]["id"])


def test_plano_recusa_restricao(planner):
    r = planner.criar_receita(receita(ingredientes=[("queijo", 100, "g")]))
    planner.salvar_preferencias({"restricoes": ["lactose"]})
    with pytest.raises(ErroRegra):
        planner.salvar_plano(None, [{"receita_id": r["id"]}])
    assert planner.planos() == []


# --- compras
def achar(lista, nome):
    return [i for i in lista["itens"] if i["nome"].lower() == nome]


def test_lista_consolida_escala_e_desconta(planner):
    a = planner.criar_receita(receita("A", ingredientes=[("arroz", 200, "g"), ("cebola", 1, "un"), ("tomate", 2, "un")]))
    b = planner.criar_receita(receita("B", ingredientes=[("Arroz", 0.1, "kg"), ("cebolas", 1, "un"), ("feijão", 100, "g")]))
    planner.adicionar_despensa([item("arroz", 300, "g"), item("tomate", 500, "g"), item("feijão", 1, "kg"), item("cebola", 5, "un", dia(-1))])
    p = planner.salvar_plano(None, [{"receita_id": a["id"], "porcoes": 4}, {"receita_id": b["id"], "porcoes": 2}])
    l = planner.gerar_lista(p["id"])
    (arroz,), (cebola,), (tomate,) = achar(l, "arroz"), achar(l, "cebola"), achar(l, "tomate")
    assert (arroz["quantidade"], arroz["unidade"]) == (200, "g")  # 400 + 100 - 300
    assert cebola["quantidade"] == 3 and "vencido" in cebola["obs"]
    assert tomate["quantidade"] == 4 and "outra unidade" in tomate["obs"]
    assert not achar(l, "feijão")
    assert {i["nome"] for i in l["itens"] if i["essencial"]} == {"ovos", "pão", "leite", "manteiga", "sal", "pimenta-do-reino", "óleo"}


def test_essencial_que_conflita_sai(planner):
    planner.salvar_preferencias({"restricoes": ["lactose"]})
    _, p = plano(planner)
    l = planner.gerar_lista(p["id"])
    assert not achar(l, "leite") and len(l["avisos"]) == 2


def test_guardar_compras_uma_vez(planner):
    _, p = plano(planner)
    l = planner.gerar_lista(p["id"])
    arroz, ovos = achar(l, "arroz")[0], achar(l, "ovos")[0]
    for i in (arroz, ovos):
        planner.atualizar_item_lista(i["id"], {"comprado": True})
    r = planner.guardar_compras(l["id"], [{"id": arroz["id"], "validade": dia(60), "quantidade": 1, "unidade": "kg"}])
    assert r["guardados"] == ["arroz"] and r["sem_quantidade"] == ["ovos"]
    planner.guardar_compras(l["id"], [])
    assert planner.despensa()[0]["quantidade"] == 1


def test_refazer_lista_nao_compra_de_novo(planner):
    r, p = plano(planner)
    l = planner.gerar_lista(p["id"])
    planner.atualizar_item_lista(achar(l, "arroz")[0]["id"], {"comprado": True})
    planner.salvar_plano(None, [{"receita_id": r["id"]}])
    arroz = achar(planner.gerar_lista(p["id"]), "arroz")
    assert sorted((i["comprado"], i["quantidade"]) for i in arroz) == [(False, 200), (True, 200)]


def test_custo_so_com_preco_cadastrado(planner):
    planner.salvar_preferencias({"orcamento_centavos": 1000, "essenciais": []})
    r, p = plano(planner)
    assert r["custo"]["centavos"] is None
    planner.salvar_preco("Peito de frango", 2000, 1, "kg")
    c = planner.receita(r["id"])["custo"]
    assert (c["centavos"], c["com_preco"], c["itens"], c["completo"]) == (600, 1, 2, False)
    planner.salvar_preco("arroz", 500, 1, "kg")
    l = planner.gerar_lista(p["id"])
    assert l["custo"]["centavos"] == 700 and l["orcamento"] == "dentro"
    planner.salvar_preferencias({"orcamento_centavos": 600})
    assert planner.lista(l["id"])["orcamento"] == "acima"


def test_lote(planner):
    a, b = planner.criar_receita(receita("A")), planner.criar_receita(receita("B"))
    p = planner.salvar_plano(None, [{"receita_id": a["id"]}, {"receita_id": b["id"]}])
    assert {x["nome"]: x["quantidade"] for x in p["lote"]} == {"peito de frango": "600 g", "arroz": "400 g"}


# --- persistência e backups
def test_persiste_e_restaura(planner, tmp_path):
    planner.adicionar_despensa([item("Arroz", 1, "kg")])
    copia = planner.db.fazer_backup("manual").name
    planner.adicionar_despensa([item("Feijão", 1, "kg")])
    outro = type(planner)(Banco(tmp_path / "dados"), planner.hoje)
    assert len(outro.despensa()) == 2
    seguranca = outro.db.restaurar(copia).name
    assert len(planner.despensa()) == 1
    planner.db.restaurar(seguranca)
    assert len(planner.despensa()) == 2


def test_backup_corrompido_nao_entra(planner):
    planner.adicionar_despensa([item("Arroz", 1, "kg")])
    (planner.db.backups / "ruim.sqlite").write_bytes(b"lixo" * 500)
    for nome in ("ruim.sqlite", "../meal-planner.sqlite", "nada.sqlite"):
        with pytest.raises(ErroRegra):
            planner.db.restaurar(nome)
    assert len(planner.despensa()) == 1
    assert planner.db.backup_diario() and planner.db.backup_diario() is None


def test_agua_nao_vai_para_a_lista_e_unidade_inteira(planner):
    r = planner.criar_receita(receita("Sopa", ingredientes=[("água", 1, "l"), ("cebola", 1, "un")]))
    p = planner.salvar_plano(None, [{"receita_id": r["id"], "porcoes": 3}])
    l = planner.gerar_lista(p["id"])
    assert not achar(l, "água") and achar(l, "cebola")[0]["quantidade"] == 2  # 1,5 vira 2
