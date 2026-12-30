"""Despensa, reservas e compras, a partir das fichas do calendário.

A reserva não é gravada: é calculada das fichas que esperam (de hoje em diante) e do que há em casa. Por isso mudar ou excluir
uma ficha solta a reserva na hora. Confirmar a ficha tira da despensa e guarda o que saiu, para reabrir devolver."""
import json
import math
import re
from datetime import date

from . import unidades
from .banco import ErroRegra, agora
from .nutricao import TIPOS, Cadastro, Nutricao, medir
from .servico import qtd_texto
from .unidades import AGUA, UNIDADES, categoria, chave, de_base, limpar, normalizar, para_base

# Medidas pequenas, que não são o jeito de comprar. Se não dá para comparar com o que há em casa, ter o alimento basta.
PEQUENAS = {"colher de chá", "colher de sopa", "pitada", "dente", "folha"}
POUCO = 1e-6
_PREPARO = re.compile(r"\s*\((?:cru|crua)\)|,?\s+(?:cru|crua|cozid[oa]s?|grelhad[oa]s?|assad[oa]s?|frit[oa]s?)\b", re.I)


class Estoque:
    def __init__(self, n: Nutricao):
        self.n, self.p, self.db = n, n.p, n.db
        n.estoque = self

    # --- que alimento é este ----------------------------------------------------
    @staticmethod
    def _codigos(cad: Cadastro, nome: str) -> list[str]:
        """Os alimentos da lista antiga com este nome. "Ovo" é o cru e o cozido."""
        return [a["codigo"] for a in cad.busca(True).buscar(nome, 8, receita=True) if a["certeza"] == "certa"]

    def _ref(self, cad: Cadastro, nome: str, codigo: str | None = None) -> dict:
        return {"nome": nome, "chave": chave(nome), "codigos": list(dict.fromkeys([*([codigo] if codigo else []), *self._codigos(cad, nome)]))}

    @staticmethod
    def _mesmo(a: dict, b: dict) -> bool:
        return a["chave"] == b["chave"] or bool(set(a["codigos"]) & set(b["codigos"]))

    @staticmethod
    def _peso(cad: Cadastro, codigo: str, nome: str, un: str) -> float | None:
        """Quanto vale 1 da unidade, na unidade do alimento. A embalagem de um pronto é a receita inteira."""
        if r := cad.receitas.get(codigo):
            return r["porcoes"] if un == "un" else para_base(1, un)[0] * r["porcoes"] / r["rende_g"] if r["rende_g"] and para_base(1, un)[1] == "massa" else None
        return cad._fator(codigo, nome, un)[0] if cad.tem(codigo) else None

    def _troca(self, cad: Cadastro, a: dict, un_a: str, b: dict, un_b: str) -> float | None:
        """Quantas unidades b valem 1 unidade a. None: não dá para saber."""
        (va, da), (vb, db) = para_base(1, un_a), para_base(1, un_b)
        if da == db:
            return va / vb
        comuns = [c for c in a["codigos"] if c in b["codigos"]]
        for c in dict.fromkeys([*comuns, *a["codigos"], *b["codigos"]]):
            pa, pb = self._peso(cad, c, a["nome"], un_a), self._peso(cad, c, b["nome"], un_b)
            if pa and pb:
                return pa / pb
        return None

    # --- o que uma ficha usa ------------------------------------------------------
    def precisa(self, cad: Cadastro, codigo: str | None, quantidade: float | None, medida: str | None, termo: str = "") -> list[dict]:
        """Os alimentos de um item da ficha. Receita vira os ingredientes; sem ingredientes, ela mesma é o alimento."""
        novo = lambda nome, q, un, cod=None, **k: {**self._ref(cad, nome, cod), "quantidade": q, "unidade": un if q is not None else None, **k}
        if not codigo or not cad.tem(codigo):
            un = medida if medida in UNIDADES else "un" if medida in (None, "unidade") else None
            return [novo(termo, quantidade if un else None, un)] if chave(termo) and chave(termo) not in AGUA else []
        a = cad.item(codigo)
        try:
            base = medir(a, quantidade, medida)["base"] if quantidade is not None and medida else None
        except ErroRegra:
            base = None
        if a["tipo"] != "receita":
            nome = limpar(_PREPARO.sub("", a["nome"])) or a["nome"]
            un = "un" if medida == "unidade" else medida
            q, un = (None, None) if base is None else (quantidade, un) if un in UNIDADES else (base, a["unidade"])
            return [] if codigo == "agua" else [novo(nome, q, un, codigo)]
        r = cad.receitas[codigo]
        vezes = (1 if base is None else base) / r["porcoes"]
        ingredientes = []
        for i in json.loads(r["ingredientes"]):
            if chave(i["nome"]) in AGUA:
                continue
            q = i["quantidade"]
            if q is not None and i.get("ate"):  # de uma faixa, vale o maior
                q *= i["ate"] / i.get("vezes", q)
            ingredientes.append(novo(i["nome"], None if q is None else q * vezes, i["unidade"], i.get("codigo"), opcional="opcional" in (i.get("obs") or "").lower()))
        inteira = {**novo(r["nome"], vezes, "un"), "codigos": [codigo]}
        if not ingredientes:
            return [inteira]
        # Um pronto que também tem ingredientes: se ele já está feito em casa, usa ele.
        return [{**inteira, "senao": ingredientes}] if r["categoria"] == "Prontos" else ingredientes

    def _da_ficha(self, cad: Cadastro, itens: list[dict]) -> list[dict]:
        return [x for i in itens for x in self.precisa(cad, i["codigo"], i["quantidade"], i["medida"] or i["pediu"], i["termo"])]

    # --- tirar do que há em casa ----------------------------------------------------
    def _linhas(self, cad: Cadastro) -> list[dict]:
        return [{**self._ref(cad, d["nome"]), "item": d, "resta": d["quantidade"], "usos": []} for d in self.p.despensa()]

    def _usar(self, cad: Cadastro, linhas: list[dict], x: dict, dia: str, uso: dict, vencido: bool = False) -> list[dict]:
        """Separa das linhas o que x precisa e devolve o que faltou; o opcional nunca falta. O que vence antes sai primeiro; vencido só se já foi comido."""
        minhas = sorted((l for l in linhas if self._mesmo(l, x)), key=lambda l: (bool(l["item"]["validade"]) and l["item"]["validade"] < dia, l["chave"] != x["chave"]))
        boas = [l for l in minhas if vencido or not l["item"]["validade"] or l["item"]["validade"] >= dia]
        notas = [f'{qtd_texto(l["item"]["quantidade"], l["item"]["unidade"])} em casa, vencido' for l in minhas if l not in boas]
        if x["quantidade"] is None:
            return [] if boas or x.get("opcional") else [{**x, "notas": notas}]
        falta, separado, sem_troca = x["quantidade"], [], []
        for l in boas:
            troca = self._troca(cad, x, x["unidade"], l, l["item"]["unidade"])
            if troca is None:
                sem_troca.append(l)
            elif l["resta"] > POUCO and falta > POUCO:
                q = min(l["resta"], falta * troca)
                falta -= q / troca
                separado.append((l, q))
        if x.get("senao") and falta > POUCO:  # não há o pronto inteiro: vão os ingredientes
            return [f for i in x["senao"] for f in self._usar(cad, linhas, i, dia, uso, vencido)]
        for l, q in separado:
            l["resta"] -= q
            l["usos"].append({**uso, "quantidade": q})
        if falta <= POUCO or x.get("opcional") or sem_troca and x["unidade"] in PEQUENAS:
            return []
        notas += [f'{qtd_texto(l["item"]["quantidade"], l["item"]["unidade"])} em casa, mas não sei comparar com {x["unidade"]}; confira' for l in sem_troca]
        return [{**x, "quantidade": falta, "notas": notas}]

    def _repartir(self) -> tuple[Cadastro, list[dict], list[dict]]:
        """Reparte a despensa entre as fichas que esperam, da mais próxima para a mais distante."""
        cad = self.n._cadastro()
        with self.db.leitura() as c:
            fichas = [dict(r) for r in c.execute("SELECT id, nome, data, refeicao, itens FROM fichas WHERE estado = 'aguardando' AND data >= ?", (self.n.hoje().isoformat(),))]
            linhas = self._linhas(cad)
        faltas = []
        for f in sorted(fichas, key=lambda f: (f["data"], TIPOS.index(f["refeicao"]), f["id"])):
            uso = {k: f[k] for k in ("id", "nome", "data", "refeicao")}
            for x in self._da_ficha(cad, json.loads(f["itens"])):
                faltas += [{**y, "uso": uso} for y in self._usar(cad, linhas, x, f["data"], uso)]
        return cad, linhas, faltas

    def baixar(self, c, cad: Cadastro, dia: str, a: dict, quantidade: float, medida: str) -> str:
        """Foi comido: sai da despensa. Devolve, em JSON, o que saiu de cada linha."""
        linhas, saiu = self._linhas(cad), []
        for x in self.precisa(cad, a["codigo"], quantidade, medida):
            self._usar(cad, linhas, x, dia, {}, vencido=True)
        for l in linhas:
            if not l["usos"]:
                continue
            d = l["item"]
            resta, saiu_q = round(l["resta"], 3), round(d["quantidade"] - l["resta"], 6)
            if resta <= 0:
                c.execute("DELETE FROM despensa WHERE id = ?", (d["id"],))
            else:
                c.execute("UPDATE despensa SET quantidade = ? WHERE id = ?", (resta, d["id"]))
            saiu.append({**{k: d[k] for k in ("nome", "categoria", "unidade", "validade", "obs", "incluido_em")}, "quantidade": saiu_q})
        return json.dumps(saiu, ensure_ascii=False)

    def devolver(self, c, baixa: str | None) -> None:
        for i in json.loads(baixa or "[]"):
            self.p._somar_despensa(c, i, i["incluido_em"])

    # --- os alimentos: nome, imagem e, na setinha, a lista antiga --------------------
    def _elementos(self, cad: Cadastro) -> dict[str, dict]:
        """Por chave. Uma receita sem ingredientes ou da categoria Prontos também é um alimento, com a foto dela."""
        with self.db.leitura() as c:
            todos = {r["chave"]: {"codigo": f'comida:{r["id"]}', "nome": r["nome"]} for r in c.execute("SELECT id, nome, chave FROM comidas")}
        for codigo, r in cad.receitas.items():
            if not r["arquivada"] and (r["categoria"] == "Prontos" or r["ingredientes"] == "[]"):
                todos[chave(r["nome"])] = {"codigo": codigo, "nome": r["nome"]}
        for k, e in todos.items():
            detalhe = next(iter(self._codigos(cad, e["nome"])), None) if e["codigo"].startswith("comida:") else None
            e.update(foto=cad.fotos.get(e["codigo"]), detalhe=detalhe)
        return todos

    @staticmethod
    def _elemento(todos: dict, nome: str) -> dict:
        return todos.get(chave(nome)) or {"codigo": None, "nome": nome, "foto": None, "detalhe": None}

    def ligar(self, receita: dict) -> dict:
        """Cada ingrediente da receita com o alimento dele, para a tela."""
        todos = self._elementos(self.n._cadastro())
        return {**receita, "ingredientes": [{**i, "alimento": self._elemento(todos, i["nome"])} for i in receita["ingredientes"]]}

    def alimentos(self) -> list[dict]:
        return sorted(self._elementos(self.n._cadastro()).values(), key=lambda e: unidades.sem_acento(e["nome"]).lower())

    def foto_de_comida(self, codigo: str) -> str:
        with self.db.leitura() as c:
            r = c.execute("SELECT nome FROM comidas WHERE id = ?", (int(codigo.split(":")[1]),)).fetchone()
        if not r:
            raise ErroRegra("Alimento não encontrado.", 404)
        return r["nome"]

    # --- a tela Despensa ---------------------------------------------------------------
    def despensa(self) -> dict:
        """Cada item com o que está livre e o que está reservado, e os alimentos que ele usa e não tem em casa."""
        cad, linhas, _ = self._repartir()
        todos, itens = self._elementos(cad), []
        for l in linhas:
            d, usos = l["item"], {}
            for u in l["usos"]:  # a mesma ficha pode usar o alimento duas vezes
                usos.setdefault(u["id"], {**u, "quantidade": 0})["quantidade"] += u["quantidade"]
            livre = max(0, round(l["resta"], 3))
            itens.append({**d, "alimento": self._elemento(todos, d["nome"]), "livre": livre, "reservado": round(d["quantidade"] - livre, 3),
                          "usos": [{**u, "quantidade": round(u["quantidade"], 3)} for u in usos.values()]})
        sem = [e for e in todos.values() if not any(self._mesmo(self._ref(cad, e["nome"]), l) for l in linhas)]
        return {"itens": itens, "sem": sorted(sem, key=lambda e: unidades.sem_acento(e["nome"]).lower())}

    # --- a tela Compras -----------------------------------------------------------------
    def compras(self) -> dict:
        """O que falta para as fichas, o que ele acrescentou à mão e o que comprou nos últimos dias."""
        cad, _, faltas = self._repartir()
        todos, grupos = self._elementos(cad), []
        for x in faltas:
            g = next((g for g in grupos if self._mesmo(g[0], x)), None)
            grupos.append([x]) if g is None else g.append(x)
        itens = [self._linha_de_compra(cad, todos, g) for g in grupos]
        with self.db.leitura() as c:
            for r in c.execute("SELECT * FROM compras WHERE comprado_em IS NULL ORDER BY id"):
                itens.append({"id": f'mao:{r["id"]}', "nome": r["nome"], "quantidade": r["quantidade"], "unidade": r["unidade"], "categoria": categoria(r["nome"]), "manual": True, "notas": [], "usos": [],
                              "alimento": self._elemento(todos, r["nome"])})
            comprados = [{"id": r["id"], "nome": r["nome"], "quantidade": r["quantidade"], "unidade": r["unidade"], "despensa_id": r["despensa_id"], "alimento": self._elemento(todos, r["nome"])}
                         for r in c.execute("SELECT * FROM compras WHERE comprado_em >= ? ORDER BY comprado_em DESC, id DESC", (self.p.hoje().isoformat(),))]
        itens.sort(key=lambda i: (unidades.CATEGORIAS.index(i["categoria"]), unidades.sem_acento(i["nome"]).lower()))
        return {"itens": itens, "comprados": comprados, "custo": self.p.custo(itens)}

    def _linha_de_compra(self, cad: Cadastro, todos: dict, g: list[dict]) -> dict:
        """Soma as faltas do mesmo alimento na unidade da primeira. O que não dá para somar vira nota."""
        contados = [x for x in g if x["quantidade"] is not None]
        primeiro, notas = (contados or g)[0], [n for x in g for n in x["notas"]]
        q, un = None, None
        if contados:
            total, un = 0.0, primeiro["unidade"]
            for x in contados:
                troca = self._troca(cad, x, x["unidade"], primeiro, un)
                if troca is None:
                    notas.append(f'mais {qtd_texto(round(x["quantidade"], 3), x["unidade"])}')
                else:
                    total += x["quantidade"] * troca
            base, dim = para_base(total, un)
            # Não se compra meia cebola: o que é contado sobe para o inteiro.
            q, un = (math.ceil(total - POUCO), un) if dim not in unidades.BASE and dim != "pitada" else de_base(base, dim, un if un in PEQUENAS or un == "xícara" else None)
        usos = {x["uso"]["id"]: x["uso"] for x in g}
        return {"id": f'falta:{primeiro["chave"]}', "nome": primeiro["nome"], "quantidade": q, "unidade": un, "categoria": categoria(primeiro["nome"]), "manual": False, "notas": list(dict.fromkeys(notas)),
                "usos": list(usos.values()), "alimento": self._elemento(todos, primeiro["nome"])}

    def faltam(self) -> dict[int, list[str]]:
        """O que falta comprar para cada ficha."""
        saida: dict[int, list[str]] = {}
        for x in self._repartir()[2]:
            nomes = saida.setdefault(x["uso"]["id"], [])
            nomes += [x["nome"]] if x["nome"] not in nomes else []
        return saida

    def acrescentar(self, nome: str, quantidade: float | None, un: str | None, origem: str = "navegador") -> dict:
        nome = limpar(nome)
        if not chave(nome):
            raise ErroRegra("Informe o nome do alimento.")
        with self.db.escrita() as c:
            c.execute("INSERT INTO compras (nome, quantidade, unidade, criado_em) VALUES (?,?,?,?)", (nome, quantidade, unidades.unidade(un or "un") if quantidade else None, agora()))
            self.p._garantir_comidas(c, [nome])
            self.p._registrar(c, origem, "compras", f"Acrescentou {nome} à lista")
        return self.compras()

    def _manual(self, c, iid: str):
        r = c.execute("SELECT * FROM compras WHERE id = ? AND comprado_em IS NULL", (int(iid[4:]),)).fetchone() if re.fullmatch(r"mao:\d{1,9}", iid) else None
        if not r:
            raise ErroRegra("Esse item não está mais na lista.", 404)
        return r

    def tirar(self, iid: str, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            r = self._manual(c, iid)
            c.execute("DELETE FROM compras WHERE id = ?", (r["id"],))
            self.p._registrar(c, origem, "compras", f'Tirou {r["nome"]} da lista')
        return self.compras()

    def comprar(self, iid: str, quantidade: float | None = None, un: str | None = None, validade: str | None = None, origem: str = "navegador") -> dict:
        """Comprado vai direto para a despensa, e a reserva se refaz sozinha. Sem quantidade certa, entra 1 unidade."""
        with self.db.escrita() as c:
            x = next((i for i in self.compras()["itens"] if i["id"] == iid), None)
            if not x:
                raise ErroRegra("Esse item não está mais na lista.", 404)
            if quantidade:
                q, un = quantidade, unidades.unidade(un or x["unidade"] or "un")
            else:
                q, un = (x["quantidade"], x["unidade"]) if x["quantidade"] and x["unidade"] not in PEQUENAS else (1, "un")
            did = self.p._somar_despensa(c, {"nome": x["nome"], "quantidade": q, "unidade": un, "validade": validade, "categoria": x["categoria"]})
            valores = (q, un, agora(), did)
            if x["manual"]:
                c.execute("UPDATE compras SET quantidade = ?, unidade = ?, comprado_em = ?, despensa_id = ? WHERE id = ?", (*valores, self._manual(c, iid)["id"]))
                cid = int(iid[4:])
            else:
                cid = c.execute("INSERT INTO compras (nome, quantidade, unidade, comprado_em, despensa_id, criado_em, da_ficha) VALUES (?,?,?,?,?,?,1)", (x["nome"], *valores, agora())).lastrowid
            self.p._registrar(c, origem, "compras", f'Comprou {x["nome"]} ({qtd_texto(q, un)})')
            return {"comprado": {"id": cid, "nome": x["nome"], "quantidade": q, "unidade": un}, **self.compras()}

    def descomprar(self, cid: int, origem: str = "navegador") -> dict:
        """Marcado por engano: sai da despensa e volta para a lista."""
        with self.db.escrita() as c:
            r = c.execute("SELECT * FROM compras WHERE id = ? AND comprado_em IS NOT NULL", (cid,)).fetchone()
            if not r:
                raise ErroRegra("Essa compra não existe mais.", 404)
            d = c.execute("SELECT * FROM despensa WHERE id = ?", (r["despensa_id"],)).fetchone()
            if d and para_base(1, d["unidade"])[1] == para_base(1, r["unidade"])[1]:
                resta = round(d["quantidade"] - r["quantidade"] * para_base(1, r["unidade"])[0] / para_base(1, d["unidade"])[0], 3)
                if resta > 0:
                    c.execute("UPDATE despensa SET quantidade = ? WHERE id = ?", (resta, d["id"]))
                else:
                    c.execute("DELETE FROM despensa WHERE id = ?", (d["id"],))
            if r["da_ficha"]:
                c.execute("DELETE FROM compras WHERE id = ?", (cid,))
            else:
                c.execute("UPDATE compras SET comprado_em = NULL, despensa_id = NULL WHERE id = ?", (cid,))
            self.p._registrar(c, origem, "compras", f'Desmarcou {r["nome"]}')
        return self.compras()

    # --- para a Cortana e o painel Tarefas ---------------------------------------------------
    def programadas(self, de: str, ate: str) -> dict:
        """As fichas que esperam, de hoje em diante, entre dois dias."""
        with self.db.leitura() as c:
            fs = [dict(r) for r in c.execute("SELECT id, data, refeicao AS tipo, nome FROM fichas WHERE estado = 'aguardando' AND data BETWEEN ? AND ? AND data >= ?", (de, ate, self.n.hoje().isoformat()))]
        faltam = self.faltam()
        return {"refeicoes": [{**f, "falta_comprar": faltam.get(f["id"], [])} for f in sorted(fs, key=lambda f: (f["data"], TIPOS.index(f["tipo"]), f["id"]))]}

    def programar(self, receitas: list[dict], origem: str) -> dict:
        """Receitas em dias que ainda vêm: cada uma vira uma ficha à espera."""
        ids = []
        with self.db.escrita():
            for r in receitas:
                rec, dia = self.p.receita(r["receita_id"]), self.n._dia(r.get("data"), futuro=True)
                if dia < self.n.hoje():
                    raise ErroRegra("Esse dia já passou. Escolha de hoje em diante.")
                if rec["arquivada"]:
                    raise ErroRegra(f'"{rec["nome"]}" foi excluída. Recupere a receita antes.', 409)
                if rec["avisos"]:
                    raise ErroRegra(f'"{rec["nome"]}" conflita com suas restrições: {"; ".join(rec["avisos"])}.', 409)
                ids.append(self.n.fichas.adicionar(f'receita:{rec["id"]}', r.get("porcoes") or 1, "porção", r.get("refeicao") or rec["tipo"], dia.isoformat(), origem)["id"])
            todas = self.programadas("0000", "9999")["refeicoes"]
        return {"refeicoes": [f for f in todas if f["id"] in ids]}
