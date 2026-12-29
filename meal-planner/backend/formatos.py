"""Importa e exporta os formatos do projeto original: JSON, CSV e um texto por semana."""
import csv
import io
import json
import re
import zipfile
from datetime import date, datetime

from . import unidades
from .banco import ErroRegra
from .alimentos import NUTRIENTES
from .nutricao import Nutricao
from .servico import DIAS, TIPOS, Planner, chave, limpar

_SEMANA_EN = dict(zip(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"], DIAS))
_TIPO_EN = {"breakfast": "café da manhã", "morning snack": "colação", "lunch": "almoço", "snack": "lanche", "dinner": "jantar", "supper": "ceia"}


def _data(texto: str) -> str | None:
    """MM-DD-AAAA (original) ou AAAA-MM-DD."""
    texto = (texto or "").strip()
    if not texto:
        return None
    for formato in ("%m-%d-%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(texto, formato).date().isoformat()
        except ValueError:
            pass
    raise ErroRegra(f'Data "{limpar(texto)[:20]}" inválida. Use MM-DD-AAAA ou AAAA-MM-DD.')


def _usa(iso: str | None) -> str:
    return f"{date.fromisoformat(iso):%m-%d-%Y}" if iso else ""


def _celula(texto: str) -> str:
    """Evita que uma planilha execute o texto como fórmula."""
    return "'" + texto if texto[:1] in "=+-@" else texto


# --- exportar ------------------------------------------------------------
def config_json(p: Planner) -> str:
    x = p.preferencias()
    orc = x["orcamento_centavos"]
    return json.dumps({
        "dietary_preferences": x["preferencias"], "dietary_restrictions": x["restricoes"],
        "weekly_budget": f"{orc / 100:.2f} BRL" if orc is not None else "", "meal_type_preference": ", ".join(x["tipos"]),
        "week_start_day": x["inicio_semana"], "last_updated": x["atualizado_em"], "cuisine_preferences": x["culinaria"],
        "max_minutes": x["tempo_maximo_min"], "servings": x["porcoes"], "batch_prep": x["prepara_em_lote"], "staples": x["essenciais"],
    }, ensure_ascii=False, indent=2) + "\n"


def despensa_csv(p: Planner) -> str:
    s = io.StringIO()
    w = csv.writer(s, lineterminator="\n")
    w.writerow(["item", "quantity", "expiry_date", "added_date", "category", "notes"])
    for i in p.despensa():
        w.writerow([_celula(i["nome"]), f'{i["quantidade"]:g} {i["unidade"]}', _usa(i["validade"]), _usa(i["incluido_em"]), i["categoria"], _celula(i["obs"])])
    return s.getvalue()


def historico_txt(p: Planner) -> dict[str, str]:
    arquivos = {}
    for plano in p.planos():
        linhas = [f"[{_usa(plano['semana_inicio'])}]"]
        linhas += [f' - {m["tipo"]}: {m["nome"]} ({m["porcoes"]:g})' for m in p.plano(plano["id"])["refeicoes"]]
        arquivos[f"{_usa(plano['semana_inicio'])}.txt"] = "\n".join(linhas) + "\n"
    return arquivos


def registro_csv(n: Nutricao) -> str:
    """Um item por linha. Valor que falta fica vazio; "minimo" lista os que são só uma parte."""
    s = io.StringIO()
    w = csv.writer(s, lineterminator="\n")
    w.writerow(["data", "refeicao", "alimento", "quantidade", "medida", "peso", "unidade", *NUTRIENTES, "minimo", "codigo"])
    for i in n.tudo():
        w.writerow([i["data"], i["refeicao"], _celula(i["nome"]), f'{i["quantidade"]:g}', _celula(i["medida"]), f'{i["base"]:g}', i["unidade"],
                    *("" if i[k] is None else f"{i[k]:.1f}" for k in NUTRIENTES), " ".join(i["minimos"]), i["codigo"]])
    return s.getvalue()


def exportar_zip(p: Planner, n: Nutricao, agente: str = "") -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("meal-planner-config.json", config_json(p))
        z.writestr("pantry-fridge.csv", despensa_csv(p))
        z.writestr("registro.csv", registro_csv(n))
        z.writestr("alimentos.json", json.dumps(n.alimentos(), ensure_ascii=False, indent=2))
        if n.estoque:
            z.writestr("comidas.json", json.dumps(n.estoque.alimentos(), ensure_ascii=False, indent=2))
            z.writestr("compras.json", json.dumps(n.estoque.compras(), ensure_ascii=False, indent=2))
        z.writestr("metas.json", json.dumps(n.planos_alimentares(), ensure_ascii=False, indent=2))
        z.writestr("agente.jsonl", agente)  # pedidos, respostas e correções do agente de Nutrição
        for f in n.fotos():
            z.writestr(f'fotos/{f["codigo"].replace(":", "-")}.{f["tipo"][6:].replace("jpeg", "jpg")}', f["imagem"])
        for nome, texto in historico_txt(p).items():
            z.writestr(f"meal-history/{nome}", texto)
        for r in p.receitas() + p.receitas(arquivadas=True):
            z.writestr(f'recipes/{r["id"]}-{chave(r["nome"]).replace(" ", "-")[:50]}.json', json.dumps(
                {k: v for k, v in p.receita(r["id"]).items() if k not in ("custo", "avisos")}, ensure_ascii=False, indent=2))
        for plano in p.planos():
            x = p.plano(plano["id"])
            z.writestr(f'meal-plans/{x["semana_inicio"]}.json', json.dumps(x, ensure_ascii=False, indent=2))
            if x["lista_id"]:
                z.writestr(f'shopping-lists/{x["semana_inicio"]}.json', json.dumps(p.lista(x["lista_id"]), ensure_ascii=False, indent=2))
    return b.getvalue()


# --- importar ------------------------------------------------------------
def _quantidade(texto: str) -> tuple[float, str]:
    i = unidades.ler_ingrediente(f"{texto or '1'} x")
    return i["quantidade"], i["unidade"]


def importar(p: Planner, nome: str, texto: str) -> dict:
    """Lê um arquivo do projeto original. Faz backup antes; se algo não servir, nada é gravado."""
    nome = nome.rsplit("/", 1)[-1]
    if nome.endswith(".json"):
        acao, feito = lambda: _config(p, texto), "preferências"
    elif nome.endswith(".csv"):
        acao, feito = lambda: _despensa(p, texto), "despensa"
    elif nome.endswith(".txt"):
        acao, feito = lambda: _historico(p, nome, texto), "histórico"
    else:
        raise ErroRegra("Envie meal-planner-config.json, pantry-fridge.csv ou um arquivo de meal-history (.txt).")
    p.db.fazer_backup("antes-de-importar")
    with p.db.escrita():
        avisos = acao()
    return {"importado": feito, "avisos": avisos}


def _config(p: Planner, texto: str) -> list[str]:
    try:
        d = json.loads(texto)
        assert isinstance(d, dict)
    except (ValueError, AssertionError):
        raise ErroRegra("O arquivo de configuração não é um JSON válido.") from None
    avisos, m = [], {}
    if isinstance(d.get("dietary_restrictions"), list):
        m["restricoes"] = [str(x) for x in d["dietary_restrictions"]]
        m["restricoes_confirmadas"] = False
        avisos.append("Confira e confirme as restrições alimentares importadas.")
    for de, para in (("dietary_preferences", "preferencias"), ("cuisine_preferences", "culinaria")):
        if d.get(de):
            m[para] = limpar(d[de])[:300]
    orc = str(d.get("weekly_budget") or "")
    if orc:
        achado = re.fullmatch(r"\s*(?:R\$\s*)?([\d.,]+)\s*(BRL)?\s*", orc)
        if achado and ("BRL" in orc or "R$" in orc):
            m["orcamento_centavos"] = round((float(achado[1]) if re.fullmatch(r"\d+\.\d{2}", achado[1]) else unidades.numero(achado[1])) * 100)
        else:
            avisos.append(f'O orçamento "{limpar(orc)[:30]}" não está em reais e não foi convertido. Informe o valor em Preferências.')
    tipos = [_TIPO_EN.get(t, t) for t in re.findall("|".join([*_TIPO_EN, *TIPOS]), str(d.get("meal_type_preference") or "").lower())]
    if tipos:
        m["tipos"] = tipos
    elif d.get("meal_type_preference"):
        m["preferencias"] = "; ".join(filter(None, [m.get("preferencias"), limpar(d["meal_type_preference"])]))[:300]
    dia = str(d.get("week_start_day") or "").lower()
    if _SEMANA_EN.get(dia, dia) in DIAS:
        m["inicio_semana"] = _SEMANA_EN.get(dia, dia)
    if isinstance(d.get("max_minutes"), int) and 5 <= d["max_minutes"] <= 480:
        m["tempo_maximo_min"] = d["max_minutes"]
    if isinstance(d.get("servings"), (int, float)) and 0 < d["servings"] <= 30:
        m["porcoes"] = d["servings"]
    if isinstance(d.get("batch_prep"), bool):
        m["prepara_em_lote"] = d["batch_prep"]
    if isinstance(d.get("staples"), list):
        m["essenciais"] = [str(x) for x in d["staples"]]
    p.salvar_preferencias(m, "importação")
    return avisos


def _despensa(p: Planner, texto: str) -> list[str]:
    linhas = list(csv.DictReader(io.StringIO(texto.lstrip("\ufeff"))))
    if not linhas:
        return ["O arquivo não tinha itens."]
    if "item" not in linhas[0] or "quantity" not in linhas[0]:
        raise ErroRegra("O CSV precisa das colunas item e quantity.")
    with p.db.escrita() as c:
        for n, l in enumerate(linhas, 2):
            try:
                q, un = _quantidade(l["quantity"])
                p._somar_despensa(c, {"nome": (l["item"] or "").lstrip("'"), "quantidade": q, "unidade": un, "validade": _data(l.get("expiry_date")),
                                      "categoria": l.get("category") if l.get("category") in unidades.CATEGORIAS else None,
                                      "obs": (l.get("notes") or "").lstrip("'")}, _data(l.get("added_date")))
            except (ValueError, ErroRegra) as e:
                raise ErroRegra(f"Linha {n} do CSV: {e} Nada foi importado.") from None
        p._registrar(c, "importação", "despensa", f"Importou {len(linhas)} itens")
    return []


def _historico(p: Planner, nome: str, texto: str) -> list[str]:
    dia = _data(nome[:-4])
    linhas = re.findall(r"^\s*-\s*([^:]+):\s*(.+?)\s*\(([\d.,]+)[^)]*\)\s*$", texto, re.M)
    if not linhas:
        raise ErroRegra("Não encontrei refeições no formato ' - Tipo: Nome (porções)'.")
    inicio = p.inicio_da_semana(date.fromisoformat(dia)).isoformat()
    with p.db.escrita() as c:
        r = c.execute("SELECT id FROM planos WHERE semana_inicio = ?", (inicio,)).fetchone()
        pid = r[0] if r else c.execute("INSERT INTO planos (semana_inicio, criado_em) VALUES (?, datetime('now', 'localtime'))", (inicio,)).lastrowid
        novas = 0
        for tipo, prato, porcoes in linhas:
            tipo = _TIPO_EN.get(tipo.strip().lower(), tipo.strip().lower())
            tipo = tipo if tipo in TIPOS else "jantar"
            if c.execute("SELECT 1 FROM refeicoes WHERE plano_id = ? AND chave = ? AND tipo = ?", (pid, chave(prato), tipo)).fetchone():
                continue
            c.execute("INSERT INTO refeicoes (plano_id, nome, chave, tipo, porcoes, data, cozida_em) VALUES (?,?,?,?,?,?,?)",
                      (pid, limpar(prato), chave(prato), tipo, unidades.numero(porcoes), dia, dia))
            novas += 1
        p._registrar(c, "importação", "histórico", f"Importou {novas} refeições de {dia}")
    return []
