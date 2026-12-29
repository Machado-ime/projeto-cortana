"""Fichas: o que a pessoa escreve, dita ou adiciona de Receitas espera a confirmação dela antes de contar.
Amarela espera e o dia não passou; laranja espera e o dia já passou; vermelha tem alimento sem cadastro e não pode ser confirmada;
verde foi confirmada (estado "aprovada"), e só então vira registro."""
import json
from datetime import date, timedelta

from .alimentos import NEUTRAS, palavras
from .banco import ErroRegra, agora
from .frase import ABSOLUTAS
from .nutricao import TIPOS, Cadastro, Nutricao, medir, quantidade_texto, somar
from .unidades import limpar

NOME_MAXIMO = 60


def _juntar(nomes: list[str]) -> str:
    return " e ".join([", ".join(nomes[:-1]), nomes[-1]] if len(nomes) > 1 else nomes)


def nome_simples(itens: list[str]) -> str:
    """"Ovo cozido e pão francês": o nome quando quem leu foram as regras, sem o agente."""
    unicos = list(dict.fromkeys(i.lower() for i in itens))
    nome = _juntar(unicos if len(unicos) <= 3 else [*unicos[:2], f"mais {len(unicos) - 2}"])[:NOME_MAXIMO]
    return nome[:1].upper() + nome[1:]


class Fichas:
    def __init__(self, n: Nutricao):
        self.n, self.db = n, n.db
        n.fichas = self

    # --- montar um item -------------------------------------------------------
    @staticmethod
    def _busca(cad: Cadastro, termo: str) -> list[dict]:
        return [a for a in cad.busca().buscar(termo, 12) if not cad.receitas.get(a["codigo"], {}).get("arquivada")]

    def _ligar(self, cad: Cadastro, i: dict, codigo: str, certa: bool) -> dict:
        """Aponta o item para um alimento e acha nele a medida que a pessoa disse."""
        nomes = [m["nome"] for m in cad.medidas(codigo)]
        pediu, trocou = i["pediu"], ""
        if pediu in ABSOLUTAS:
            medida = pediu if pediu in nomes else None
        elif pediu or i["quantidade"] is not None:
            medida = i["medida"] if not pediu and i["medida"] in nomes else cad.leitor()._no_alimento(codigo, pediu, contou=i["quantidade"] is not None)
            if medida and pediu and medida != pediu and pediu != "unidade":
                trocou = f"Usei {medida} no lugar de {pediu}."
        else:  # não disse quanto: a medida mais usada já fica escolhida, e a quantidade fica em branco
            medida = nomes[0]
        return {**i, "codigo": codigo, "certa": certa, "medida": medida, "nota": trocou, "recusados": []}

    def _faltou(self, cad: Cadastro, i: dict) -> dict:
        """Sem cadastro. Guarda o que já existia de parecido: ao recarregar, só vale o que for novo ou tiver o mesmo nome."""
        return {**i, "codigo": None, "certa": True, "medida": None, "nota": "", "recusados": [a["codigo"] for a in self._busca(cad, i["termo"])]}

    # --- criar ----------------------------------------------------------------
    def criar(self, refeicoes: list[dict], data: str, origem: str, texto: str, interpretacao: int | None = None, por: str = "regras") -> list[int]:
        """refeicoes: nome, refeicao e itens já conferidos."""
        dia, ids = self.n._dia(data, futuro=True), []  # quem chama já decidiu se aceita um dia que ainda vem
        with self.db.escrita() as c:
            for r in refeicoes:
                itens = [{**i, "n": k} for k, i in enumerate(r["itens"], 1)]
                ids.append(c.execute("INSERT INTO fichas (criada_em, data, refeicao, nome, itens, origem, texto, interpretacao, por) VALUES (?,?,?,?,?,?,?,?,?)",
                                     (agora(), dia.isoformat(), r["refeicao"], limpar(r["nome"])[:NOME_MAXIMO], json.dumps(itens, ensure_ascii=False), origem, texto, interpretacao, por)).lastrowid)
            self.n.p._registrar(c, origem, "ficha", f"Criou {len(ids)} ficha(s) em {dia:%d/%m/%Y}")
        return ids

    def por_regras(self, texto: str, data: str | None, refeicao: str | None, origem: str) -> dict:
        """Sem o agente: a mesma leitura por regras de antes. É o caminho de "o mesmo de ontem" e de quando a Cortana não responde."""
        lido, cad = self.n.ler(texto, data, refeicao, futuro=origem == "navegador"), self.n._cadastro()
        if copia := next((i for i in lido["itens"] if i["duvida"] == "copia"), None):
            raise ErroRegra(copia["pergunta"])
        if not lido["itens"]:
            raise ErroRegra("Não achei nenhum alimento nessa frase. Escreva o que você comeu, como: 2 ovos e 1 pão francês.")
        por_refeicao: dict[str, list[dict]] = {}
        for l in lido["itens"]:
            a = l["opcoes"][0] if l["opcoes"] else None
            i = {"texto": l["texto"], "termo": l["termo"], "outros": [o["codigo"] for o in l["opcoes"][1:5]], "quantidade": l["quantidade"] if l["disse"] else None, "pediu": l["pediu"], "medida": l["medida"]}
            if not a or a["certeza"] == "duvidosa" and l["ignorou"]:  # "suco de caju" não é caju
                i = self._faltou(cad, i)
            else:
                notas = [f'Não considerei "{" ".join(l["ignorou"])}".' if l["ignorou"] else "", f'Usei {l["medida"]} no lugar de {l["pediu"]}.' if l["trocou"] and l["pediu"] and l["medida"] else ""]
                i |= {"codigo": a["codigo"], "certa": a["certeza"] != "duvidosa", "nota": " ".join(x for x in notas if x), "recusados": []}
            por_refeicao.setdefault(l["refeicao"], []).append(i)
        refeicoes = [{"refeicao": r, "itens": itens, "nome": nome_simples([cad.item(i["codigo"])["nome"] if i["codigo"] else i["termo"] for i in itens])} for r, itens in por_refeicao.items()]
        return self._criadas(self.criar(refeicoes, lido["data"], origem, limpar(texto)), lido["notas"])

    def adicionar(self, codigo: str, quantidade: float, medida: str, refeicao: str | None, data: str | None, origem: str) -> dict:
        """Uma receita ou um alimento já escolhido na tela, com a quantidade: só falta confirmar."""
        dia = self.n._dia(data, futuro=True)
        a = self.n._cadastro().item(codigo)
        medir(a, quantidade, medida)  # recusa medida que não existe e quantidade absurda
        i = {"texto": a["nome"], "termo": a["nome"], "outros": [], "quantidade": quantidade, "pediu": None, "medida": medida, "codigo": codigo, "certa": True, "nota": "", "recusados": []}
        return self.ver(self.criar([{"refeicao": refeicao or self.n.refeicao_agora(), "nome": a["nome"], "itens": [i]}], dia.isoformat(), origem, "", por="tela")[0])

    @staticmethod
    def _anotado(x, i: dict | None = None) -> dict:
        """Um item do registro no formato dos itens de ficha. i: como ele era na ficha de onde veio."""
        return {**(i or {"texto": x["nome"], "termo": x["nome"], "outros": [], "pediu": None, "nota": "", "recusados": []}),
                "codigo": x["codigo"], "certa": True, "quantidade": x["quantidade"], "medida": x["medida"]}

    def _nome(self, itens: list[dict]) -> str:
        cad = self.n._cadastro()
        return nome_simples([cad.item(i["codigo"])["nome"] if i["codigo"] and cad.tem(i["codigo"]) else i["termo"] for i in itens])

    def repetir(self, de: str, refeicao: str, para: str | None, para_refeicao: str | None, origem: str) -> dict:
        """Copia uma refeição, confirmada ou à espera, para outro dia ou outra refeição. A cópia espera a confirmação."""
        dia = self.n._dia(para, futuro=True)
        with self.db.leitura() as c:
            itens = [self._anotado(x) for x in c.execute("SELECT * FROM registros WHERE data = ? AND refeicao = ? ORDER BY id", (de, refeicao))]
            for r in c.execute("SELECT itens FROM fichas WHERE data = ? AND refeicao = ? AND estado = 'aguardando' ORDER BY id", (de, refeicao)):
                itens += json.loads(r["itens"])
        if not itens:
            raise ErroRegra("Não há nada anotado nessa refeição para repetir.", 404)
        return self.ver(self.criar([{"refeicao": para_refeicao or refeicao, "nome": self._nome(itens), "itens": itens}], dia.isoformat(), origem, "", por="tela")[0])

    def reabrir_soltos(self, data: str, refeicao: str, origem: str) -> dict:
        """O que foi anotado direto, sem ficha, ganha uma e volta a esperar a confirmação."""
        with self.db.escrita() as c:
            linhas = c.execute("SELECT * FROM registros WHERE data = ? AND refeicao = ? AND ficha IS NULL ORDER BY id", (data, refeicao)).fetchall()
            if not linhas:
                raise ErroRegra("Não há nada sem ficha nessa refeição.", 404)
            itens = [self._anotado(x) for x in linhas]
            fid, = self.criar([{"refeicao": refeicao, "nome": self._nome(itens), "itens": itens}], data, origem, "", por="tela")
            c.execute("DELETE FROM registros WHERE data = ? AND refeicao = ? AND ficha IS NULL", (data, refeicao))
        return self.ver(fid)

    def do_agente(self, leitura: dict, origem: str) -> dict:
        """Da resposta já conferida em Agente.ler. Pedir de novo devolve as mesmas fichas, sem repetir."""
        with self.db.leitura() as c:
            ja = [r["id"] for r in c.execute("SELECT id FROM fichas WHERE interpretacao = ? ORDER BY id", (leitura["id"],))]
        if ja:
            return self._criadas(ja)
        cad, refeicoes = self.n._cadastro(), []
        for r in leitura["refeicoes"]:
            itens = [self._ligar(cad, i, i["codigo"], i["certa"]) if i["codigo"] and i["medida"] is None else
                     {**i, "nota": "", "recusados": []} if i["codigo"] else self._faltou(cad, i) for i in r["itens"]]
            nome = r["nome"] or nome_simples([i["termo"] for i in itens])
            refeicoes.append({**r, "nome": nome, "itens": itens})
        if not refeicoes:
            raise ErroRegra("Não achei nenhum alimento nessa frase. Escreva o que você comeu, como: 2 ovos e 1 pão francês.")
        return self._criadas(self.criar(refeicoes, leitura["data"], origem, leitura["texto"], leitura["id"], "agente"))

    def _criadas(self, ids: list[int], notas: list[str] = ()) -> dict:
        fichas = [self.ver(i) for i in ids]
        return {"data": fichas[0]["data"], "fichas": fichas, "notas": list(notas)}

    # --- ver --------------------------------------------------------------------
    def _linha(self, c, fid: int):
        r = c.execute("SELECT * FROM fichas WHERE id = ?", (fid,)).fetchone()
        if not r:
            raise ErroRegra("Essa ficha não existe mais.", 404)
        return r

    def ver(self, fid: int) -> dict:
        with self.db.leitura() as c:
            return self._vista(self.n._cadastro(), self._linha(c, fid))

    def _vista(self, cad: Cadastro, r) -> dict:
        """A ficha com os valores de agora de cada alimento. Nada aqui entra no total do dia."""
        itens = [self._item(cad, i) for i in json.loads(r["itens"])]
        faltando = [i["termo"] for i in itens if not i["codigo"]]
        contam = [i["valores"] for i in itens if i["valores"]]
        cor = "verde" if r["estado"] == "aprovada" else "vermelha" if faltando else "laranja" if r["data"] < self.n.hoje().isoformat() else "amarela"
        return {**{k: r[k] for k in ("id", "data", "refeicao", "nome", "estado", "texto", "por", "origem", "aprovada_em")}, "cor": cor, "itens": itens, "faltando": faltando,
                "pronta": bool(itens) and all(i["valores"] for i in itens), "total": somar(contam) if contam else None}

    def _item(self, cad: Cadastro, i: dict) -> dict:
        d = {k: i[k] for k in ("n", "texto", "termo", "codigo", "certa", "quantidade", "medida", "pediu", "nota")}
        d |= {"alimento": None, "outros": [], "valores": None, "falta": None, "pergunta": "", "costume": None, "quanto": ""}
        if not i["codigo"] or not cad.tem(i["codigo"]):
            return {**d, "codigo": None, "falta": "alimento", "pergunta": f'"{i["termo"]}" não está cadastrado.'}
        a = d["alimento"] = cad.item(i["codigo"])
        d["outros"] = [{k: x[k] for k in ("codigo", "nome", "marca")} for o in i["outros"] if o != i["codigo"] and cad.tem(o) for x in [cad.item(o)]]
        if d["medida"] not in [m["nome"] for m in a["medidas"]]:
            d["medida"] = None
        if d["quantidade"] is None:
            if ultima := self.n.costume(cad, a["codigo"]):
                d["costume"] = {"quantidade": ultima[0], "medida": ultima[1], "texto": quantidade_texto(*ultima, medir(a, *ultima)["base"], a["unidade"])}
            return {**d, "falta": "quantidade", "pergunta": f'Quanto de {a["nome"]}?'}
        if d["medida"] is None:
            return {**d, "falta": "medida", "pergunta": f'Quanto pesa 1 {i["pediu"] or "unidade"} de {a["nome"]}?'}
        try:
            d["valores"] = {**medir(a, d["quantidade"], d["medida"]), "minimos": a["minimos"]}
        except ErroRegra as e:
            return {**d, "falta": "quantidade", "pergunta": str(e)}
        d["quanto"] = quantidade_texto(d["quantidade"], d["medida"], d["valores"]["base"], a["unidade"])
        if not i["certa"]:
            d["pergunta"] = f'Confira: "{i["termo"]}" é {a["nome"]}?'
        return d

    def do_dia(self, dia: date) -> dict:
        """As fichas do dia e quantas esperam em outros dias, para nenhuma ficar esquecida."""
        with self.db.leitura() as c:
            cad = self.n._cadastro()
            fichas = [self._vista(cad, r) for r in c.execute("SELECT * FROM fichas WHERE data = ? AND estado != 'excluida' ORDER BY id", (dia.isoformat(),))]
            outros = [dict(r) for r in c.execute("SELECT data, COUNT(*) AS fichas FROM fichas WHERE estado = 'aguardando' AND data != ? GROUP BY data ORDER BY data", (dia.isoformat(),))]
        return {"fichas": fichas, "esperando": outros}

    def calendario(self) -> dict:
        """Ontem, hoje e os cinco dias seguintes: cada ficha com a cor dela e, em verde, o que foi anotado sem ficha."""
        hoje = self.n.hoje()
        dias = [(hoje + timedelta(days=k)).isoformat() for k in range(-1, 6)]
        with self.db.leitura() as c:
            cad, cartoes = self.n._cadastro(), []
            foto = lambda codigo: cad.fotos.get(codigo)
            for r in c.execute("SELECT * FROM fichas WHERE estado = 'aguardando' AND data BETWEEN ? AND ? ORDER BY id", (dias[0], dias[-1])):
                v = self._vista(cad, r)
                cartoes.append({**{k: v[k] for k in ("id", "data", "refeicao", "nome", "cor", "pronta", "faltando")}, "itens": [
                    {"codigo": i["codigo"], "nome": i["alimento"]["nome"] if i["alimento"] else i["termo"], "quanto": i["quanto"] or i["pergunta"], "foto": foto(i["codigo"])} for i in v["itens"]]})
            nomes, grupos = {r["id"]: r["nome"] for r in c.execute("SELECT id, nome FROM fichas")}, {}
            for r in c.execute("SELECT * FROM registros WHERE data BETWEEN ? AND ? ORDER BY id", (dias[0], dias[-1])):
                x = self.n._entrada(r)
                grupos.setdefault((x["data"], x["refeicao"], x["ficha"]), []).append({"codigo": x["codigo"], "nome": x["nome"], "quanto": x["texto"], "foto": foto(x["codigo"])})
            for (data, refeicao, fid), itens in grupos.items():
                cartoes.append({"id": fid, "data": data, "refeicao": refeicao, "nome": nomes.get(fid) or nome_simples([i["nome"] for i in itens]), "cor": "verde", "pronta": True, "faltando": [], "itens": itens})
        cartoes.sort(key=lambda x: TIPOS.index(x["refeicao"]))
        return {"hoje": hoje.isoformat(), "dias": [{"data": d, "fichas": [x for x in cartoes if x["data"] == d]} for d in dias]}

    # --- mudar enquanto espera ------------------------------------------------------
    def _aberta(self, c, fid: int):
        r = self._linha(c, fid)
        if r["estado"] != "aguardando":
            raise ErroRegra("Essa ficha já foi confirmada. Reabra antes de mudar." if r["estado"] == "aprovada" else "Essa ficha foi excluída.", 409)
        return r

    @staticmethod
    def _salvar(c, fid: int, itens: list[dict]) -> None:
        c.execute("UPDATE fichas SET itens = ? WHERE id = ?", (json.dumps(itens, ensure_ascii=False), fid))

    def mudar(self, fid: int, mudancas: dict) -> dict:
        with self.db.escrita() as c:
            r = {**dict(self._aberta(c, fid)), **mudancas}
            nome = limpar(r["nome"])[:NOME_MAXIMO]
            if not nome:
                raise ErroRegra("A ficha precisa de um nome.")
            c.execute("UPDATE fichas SET nome = ?, refeicao = ?, data = ? WHERE id = ?", (nome, r["refeicao"], self.n._dia(r["data"], futuro=True).isoformat(), fid))
        return self.ver(fid)

    def mudar_item(self, fid: int, k: int, mudancas: dict) -> dict:
        with self.db.escrita() as c:
            itens, cad = json.loads(self._aberta(c, fid)["itens"]), self.n._cadastro()
            i = next((i for i in itens if i["n"] == k), None)
            if not i:
                raise ErroRegra("Esse item não está mais na ficha.", 404)
            novo = dict(i)
            if (codigo := mudancas.get("codigo")) and codigo != i["codigo"]:
                cad.item(codigo)
                novo = {**self._ligar(cad, novo, codigo, True), "outros": [x for x in dict.fromkeys([i["codigo"], *i["outros"]]) if x and x != codigo], "trocado": True}
            elif codigo:
                novo["certa"] = True
            if "quantidade" in mudancas:
                novo["quantidade"] = mudancas["quantidade"]
            if medida := mudancas.get("medida"):
                if medida not in [m["nome"] for m in cad.medidas(novo["codigo"] or "")]:
                    raise ErroRegra("Esse alimento não tem essa medida.")
                novo |= {"medida": medida, "nota": ""}
            self._salvar(c, fid, [novo if x is i else x for x in itens])
        return self.ver(fid)

    def juntar(self, fid: int, codigo: str) -> dict:
        """Mais um alimento na ficha; a quantidade é escolhida em seguida."""
        with self.db.escrita() as c:
            itens, cad = json.loads(self._aberta(c, fid)["itens"]), self.n._cadastro()
            nome = cad.item(codigo)["nome"]
            i = {"n": max((x["n"] for x in itens), default=0) + 1, "texto": nome, "termo": nome, "outros": [], "quantidade": None, "pediu": None, "medida": None, "juntado": True}
            self._salvar(c, fid, [*itens, self._ligar(cad, i, codigo, True)])
        return self.ver(fid)

    def tirar(self, fid: int, k: int) -> dict:
        with self.db.escrita() as c:
            itens = json.loads(self._aberta(c, fid)["itens"])
            ficam = [i for i in itens if i["n"] != k]
            if not ficam:
                raise ErroRegra("É o único alimento da ficha. Para desistir dela, use Excluir.")
            self._salvar(c, fid, ficam)
        return self.ver(fid)

    def recarregar(self, fid: int) -> dict:
        """Procura de novo o que faltava. Se achar tudo, a ficha volta a esperar a confirmação; se não, continua vermelha."""
        with self.db.escrita() as c:
            itens, cad = json.loads(self._aberta(c, fid)["itens"]), self.n._cadastro()
            novos = []
            for i in itens:
                if i["codigo"] and cad.tem(i["codigo"]):
                    novos.append(i)
                    continue
                achado = self._achar(cad, i)
                novos.append(self._ligar(cad, i, achado["codigo"], achado["certeza"] != "duvidosa") if achado else {**i, "codigo": None})
            self._salvar(c, fid, novos)
        return self.ver(fid)

    def _achar(self, cad: Cadastro, i: dict) -> dict | None:
        """O mesmo nome sempre serve. Um parecido, só se foi cadastrado depois de a ficha ficar vermelha."""
        primeira = next((p for p in palavras(i["termo"]) if p not in NEUTRAS), "").replace("sem_", "sem ")
        for a in self._busca(cad, i["termo"]):
            novo = a["codigo"] not in i["recusados"] and a["codigo"].startswith(("meu:", "receita:"))
            if a["certeza"] == "certa" or novo and (a["certeza"] == "provável" or primeira not in a["sobra"]):
                return a
        return None

    # --- decidir ----------------------------------------------------------------------
    def aprovar(self, fid: int, origem: str = "navegador") -> dict:
        """Só aqui a refeição entra no registro, com os valores de agora."""
        with self.db.escrita() as c:
            r, cad = self._aberta(c, fid), self.n._cadastro()
            v = self._vista(cad, r)
            if v["faltando"]:
                raise ErroRegra(f'Falta cadastrar: {_juntar(v["faltando"])}. Cadastre e recarregue a ficha, ou tire da ficha.', 409)
            if pendente := next((i for i in v["itens"] if i["falta"]), None):
                raise ErroRegra(pendente["pergunta"], 409)
            dia, ids = date.fromisoformat(r["data"]), []
            if dia > self.n.hoje():
                raise ErroRegra("Esse dia ainda não chegou. Confirme quando comer, ou mude o dia da ficha.", 409)
            for i, guardado in zip(v["itens"], json.loads(r["itens"])):
                ids.append(self.n._gravar(c, dia, r["refeicao"], i["alimento"], i["quantidade"], i["medida"], r["origem"], fid))
                if guardado.get("trocado"):  # a pessoa corrigiu: da próxima vez a mesma palavra já traz este
                    self.n._aprender(c, cad, i["termo"], i["codigo"])
            c.execute("UPDATE fichas SET estado = 'aprovada', aprovada_em = ? WHERE id = ?", (agora(), fid))
            self.n.p._registrar(c, origem, "ficha", f"Confirmou uma ficha com {len(ids)} item(ns) em {dia:%d/%m/%Y}")
            return {**self.n._resumo(c, dia, ids), "ficha": self.ver(fid)}

    def reabrir(self, fid: int, origem: str = "navegador") -> dict:
        """Volta a esperar e sai da conta. O que foi corrigido depois de confirmada fica na ficha. Também desfaz a exclusão."""
        with self.db.escrita() as c:
            r = self._linha(c, fid)
            if r["estado"] == "aguardando":
                return self.ver(fid)
            if r["estado"] == "aprovada":
                linhas, antes = c.execute("SELECT * FROM registros WHERE ficha = ? ORDER BY id", (fid,)).fetchall(), json.loads(r["itens"])
                itens = []
                for k, x in enumerate(linhas, 1):
                    i = next((i for i in antes if i["codigo"] == x["codigo"]), None)
                    if i:
                        antes.remove(i)
                    itens.append({**self._anotado(x, i), "n": k})
                self._salvar(c, fid, itens)
                c.execute("DELETE FROM registros WHERE ficha = ?", (fid,))
            c.execute("UPDATE fichas SET estado = 'aguardando', aprovada_em = NULL WHERE id = ?", (fid,))
            self.n.p._registrar(c, origem, "ficha", "Reabriu uma ficha")
        return self.ver(fid)

    def excluir(self, fid: int, origem: str = "navegador") -> dict:
        """Só a que ainda espera. Fica guardada como excluída: dá para desfazer, e o agente aprende que errou."""
        with self.db.escrita() as c:
            self._aberta(c, fid)
            c.execute("UPDATE fichas SET estado = 'excluida' WHERE id = ?", (fid,))
            self.n.p._registrar(c, origem, "ficha", "Excluiu uma ficha")
        return {"excluida": fid}

    # --- o que ficou certo --------------------------------------------------------------
    def da_leitura(self, c, interpretacao: int) -> list[dict]:
        """Como as fichas de uma leitura terminaram, no formato da resposta do agente. Vale o registro, que pode ter sido corrigido depois."""
        saida = []
        for r in c.execute("SELECT * FROM fichas WHERE interpretacao = ? ORDER BY id", (interpretacao,)).fetchall():
            antes, itens = json.loads(r["itens"]), []
            for x in c.execute("SELECT * FROM registros WHERE ficha = ? ORDER BY id", (r["id"],)).fetchall():
                i = next((i for i in antes if i["codigo"] == x["codigo"]), None)
                if i:
                    antes.remove(i)
                itens.append({"trecho": i["texto"] if i and not i.get("juntado") else "", "alimento": i["termo"] if i else x["nome"], "codigo": x["codigo"], "certeza": "certa", "outros": [],
                              "quantidade": x["quantidade"], "medida": x["medida"], "medida_dita": i["pediu"] if i else None})
            saida.append({**{k: r[k] for k in ("id", "estado", "refeicao", "nome")}, "itens": itens})
        return saida
