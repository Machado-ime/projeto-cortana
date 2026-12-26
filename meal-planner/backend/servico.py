"""As regras do Meal Planner. Contas, datas, repetição, compras e gravação: tudo por código, sem IA."""
import json
import math
import secrets
from datetime import date, datetime, timedelta

from . import restricoes, unidades
from .banco import Banco, ErroRegra, agora
from .unidades import categoria, chave, de_base, limpar, para_base

TIPOS = ["café da manhã", "colação", "almoço", "lanche", "jantar", "ceia"]
DIAS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]
ESSENCIAIS = ["ovos", "pão", "leite", "manteiga", "sal", "pimenta-do-reino", "óleo"]
DIAS_SEM_REPETIR = 14
DIAS_VENCENDO = 5
PREFERENCIAS = {
    "restricoes": [], "restricoes_confirmadas": False, "preferencias": "", "culinaria": "", "orcamento_centavos": None,
    "tipos": [], "tempo_maximo_min": None, "inicio_semana": "domingo", "porcoes": None, "prepara_em_lote": False,
    "essenciais": ESSENCIAIS, "modelo": "", "atualizado_em": None,
}


def reais(centavos: int) -> str:
    return "R$ " + f"{centavos / 100:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")


def qtd_texto(quantidade: float | None, un: str | None) -> str:
    if quantidade is None:
        return "a definir"
    return f"{quantidade:g} {un}".replace(".", ",")


class Planner:
    def __init__(self, banco: Banco, hoje=date.today):
        self.db = banco
        self.hoje = hoje

    def _registrar(self, c, origem: str, acao: str, detalhe: str) -> None:
        c.execute("INSERT INTO atividade (quando, origem, acao, detalhe) VALUES (?,?,?,?)", (agora(), origem, acao, detalhe[:500]))

    def atividade(self, limite: int = 50) -> list[dict]:
        with self.db.leitura() as c:
            return [dict(r) for r in c.execute("SELECT quando, origem, acao, detalhe FROM atividade ORDER BY id DESC LIMIT ?", (limite,))]

    # --- preferências ------------------------------------------------------
    def preferencias(self) -> dict:
        with self.db.leitura() as c:
            r = c.execute("SELECT valor FROM preferencias").fetchone()
        p = {**PREFERENCIAS, **(json.loads(r[0]) if r else {})}
        p["restricoes_nao_verificaveis"] = restricoes.nao_verificaveis(p["restricoes"])
        return p

    def salvar_preferencias(self, mudancas: dict, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            p = {k: v for k, v in self.preferencias().items() if k in PREFERENCIAS}
            p.update({k: v for k, v in mudancas.items() if k in PREFERENCIAS})
            for campo in ("restricoes", "essenciais"):
                vistos: dict[str, str] = {}
                for item in map(limpar, p[campo]):
                    if item:
                        vistos.setdefault(chave(item), item)
                p[campo] = list(vistos.values())
            p["tipos"] = [t for t in TIPOS if t in p["tipos"]]
            p["atualizado_em"] = self.hoje().isoformat()
            c.execute("INSERT INTO preferencias (id, valor) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET valor = excluded.valor",
                      (json.dumps(p, ensure_ascii=False),))
            self._registrar(c, origem, "preferências", "Preferências atualizadas")
        return self.preferencias()

    def inicio_da_semana(self, dia: date) -> date:
        inicio = DIAS.index(self.preferencias()["inicio_semana"])
        return dia - timedelta(days=(dia.weekday() - inicio) % 7)

    # --- despensa ----------------------------------------------------------
    def _item_despensa(self, r) -> dict:
        d = {k: r[k] for k in ("id", "nome", "categoria", "quantidade", "unidade", "validade", "incluido_em", "obs")}
        d["dias_para_vencer"] = (date.fromisoformat(r["validade"]) - self.hoje()).days if r["validade"] else None
        return d

    def despensa(self, busca: str = "") -> list[dict]:
        """O que vence antes vem primeiro; sem validade, o mais antigo."""
        with self.db.leitura() as c:
            linhas = c.execute("SELECT * FROM despensa ORDER BY validade IS NULL, validade, incluido_em, id").fetchall()
        alvo = unidades.normalizar(busca)
        return [self._item_despensa(r) for r in linhas if alvo in unidades.normalizar(r["nome"])]

    def vencendo(self, dias: int = DIAS_VENCENDO) -> list[dict]:
        return [i for i in self.despensa() if i["dias_para_vencer"] is not None and i["dias_para_vencer"] <= dias]

    def _validade(self, valor) -> str | None:
        if not valor:
            return None
        try:
            return date.fromisoformat(str(valor)).isoformat()
        except ValueError:
            raise ErroRegra("Validade inválida. Use o formato AAAA-MM-DD.") from None

    def _somar_despensa(self, c, item: dict, incluido: str | None = None) -> int:
        """Mesmo alimento, mesma validade e unidade compatível: soma em vez de criar outra linha."""
        nome = limpar(item["nome"])
        if not chave(nome):
            raise ErroRegra("Informe o nome do alimento.")
        un, validade = unidades.unidade(item["unidade"]), self._validade(item.get("validade"))
        base, dim = para_base(item["quantidade"], un)
        if base <= 0:
            raise ErroRegra("A quantidade precisa ser maior que zero.")
        for r in c.execute("SELECT * FROM despensa WHERE chave = ? AND validade IS ?", (chave(nome), validade)):
            tem, d = para_base(r["quantidade"], r["unidade"])
            if d == dim:
                total, _ = de_base(tem + base, dim, r["unidade"])
                c.execute("UPDATE despensa SET quantidade = ? WHERE id = ?", (total, r["id"]))
                return r["id"]
        return c.execute(
            "INSERT INTO despensa (nome, chave, categoria, quantidade, unidade, validade, incluido_em, obs) VALUES (?,?,?,?,?,?,?,?)",
            (nome, chave(nome), item.get("categoria") or categoria(nome), round(item["quantidade"], 3), un, validade,
             incluido or self.hoje().isoformat(), limpar(item.get("obs") or ""))).lastrowid

    def adicionar_despensa(self, itens: list[dict], origem: str = "navegador") -> list[dict]:
        with self.db.escrita() as c:
            ids = {self._somar_despensa(c, i) for i in itens}
            self._registrar(c, origem, "despensa", "Adicionou " + ", ".join(
                f'{limpar(i["nome"])} ({qtd_texto(i["quantidade"], i["unidade"])})' for i in itens))
            return [i for i in self.despensa() if i["id"] in ids]

    def atualizar_despensa(self, item_id: int, mudancas: dict, origem: str = "navegador") -> dict:
        """Quantidade zero remove o item."""
        with self.db.escrita() as c:
            r = c.execute("SELECT * FROM despensa WHERE id = ?", (item_id,)).fetchone()
            if not r:
                raise ErroRegra("Item não encontrado na despensa.", 404)
            novo = {**dict(r), **mudancas}
            nome = limpar(novo["nome"])
            if not chave(nome):
                raise ErroRegra("Informe o nome do alimento.")
            if novo["quantidade"] < 0:
                raise ErroRegra("A quantidade não pode ser negativa.")
            if novo["quantidade"] == 0:
                return self.remover_despensa(item_id, origem)
            c.execute("UPDATE despensa SET nome=?, chave=?, categoria=?, quantidade=?, unidade=?, validade=?, obs=? WHERE id=?",
                      (nome, chave(nome), mudancas.get("categoria") or (r["categoria"] if nome == r["nome"] else categoria(nome)),
                       round(novo["quantidade"], 3), unidades.unidade(novo["unidade"]), self._validade(novo["validade"]),
                       limpar(novo["obs"] or ""), item_id))
            self._registrar(c, origem, "despensa", f'{r["nome"]}: de {qtd_texto(r["quantidade"], r["unidade"])} para '
                                                   f'{qtd_texto(novo["quantidade"], novo["unidade"])}')
            return self._item_despensa(c.execute("SELECT * FROM despensa WHERE id = ?", (item_id,)).fetchone())

    def remover_despensa(self, item_id: int, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            r = c.execute("SELECT * FROM despensa WHERE id = ?", (item_id,)).fetchone()
            if not r:
                raise ErroRegra("Item não encontrado na despensa.", 404)
            c.execute("DELETE FROM despensa WHERE id = ?", (item_id,))
            self._registrar(c, origem, "despensa", f'Removeu {r["nome"]} ({qtd_texto(r["quantidade"], r["unidade"])})')
            return {**self._item_despensa(r), "quantidade": 0, "removido": True}

    def _consumir(self, c, ingredientes: list[dict]) -> dict:
        """Baixa do que vence antes. Nunca passa de zero e nunca mistura unidades sem conversão."""
        usados, faltou = [], []
        for ing in ingredientes:
            falta, dim = para_base(ing["quantidade"], ing["unidade"])
            pedido = falta
            linhas = c.execute("SELECT * FROM despensa WHERE chave = ? ORDER BY validade IS NULL, validade, incluido_em, id",
                               (chave(ing["nome"]),)).fetchall()
            for r in linhas:
                tem, d = para_base(r["quantidade"], r["unidade"])
                if d != dim or falta <= 1e-6:
                    continue
                usa = min(tem, falta)
                falta -= usa
                resta, _ = de_base(tem - usa, d, r["unidade"])
                if resta <= 0:
                    c.execute("DELETE FROM despensa WHERE id = ?", (r["id"],))
                else:
                    c.execute("UPDATE despensa SET quantidade = ? WHERE id = ?", (resta, r["id"]))
            if pedido - falta > 1e-6:
                usados.append({"nome": ing["nome"], "texto": qtd_texto(*de_base(pedido - falta, dim))})
            if falta > 1e-6:
                outra = any(para_base(r["quantidade"], r["unidade"])[1] != dim for r in linhas)
                faltou.append({"nome": ing["nome"], "texto": qtd_texto(*de_base(falta, dim)),
                               "motivo": "está na despensa em outra unidade; ajuste à mão" if outra else "não estava na despensa"})
        return {"baixados": usados, "nao_baixados": faltou}

    # --- receitas ----------------------------------------------------------
    def _receita(self, r, porcoes: float | None = None) -> dict:
        d = {k: r[k] for k in ("id", "nome", "tipo", "porcoes", "preparo_min", "cozimento_min", "armazenamento", "obs", "origem",
                               "criada_em", "atualizada_em")}
        d.update(ingredientes=json.loads(r["ingredientes"]), passos=json.loads(r["passos"]), tags=json.loads(r["tags"]),
                 arquivada=bool(r["arquivada"]))
        if porcoes and porcoes != d["porcoes"]:
            d["ingredientes"] = escalar(d["ingredientes"], porcoes / d["porcoes"])
            d["porcoes_originais"], d["porcoes"] = d["porcoes"], porcoes
        d["avisos"] = restricoes.violacoes([d["nome"], *(i["nome"] for i in d["ingredientes"])], self.preferencias()["restricoes"])
        d["custo"] = self.custo(d["ingredientes"], d["porcoes"])
        return d

    def receita(self, receita_id: int, porcoes: float | None = None) -> dict:
        with self.db.leitura() as c:
            r = c.execute("SELECT * FROM receitas WHERE id = ?", (receita_id,)).fetchone()
            if not r:
                raise ErroRegra("Receita não encontrada.", 404)
            d = self._receita(r, porcoes)
            d["usos"] = [dict(x) for x in c.execute(
                "SELECT data, porcoes, cozida_em FROM refeicoes WHERE receita_id = ? ORDER BY data DESC", (receita_id,))]
        return d

    def receitas(self, busca: str = "", tipo: str = "", arquivadas: bool = False) -> list[dict]:
        alvo = unidades.normalizar(busca).split()
        with self.db.leitura() as c:
            linhas = c.execute("SELECT * FROM receitas WHERE arquivada = ? ORDER BY nome COLLATE NOCASE", (int(arquivadas),)).fetchall()
            usos = {r[0]: (r[1], r[2]) for r in c.execute(
                "SELECT receita_id, COUNT(*), MAX(data) FROM refeicoes WHERE receita_id IS NOT NULL GROUP BY receita_id")}
        saida = []
        for r in linhas:
            d = self._receita(r)
            texto = unidades.normalizar(" ".join([d["nome"], *(i["nome"] for i in d["ingredientes"]), *d["tags"]]))
            if all(p in texto for p in alvo) and (not tipo or tipo == d["tipo"]):
                d["vezes_usada"], d["ultimo_uso"] = usos.get(d["id"], (0, None))
                saida.append(d)
        return saida

    def _campos_receita(self, d: dict) -> dict:
        nome = limpar(d["nome"])
        if not chave(nome):
            raise ErroRegra("A receita precisa de um nome.")
        if d["tipo"] not in TIPOS:
            raise ErroRegra(f'Tipo de refeição inválido. Use: {", ".join(TIPOS)}.')
        limpos = [{"nome": limpar(i["nome"]), "quantidade": i["quantidade"], "unidade": unidades.unidade(i["unidade"]),
                   **({k: i[k] for k in ("codigo", "medida", "vezes")} if i.get("codigo") else {})} for i in d["ingredientes"]]
        # O que foi escolhido na lista de alimentos fica como a pessoa montou: "2 fatias" e "30 g" de queijo não se juntam.
        ings = [i for i in limpos if "codigo" in i] + consolidar_iguais([i for i in limpos if "codigo" not in i])
        if not ings:
            raise ErroRegra("A receita precisa de pelo menos um ingrediente.")
        if any(i["quantidade"] <= 0 or not chave(i["nome"]) for i in ings):
            raise ErroRegra("Cada ingrediente precisa de nome e de quantidade maior que zero.")
        return {"nome": nome, "chave": chave(nome), "tipo": d["tipo"], "porcoes": d["porcoes"], "preparo_min": d.get("preparo_min"),
                "cozimento_min": d.get("cozimento_min"), "ingredientes": json.dumps(ings, ensure_ascii=False),
                "passos": json.dumps([limpar(p) for p in d.get("passos", []) if limpar(p)], ensure_ascii=False),
                "armazenamento": limpar(d.get("armazenamento") or ""), "obs": limpar(d.get("obs") or ""),
                "tags": json.dumps(sorted({limpar(t) for t in d.get("tags", []) if limpar(t)}), ensure_ascii=False)}

    def criar_receita(self, dados: dict, origem: str = "navegador", feita_por: str = "usuário") -> dict:
        campos = self._campos_receita(dados)
        with self.db.escrita() as c:
            if c.execute("SELECT 1 FROM receitas WHERE chave = ? AND arquivada = 0", (campos["chave"],)).fetchone():
                raise ErroRegra(f'Já existe uma receita chamada "{campos["nome"]}". Edite a que existe ou use outro nome.', 409)
            campos.update(origem=feita_por, criada_em=agora(), atualizada_em=agora())
            novo = c.execute(f"INSERT INTO receitas ({','.join(campos)}) VALUES ({','.join('?' * len(campos))})", tuple(campos.values())).lastrowid
            self._registrar(c, origem, "receitas", f'Criou "{campos["nome"]}"')
            return self.receita(novo)

    def atualizar_receita(self, receita_id: int, mudancas: dict, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            atual = self.receita(receita_id)
            campos = self._campos_receita({**atual, **mudancas})
            if c.execute("SELECT 1 FROM receitas WHERE chave = ? AND arquivada = 0 AND id <> ?", (campos["chave"], receita_id)).fetchone():
                raise ErroRegra(f'Já existe outra receita chamada "{campos["nome"]}".', 409)
            campos["atualizada_em"] = agora()
            c.execute(f"UPDATE receitas SET {','.join(k + '=?' for k in campos)} WHERE id = ?", (*campos.values(), receita_id))
            self._registrar(c, origem, "receitas", f'Editou "{campos["nome"]}"')
            return self.receita(receita_id)

    def arquivar_receita(self, receita_id: int, arquivar: bool = True, origem: str = "navegador") -> dict:
        """Nada é apagado: a receita arquivada continua no histórico e pode voltar."""
        with self.db.escrita() as c:
            r = self.receita(receita_id)
            if not arquivar and c.execute("SELECT 1 FROM receitas WHERE chave = ? AND arquivada = 0 AND id <> ?", (chave(r["nome"]), receita_id)).fetchone():
                raise ErroRegra("Já existe uma receita ativa com esse nome.", 409)
            c.execute("UPDATE receitas SET arquivada = ? WHERE id = ?", (int(arquivar), receita_id))
            self._registrar(c, origem, "receitas", f'{"Arquivou" if arquivar else "Recuperou"} "{r["nome"]}"')
            return self.receita(receita_id)

    # --- preços ------------------------------------------------------------
    def precos(self) -> list[dict]:
        with self.db.leitura() as c:
            return [dict(r) for r in c.execute("SELECT nome, centavos, quantidade, unidade, atualizado_em FROM precos ORDER BY nome COLLATE NOCASE")]

    def salvar_preco(self, nome: str, centavos: int, quantidade: float, un: str, origem: str = "navegador") -> dict:
        nome, un = limpar(nome), unidades.unidade(un)
        if not chave(nome):
            raise ErroRegra("Informe o nome do produto.")
        with self.db.escrita() as c:
            c.execute("INSERT INTO precos (chave, dimensao, nome, centavos, quantidade, unidade, atualizado_em) VALUES (?,?,?,?,?,?,?) "
                      "ON CONFLICT (chave, dimensao) DO UPDATE SET nome=excluded.nome, centavos=excluded.centavos, "
                      "quantidade=excluded.quantidade, unidade=excluded.unidade, atualizado_em=excluded.atualizado_em",
                      (chave(nome), para_base(1, un)[1], nome, centavos, quantidade, un, self.hoje().isoformat()))
            self._registrar(c, origem, "preços", f"{nome}: {reais(centavos)} por {qtd_texto(quantidade, un)}")
        return {"nome": nome, "centavos": centavos, "quantidade": quantidade, "unidade": un}

    def remover_preco(self, nome: str, un: str, origem: str = "navegador") -> None:
        with self.db.escrita() as c:
            if not c.execute("DELETE FROM precos WHERE chave = ? AND dimensao = ?", (chave(nome), para_base(1, un)[1])).rowcount:
                raise ErroRegra("Preço não encontrado.", 404)
            self._registrar(c, origem, "preços", f"Removeu o preço de {limpar(nome)}")

    def custo(self, itens: list[dict], porcoes: float | None = None) -> dict:
        """Soma só o que tem preço cadastrado e diz quantos itens ficaram de fora. Nenhum preço é estimado."""
        with self.db.leitura() as c:
            tabela = {(r["chave"], r["dimensao"]): r["centavos"] / para_base(r["quantidade"], r["unidade"])[0] for r in c.execute("SELECT * FROM precos")}
        total, com_preco, contaveis = 0.0, 0, [i for i in itens if i["quantidade"] is not None]
        for i in contaveis:
            base, dim = para_base(i["quantidade"], i["unidade"])
            valor = tabela.get((chave(i["nome"]), dim))
            if valor is not None:
                total, com_preco = total + valor * base, com_preco + 1
        completo = bool(itens) and com_preco == len(itens)
        return {"centavos": round(total) if com_preco else None, "com_preco": com_preco, "itens": len(itens), "completo": completo,
                "por_porcao": round(total / porcoes) if completo and porcoes else None}

    # --- histórico e repetição ---------------------------------------------
    def repeticao(self) -> tuple[set[str], set[str]]:
        """(usadas nos últimos 14 dias ou já planejadas, usadas três vezes ou mais em 30 dias)"""
        hoje = self.hoje()
        with self.db.leitura() as c:
            linhas = c.execute("SELECT chave, data FROM refeicoes WHERE data >= ?", ((hoje - timedelta(days=30)).isoformat(),)).fetchall()
        corte = (hoje - timedelta(days=DIAS_SEM_REPETIR)).isoformat()
        vezes: dict[str, int] = {}
        for r in linhas:
            if r["data"] <= hoje.isoformat():
                vezes[r["chave"]] = vezes.get(r["chave"], 0) + 1
        return {r["chave"] for r in linhas if r["data"] >= corte}, {k for k, v in vezes.items() if v >= 3}

    def historico(self, dias: int | None = None) -> list[dict]:
        desde = (self.hoje() - timedelta(days=dias)).isoformat() if dias else "0000"
        with self.db.leitura() as c:
            return [dict(r) for r in c.execute(
                "SELECT m.id, m.data, m.tipo, m.nome, m.porcoes, m.cozida_em, m.receita_id, p.semana_inicio FROM refeicoes m "
                "JOIN planos p ON p.id = m.plano_id WHERE m.data >= ? ORDER BY m.data DESC, m.id DESC", (desde,))]

    # --- propostas e planejamento ------------------------------------------
    def criar_proposta(self, conteudo: dict) -> dict:
        with self.db.escrita() as c:
            pid = c.execute("INSERT INTO propostas (estado, conteudo, criada_em) VALUES ('opções', ?, ?)",
                            (json.dumps(conteudo, ensure_ascii=False), agora())).lastrowid
        return self.proposta(pid)

    def proposta(self, proposta_id: int | None = None) -> dict:
        """Sem número, devolve a última."""
        with self.db.leitura() as c:
            r = (c.execute("SELECT * FROM propostas WHERE id = ?", (proposta_id,)) if proposta_id
                 else c.execute("SELECT * FROM propostas ORDER BY id DESC LIMIT 1")).fetchone()
        if not r:
            raise ErroRegra("Proposta não encontrada.", 404)
        return {"id": r["id"], "estado": r["estado"], "plano_id": r["plano_id"], "criada_em": r["criada_em"], **json.loads(r["conteudo"])}

    def mudar_proposta(self, proposta_id: int, estado: str, **conteudo) -> dict:
        with self.db.escrita() as c:
            p = self.proposta(proposta_id)
            if p["estado"] == "confirmada":
                raise ErroRegra("Essa proposta já virou planejamento. Gere novas opções.", 409)
            for k in ("id", "estado", "plano_id", "criada_em"):
                p.pop(k)
            c.execute("UPDATE propostas SET estado = ?, conteudo = ? WHERE id = ?",
                      (estado, json.dumps({**p, **conteudo}, ensure_ascii=False), proposta_id))
        return self.proposta(proposta_id)

    def confirmar_proposta(self, proposta_id: int, semana: str | None = None, itens: list[dict] | None = None, origem: str = "navegador") -> dict:
        """Transforma a proposta em planejamento: grava receitas, semana e histórico de uma vez só."""
        with self.db.escrita() as c:
            p = self.proposta(proposta_id)
            if p["estado"] == "confirmada":  # confirmar duas vezes não duplica
                return self.plano(p["plano_id"])
            if p["estado"] != "receitas prontas":
                raise ErroRegra("Escolha as refeições e gere as receitas antes de salvar o planejamento.", 409)
            prontas = {r["opcao"]: r for r in p["receitas"]}
            escolhas = itens or [{"opcao": o} for o in prontas]
            refeicoes = []
            for e in escolhas:
                r = prontas.get(e["opcao"])
                if not r:
                    raise ErroRegra(f'A opção {e["opcao"]} não tem receita pronta nesta proposta.')
                rid = r.get("receita_id")
                if not rid:
                    igual = c.execute("SELECT id FROM receitas WHERE chave = ? AND arquivada = 0", (chave(r["nome"]),)).fetchone()
                    rid = igual[0] if igual else self.criar_receita(r, origem, "IA local")["id"]
                refeicoes.append({"receita_id": rid, "porcoes": e.get("porcoes") or r["porcoes"], "data": e.get("data")})
            plano = self.salvar_plano(semana, refeicoes, origem)
            c.execute("UPDATE propostas SET estado = 'confirmada', plano_id = ? WHERE id = ?", (plano["id"], proposta_id))
            return plano

    def salvar_plano(self, semana: str | None, refeicoes: list[dict], origem: str = "navegador") -> dict:
        """Acrescenta refeições à semana, como no projeto original. Sem data, distribui pelos dias livres."""
        if not refeicoes:
            raise ErroRegra("Escolha pelo menos uma refeição.")
        try:
            inicio = self.inicio_da_semana(date.fromisoformat(semana) if semana else self.hoje())
        except ValueError:
            raise ErroRegra("Semana inválida. Use o formato AAAA-MM-DD.") from None
        dias = [inicio + timedelta(days=i) for i in range(7)]
        with self.db.escrita() as c:
            r = c.execute("SELECT id FROM planos WHERE semana_inicio = ?", (inicio.isoformat(),)).fetchone()
            pid = r[0] if r else c.execute("INSERT INTO planos (semana_inicio, criado_em) VALUES (?, ?)", (inicio.isoformat(), agora())).lastrowid
            ocupados = [(x["tipo"], x["data"]) for x in c.execute("SELECT tipo, data FROM refeicoes WHERE plano_id = ?", (pid,))]
            livres = [d for d in dias if d >= self.hoje()] or dias
            novas = []
            for m in refeicoes:
                rec = self.receita(m["receita_id"])
                if rec["avisos"]:
                    raise ErroRegra(f'"{rec["nome"]}" conflita com suas restrições: {"; ".join(rec["avisos"])}.', 409)
                if m.get("data"):
                    try:
                        dia = date.fromisoformat(m["data"])
                    except ValueError:
                        raise ErroRegra("Data inválida. Use o formato AAAA-MM-DD.") from None
                    if dia not in dias:
                        raise ErroRegra(f'{dia:%d/%m/%Y} fica fora da semana de {inicio:%d/%m/%Y}.')
                else:
                    dia = min(livres, key=lambda d: (ocupados.count((rec["tipo"], d.isoformat())), d))
                ocupados.append((rec["tipo"], dia.isoformat()))
                novas.append(c.execute("INSERT INTO refeicoes (plano_id, receita_id, nome, chave, tipo, porcoes, data) VALUES (?,?,?,?,?,?,?)",
                          (pid, rec["id"], rec["nome"], chave(rec["nome"]), rec["tipo"], m.get("porcoes") or rec["porcoes"], dia.isoformat())).lastrowid)
            self._registrar(c, origem, "planejamento", f"Salvou {len(refeicoes)} refeição(ões) na semana de {inicio:%d/%m/%Y}")
            return {**self.plano(pid), "novas": novas}

    def planos(self) -> list[dict]:
        with self.db.leitura() as c:
            return [dict(r) for r in c.execute(
                "SELECT p.id, p.semana_inicio, COUNT(m.id) AS refeicoes, SUM(m.cozida_em IS NOT NULL) AS cozidas FROM planos p "
                "LEFT JOIN refeicoes m ON m.plano_id = p.id GROUP BY p.id ORDER BY p.semana_inicio DESC")]

    def plano(self, plano_id: int | None = None, semana: str | None = None) -> dict:
        """Sem número nem semana, devolve a semana atual ou, se não houver, a próxima planejada."""
        with self.db.leitura() as c:
            if plano_id:
                p = c.execute("SELECT * FROM planos WHERE id = ?", (plano_id,)).fetchone()
            elif semana:
                try:
                    inicio = self.inicio_da_semana(date.fromisoformat(semana)).isoformat()
                except ValueError:
                    raise ErroRegra("Semana inválida. Use o formato AAAA-MM-DD.") from None
                p = c.execute("SELECT * FROM planos WHERE semana_inicio = ?", (inicio,)).fetchone()
            else:
                p = c.execute("SELECT * FROM planos WHERE semana_inicio > ? ORDER BY semana_inicio LIMIT 1",
                              ((self.hoje() - timedelta(days=7)).isoformat(),)).fetchone()
            if not p:
                raise ErroRegra("Nenhum planejamento salvo para essa semana.", 404)
            linhas = c.execute("SELECT * FROM refeicoes WHERE plano_id = ? ORDER BY data, id", (p["id"],)).fetchall()
            lista = c.execute("SELECT id FROM listas WHERE plano_id = ? ORDER BY id DESC LIMIT 1", (p["id"],)).fetchone()
        ordem = {t: i for i, t in enumerate(TIPOS)}
        refeicoes = sorted(({k: r[k] for k in ("id", "receita_id", "nome", "tipo", "porcoes", "data", "cozida_em")} for r in linhas),
                           key=lambda m: (m["data"], ordem.get(m["tipo"], 9)))
        necessarios = self._ingredientes(refeicoes)
        pref = self.preferencias()
        return {"id": p["id"], "semana_inicio": p["semana_inicio"], "refeicoes": refeicoes, "lista_id": lista[0] if lista else None,
                "custo": self.custo(necessarios), "orcamento_centavos": pref["orcamento_centavos"],
                "lote": self._em_lote(refeicoes), "prepara_em_lote": pref["prepara_em_lote"]}

    def _ingredientes(self, refeicoes: list[dict]) -> list[dict]:
        todos = []
        for m in refeicoes:
            if m["receita_id"]:
                todos += self.receita(m["receita_id"], m["porcoes"])["ingredientes"]
        return consolidar_iguais(todos)

    def _em_lote(self, refeicoes: list[dict]) -> list[dict]:
        """Grãos, proteínas e vegetais que aparecem em duas refeições ou mais: vale preparar de uma vez."""
        usos: dict[str, dict] = {}
        for m in refeicoes:
            if not m["receita_id"] or m["cozida_em"]:
                continue
            for i in self.receita(m["receita_id"], m["porcoes"])["ingredientes"]:
                if categoria(i["nome"]) in {"Mercearia", "Açougue e peixaria", "Hortifrúti"} and not unidades.alimentos_citados(i["nome"]) & {"alho", "cebola", "limao", "salsinha", "coentro", "cebolinha", "farinha"}:
                    u = usos.setdefault(chave(i["nome"]), {"nome": i["nome"], "refeicoes": [], "itens": []})
                    if m["nome"] not in u["refeicoes"]:
                        u["refeicoes"].append(m["nome"])
                    u["itens"].append(i)
        return [{"nome": u["nome"], "refeicoes": u["refeicoes"],
                 "quantidade": " + ".join(qtd_texto(i["quantidade"], i["unidade"]) for i in consolidar_iguais(u["itens"]))}
                for u in usos.values() if len(u["refeicoes"]) > 1]

    def _refeicao(self, c, refeicao_id: int):
        r = c.execute("SELECT * FROM refeicoes WHERE id = ?", (refeicao_id,)).fetchone()
        if not r:
            raise ErroRegra("Refeição não encontrada no planejamento.", 404)
        return r

    def registrar_cozida(self, refeicao_id: int, origem: str = "navegador") -> dict:
        """Marca como feita e baixa os ingredientes da despensa. Repetir não baixa de novo."""
        with self.db.escrita() as c:
            r = self._refeicao(c, refeicao_id)
            if r["cozida_em"]:
                raise ErroRegra(f'"{r["nome"]}" já foi registrada como feita em {date.fromisoformat(r["cozida_em"]):%d/%m/%Y}.', 409)
            baixa = self._consumir(c, self.receita(r["receita_id"], r["porcoes"])["ingredientes"]) if r["receita_id"] else {"baixados": [], "nao_baixados": []}
            c.execute("UPDATE refeicoes SET cozida_em = ? WHERE id = ?", (self.hoje().isoformat(), refeicao_id))
            self._registrar(c, origem, "planejamento", f'Registrou "{r["nome"]}" como feita')
            return {"refeicao": r["nome"], **baixa}

    def remover_refeicao(self, refeicao_id: int, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            r = self._refeicao(c, refeicao_id)
            if r["cozida_em"]:
                raise ErroRegra("Essa refeição já foi feita e fica no histórico.", 409)
            c.execute("DELETE FROM refeicoes WHERE id = ?", (refeicao_id,))
            self._registrar(c, origem, "planejamento", f'Tirou "{r["nome"]}" do dia {date.fromisoformat(r["data"]):%d/%m/%Y}')
            return self.plano(r["plano_id"])

    # --- lista de mercado --------------------------------------------------
    def gerar_lista(self, plano_id: int, origem: str = "navegador") -> dict:
        """Soma o que falta cozinhar, desconta a despensa e agrupa por seção. Refazer mantém o que já foi comprado."""
        with self.db.escrita() as c:
            plano = self.plano(plano_id)
            pref, avisos = self.preferencias(), []
            faltam = [m for m in plano["refeicoes"] if not m["cozida_em"]]
            itens: dict[tuple, dict] = {}
            estoque = self.despensa()
            for ing in self._ingredientes(faltam):
                if chave(ing["nome"]) in unidades.AGUA:
                    continue
                precisa, dim = para_base(ing["quantidade"], ing["unidade"])
                notas, tem = [], 0.0
                for d in estoque:
                    if chave(d["nome"]) != chave(ing["nome"]):
                        continue
                    q, dd = para_base(d["quantidade"], d["unidade"])
                    if d["dias_para_vencer"] is not None and d["dias_para_vencer"] < 0:
                        notas.append(f'{qtd_texto(d["quantidade"], d["unidade"])} vencido na despensa, não descontado')
                    elif dd != dim:
                        notas.append(f'há {qtd_texto(d["quantidade"], d["unidade"])} na despensa, em outra unidade; confira')
                    else:
                        tem += q
                if tem >= precisa - 1e-6:
                    continue
                if tem:
                    notas.append(f"já descontado {qtd_texto(*de_base(tem, dim))} da despensa")
                # Não se compra meia cebola: o que é contado sobe para o inteiro.
                falta = precisa - tem if dim in unidades.BASE or dim == "pitada" else math.ceil(precisa - tem - 1e-6)
                q, un = de_base(falta, dim)
                itens[chave(ing["nome"]), dim] = {"nome": ing["nome"], "quantidade": q, "unidade": un, "essencial": 0, "obs": "; ".join(notas)}
            for nome in pref["essenciais"]:
                conflito = restricoes.violacoes([nome], pref["restricoes"])
                if conflito:
                    avisos.append(f"Item básico fora da lista: {conflito[0]}.")
                    continue
                iguais = [i for (k, _), i in itens.items() if k == chave(nome)]
                for i in iguais:
                    i["essencial"] = 1
                if not iguais:
                    casa = [qtd_texto(d["quantidade"], d["unidade"]) for d in estoque if chave(d["nome"]) == chave(nome)]
                    itens[chave(nome), None] = {"nome": nome, "quantidade": None, "unidade": None, "essencial": 1,
                                                "obs": f'em casa: {" + ".join(casa)}' if casa else "básico; confira se falta em casa"}
            antiga = c.execute("SELECT id FROM listas WHERE plano_id = ? ORDER BY id DESC LIMIT 1", (plano_id,)).fetchone()
            lid = c.execute("INSERT INTO listas (plano_id, criada_em, avisos) VALUES (?,?,?)", (plano_id, agora(), json.dumps(avisos, ensure_ascii=False))).lastrowid
            for i in itens.values():
                self._novo_item(c, lid, i)
            if antiga:
                self._herdar_compras(c, antiga[0], lid)
            self._registrar(c, origem, "compras", f'Gerou a lista da semana de {date.fromisoformat(plano["semana_inicio"]):%d/%m/%Y}')
            return self.lista(lid)

    def _novo_item(self, c, lista_id: int, i: dict, comprado: int = 0) -> int:
        return c.execute("INSERT INTO lista_itens (lista_id, nome, chave, quantidade, unidade, categoria, essencial, comprado, obs) VALUES (?,?,?,?,?,?,?,?,?)",
                         (lista_id, i["nome"], chave(i["nome"]), i["quantidade"], i["unidade"], i.get("categoria") or categoria(i["nome"]),
                          i.get("essencial", 0), comprado, i.get("obs", ""))).lastrowid

    def _herdar_compras(self, c, de: int, para: int) -> None:
        """Comprado e ainda não guardado: abate da lista nova, para não comprar duas vezes."""
        for v in c.execute("SELECT * FROM lista_itens WHERE lista_id = ? AND comprado = 1 AND guardado_em IS NULL", (de,)).fetchall():
            novos = c.execute("SELECT * FROM lista_itens WHERE lista_id = ? AND chave = ? AND comprado = 0", (para, v["chave"])).fetchall()
            for n in novos:
                if v["quantidade"] is None or n["quantidade"] is None:
                    c.execute("DELETE FROM lista_itens WHERE id = ?", (n["id"],))
                    continue
                (qv, dv), (qn, dn) = para_base(v["quantidade"], v["unidade"]), para_base(n["quantidade"], n["unidade"])
                if dv != dn:
                    continue
                if qv >= qn - 1e-6:
                    c.execute("DELETE FROM lista_itens WHERE id = ?", (n["id"],))
                else:
                    c.execute("UPDATE lista_itens SET quantidade = ?, unidade = ? WHERE id = ?", (*de_base(qn - qv, dn), n["id"]))
            self._novo_item(c, para, dict(v), comprado=1)

    def lista(self, lista_id: int | None = None) -> dict:
        with self.db.leitura() as c:
            r = (c.execute("SELECT * FROM listas WHERE id = ?", (lista_id,)) if lista_id
                 else c.execute("SELECT * FROM listas ORDER BY id DESC LIMIT 1")).fetchone()
            if not r:
                raise ErroRegra("Nenhuma lista de mercado ainda.", 404)
            itens = [dict(i) for i in c.execute("SELECT * FROM lista_itens WHERE lista_id = ? ORDER BY nome COLLATE NOCASE", (r["id"],))]
            semana = c.execute("SELECT semana_inicio FROM planos WHERE id = ?", (r["plano_id"],)).fetchone()[0]
        for i in itens:
            i.pop("chave"), i.pop("lista_id")
            i["essencial"], i["comprado"] = bool(i["essencial"]), bool(i["comprado"])
        itens.sort(key=lambda i: unidades.CATEGORIAS.index(i["categoria"]) if i["categoria"] in unidades.CATEGORIAS else 99)
        custo, orc = self.custo(itens), self.preferencias()["orcamento_centavos"]
        situacao = None
        if orc is not None and custo["centavos"] is not None:
            situacao = "acima" if custo["centavos"] > orc else "dentro" if custo["completo"] else "incompleto"
        return {"id": r["id"], "plano_id": r["plano_id"], "semana_inicio": semana, "criada_em": r["criada_em"], "avisos": json.loads(r["avisos"]),
                "itens": itens, "pendentes": sum(not i["comprado"] for i in itens), "custo": custo,
                "orcamento_centavos": orc, "orcamento": situacao}

    def _item_lista(self, c, item_id: int):
        r = c.execute("SELECT * FROM lista_itens WHERE id = ?", (item_id,)).fetchone()
        if not r:
            raise ErroRegra("Item não encontrado na lista.", 404)
        if r["guardado_em"]:
            raise ErroRegra(f'"{r["nome"]}" já foi guardado na despensa.', 409)
        return r

    def atualizar_item_lista(self, item_id: int, mudancas: dict, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            r = self._item_lista(c, item_id)
            n = {**dict(r), **mudancas}
            if n["quantidade"] is not None:
                n["unidade"] = unidades.unidade(n["unidade"] or "un")
                if n["quantidade"] <= 0:
                    raise ErroRegra("A quantidade precisa ser maior que zero.")
            c.execute("UPDATE lista_itens SET quantidade=?, unidade=?, categoria=?, essencial=?, comprado=?, obs=? WHERE id=?",
                      (n["quantidade"], n["unidade"], n["categoria"], int(n["essencial"]), int(n["comprado"]), limpar(n["obs"]), item_id))
            if "comprado" in mudancas and bool(r["comprado"]) != bool(n["comprado"]):
                self._registrar(c, origem, "compras", f'{"Comprou" if n["comprado"] else "Desmarcou"} {r["nome"]}')
            return self.lista(r["lista_id"])

    def adicionar_item_lista(self, lista_id: int, item: dict, origem: str = "navegador") -> dict:
        nome = limpar(item["nome"])
        if not chave(nome):
            raise ErroRegra("Informe o nome do produto.")
        with self.db.escrita() as c:
            self.lista(lista_id)
            un = unidades.unidade(item.get("unidade") or "un") if item.get("quantidade") else None
            for r in c.execute("SELECT * FROM lista_itens WHERE lista_id = ? AND chave = ? AND comprado = 0", (lista_id, chave(nome))).fetchall():
                if not item.get("quantidade"):
                    return self.lista(lista_id)
                if r["quantidade"] is None:
                    c.execute("UPDATE lista_itens SET quantidade=?, unidade=? WHERE id=?", (item["quantidade"], un, r["id"]))
                    return self.lista(lista_id)
                (a, da), (b, db) = para_base(r["quantidade"], r["unidade"]), para_base(item["quantidade"], un)
                if da == db:
                    c.execute("UPDATE lista_itens SET quantidade=?, unidade=? WHERE id=?", (*de_base(a + b, da), r["id"]))
                    return self.lista(lista_id)
            self._novo_item(c, lista_id, {**item, "nome": nome, "quantidade": item.get("quantidade"), "unidade": un, "obs": limpar(item.get("obs") or "")})
            self._registrar(c, origem, "compras", f"Acrescentou {nome} à lista")
            return self.lista(lista_id)

    def remover_item_lista(self, item_id: int, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            r = self._item_lista(c, item_id)
            c.execute("DELETE FROM lista_itens WHERE id = ?", (item_id,))
            self._registrar(c, origem, "compras", f'Tirou {r["nome"]} da lista')
            return self.lista(r["lista_id"])

    def guardar_compras(self, lista_id: int, itens: list[dict], origem: str = "navegador") -> dict:
        """Leva os comprados para a despensa. Cada item só entra uma vez."""
        with self.db.escrita() as c:
            extras = {i["id"]: i for i in itens}
            guardados, sem_quantidade = [], []
            for r in c.execute("SELECT * FROM lista_itens WHERE lista_id = ? AND comprado = 1 AND guardado_em IS NULL", (lista_id,)).fetchall():
                e = extras.get(r["id"], {})
                qtd, un = e.get("quantidade") or r["quantidade"], e.get("unidade") or r["unidade"] or "un"
                if not qtd:
                    sem_quantidade.append(r["nome"])
                    continue
                self._somar_despensa(c, {"nome": r["nome"], "quantidade": qtd, "unidade": un, "validade": e.get("validade"), "categoria": r["categoria"]})
                c.execute("UPDATE lista_itens SET guardado_em = ?, quantidade = ?, unidade = ? WHERE id = ?", (agora(), qtd, unidades.unidade(un), r["id"]))
                guardados.append(r["nome"])
            if guardados:
                self._registrar(c, origem, "despensa", "Guardou as compras: " + ", ".join(guardados))
            return {"guardados": guardados, "sem_quantidade": sem_quantidade, "lista": self.lista(lista_id)}

    # --- confirmação dos pedidos da Cortana --------------------------------
    def criar_pendencia(self, operacao: str, dados: dict) -> str:
        codigo = secrets.token_hex(3)
        with self.db.escrita() as c:
            c.execute("INSERT INTO pendencias (codigo, operacao, dados, estado, criada_em) VALUES (?,?,?,'aguardando',?)",
                      (codigo, operacao, json.dumps(dados, ensure_ascii=False), agora()))
        return codigo

    def usar_pendencia(self, codigo: str) -> tuple[str, dict]:
        with self.db.escrita() as c:
            r = c.execute("SELECT * FROM pendencias WHERE codigo = ?", (codigo,)).fetchone()
            if not r:
                raise ErroRegra("Código de confirmação desconhecido.", 404)
            if r["estado"] != "aguardando":
                raise ErroRegra("Essa alteração já foi efetivada. Nada foi feito de novo.", 409)
            if datetime.fromisoformat(r["criada_em"]) < datetime.now() - timedelta(minutes=30):
                raise ErroRegra("O pedido expirou depois de 30 minutos. Refaça o pedido.", 410)
            c.execute("UPDATE pendencias SET estado = 'efetivada' WHERE codigo = ?", (codigo,))
            return r["operacao"], json.loads(r["dados"])


def escalar(ingredientes: list[dict], fator: float) -> list[dict]:
    return [{**i, "quantidade": round(i["quantidade"] * fator, 3), **({"vezes": round(i["vezes"] * fator, 3)} if "vezes" in i else {})} for i in ingredientes]


def consolidar_iguais(ingredientes: list[dict]) -> list[dict]:
    """Junta o mesmo produto quando as unidades são conversíveis. "2 un" e "300 g" ficam separados."""
    grupos: dict[tuple, dict] = {}
    for i in ingredientes:
        base, dim = para_base(i["quantidade"], i["unidade"])
        g = grupos.setdefault((chave(i["nome"]), dim), {"nome": i["nome"], "base": 0.0, "unidades": set(), "dim": dim})
        g["base"] += base
        g["unidades"].add(i["unidade"])
    saida = []
    for g in grupos.values():
        q, un = de_base(g["base"], g["dim"], next(iter(g["unidades"])) if len(g["unidades"]) == 1 else None)
        saida.append({"nome": g["nome"], "quantidade": q, "unidade": un})
    return saida
