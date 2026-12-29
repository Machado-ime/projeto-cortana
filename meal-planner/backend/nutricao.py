"""Registro do que foi comido e alimentos.

Desde 29/12/2026 a tela e a Cortana não mostram nutrientes nem metas, a pedido do Fernando. As contas e os valores
guardados continuam aqui, para dar para voltar atrás: valor que falta aparece como falta, nunca como zero."""
import json
from datetime import date, datetime, time, timedelta

from . import unidades
from .alimentos import NUTRIENTES, TABELA, Busca, raizes
from .banco import ErroRegra, agora
from .frase import ABSOLUTAS, Leitor
from .servico import A_GOSTO, TIPOS, Planner, qtd_texto
from .unidades import arredondar, limpar, n_texto, normalizar, para_base

ROTULOS = {"kcal": "calorias", "proteina": "proteína", "gordura": "gordura", "carboidrato": "carboidrato", "fibra": "fibra"}
FONTES = {"taco": "TACO, 4ª edição (NEPA/UNICAMP)", "ibge": "IBGE, POF 2008-2009"}
# Até que hora vale cada refeição quando a pessoa não diz qual foi.
HORARIOS = [(time(4), "ceia"), (time(10), "café da manhã"), (time(11, 30), "colação"), (time(15), "almoço"), (time(18, 30), "lanche"), (time(21, 30), "jantar")]
VIRADA = time(4)  # até esta hora, o registro ainda é do dia anterior: a ceia da meia-noite e meia fecha o dia
FOTO_MAXIMA = 800_000  # bytes; a tela reduz a foto antes de enviar
TIPOS_DE_FOTO = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG\r\n\x1a\n": "image/png"}
LIMITE = {"g": 10_000, "ml": 10_000, "un": 200, "porção": 50}
DIAS_DE_USO = 90
# Sem dado na tabela e em quantidade que quase não conta: a receita avisa que não somou, mas não fica incompleta por isso.
TEMPEROS = set("louro canela cominho paprica colorau urucum acafrao curcuma curry moscada cravo alecrim tomilho salvia hortela oregano erva pimenta vinagre bicarbonato baunilha "
               "adocante cheiro".split())
_DE_TEMPERO = set("noz fina seca reino calabresa vermelha branca preta maca vinho tinto branco arroz balsamico sodio essencia extrato verde doce picante defumada po folha rama grao de do da em a".split())


def _plural(medida: str) -> str:
    """"colher de sopa" vira "colheres de sopa"."""
    antes, *depois = medida.split(" de ", 1)
    ps = [p if p.endswith("s") else p[:-2] + "ões" if p.endswith("ão") else p[:-1] + "ns" if p.endswith("m") else p + "es" if p[-1] in "rz" else p + "s"
          for p in antes.split()]
    return " de ".join([" ".join(ps), *depois])


def quantidade_texto(q: float, medida: str, base: float, un: str) -> str:
    n = f"{round(q, 2):g}".replace(".", ",")
    if medida in ABSOLUTAS:
        return f"{n} {medida}"
    return f"{n} {medida if q < 2 else _plural(medida)}" + ("" if un in ("un", "porção") else f" ({n_texto(base)} {un})")


def medir(a: dict, quantidade: float, medida: str) -> dict:
    """Quantidade na unidade do alimento e os nutrientes dela."""
    fator = next((m["quantidade"] for m in a["medidas"] if m["nome"] == medida), None)
    if fator is None:
        raise ErroRegra(f'Não sei quanto pesa 1 {medida} de {a["nome"]}. Use: {", ".join(m["nome"] for m in a["medidas"])}.')
    base = quantidade * fator
    if base > LIMITE[a["unidade"]]:
        raise ErroRegra(f'{n_texto(base)} {a["unidade"]} de {a["nome"]} é demais para uma anotação. Confira a quantidade.')
    return {"base": round(base, 3), "unidade": a["unidade"], **{n: None if a[n] is None else round(a[n] * base / a["base"], 3) for n in NUTRIENTES}}


def somar(itens: list[dict]) -> dict:
    """Total de cada nutriente. "faltam" diz quantos itens não têm o valor: aí o total é "pelo menos" isso."""
    return {**{n: round(sum(i[n] or 0 for i in itens), 1) for n in NUTRIENTES},
            "faltam": {n: k for n in NUTRIENTES if (k := sum(i[n] is None or n in i.get("minimos", ()) for i in itens))}}


def comparar(total: dict, metas: list[dict]) -> list[dict]:
    """Diz em palavras quanto falta, quanto resta ou quanto passou de cada meta."""
    saida = []
    for m in metas:
        v, un = total[m["nutriente"]], "kcal" if m["nutriente"] == "kcal" else "g"
        ate = "até " if m["nutriente"] in total["faltam"] else ""
        visto = arredondar(v)  # 40,5 aparece como 41: para 120, faltam 79
        if m["maximo"] is not None and v > m["maximo"]:
            situacao, texto = "passou", f'passou {n_texto(visto - m["maximo"] if visto > m["maximo"] else v - m["maximo"])} {un}'
        elif m["minimo"] is not None and v < m["minimo"]:
            situacao, texto = "falta", f'faltam {ate}{n_texto(m["minimo"] - visto if visto < m["minimo"] else m["minimo"] - v)} {un}'
        else:
            situacao, texto = "dentro", "meta batida" if m["maximo"] is None else f'restam {ate}{n_texto(max(0, m["maximo"] - visto))} {un}'
        saida.append({"nutriente": m["nutriente"], "minimo": m["minimo"], "maximo": m["maximo"], "valor": v, "situacao": situacao, "texto": texto})
    return saida


class Cadastro:
    """Tudo o que pode ser anotado: a tabela, os seus alimentos e as suas receitas. É lido de novo a cada pedido."""

    def __init__(self, c, hoje: date, prontas: dict):
        self.alimentos = {f'meu:{r["id"]}': dict(r) for r in c.execute("SELECT * FROM alimentos")}
        self.receitas = {f'receita:{r["id"]}': dict(r) for r in c.execute("SELECT id, nome, porcoes, ingredientes, arquivada, rende_g FROM receitas")}
        self.suas: dict[str, dict[str, float]] = {}
        for r in c.execute("SELECT codigo, nome, quantidade FROM medidas ORDER BY rowid"):
            self.suas.setdefault(r["codigo"], {})[r["nome"]] = r["quantidade"]
        self.favoritos = {r[0] for r in c.execute("SELECT codigo FROM favoritos")}
        self.basicos = {r[0] for r in c.execute("SELECT codigo FROM basicos")}
        self.fotos = {r[0]: r[1] for r in c.execute("SELECT codigo, mudou_em FROM fotos")}
        self.apelidos = {r[0]: r[1] for r in c.execute("SELECT chave, codigo FROM apelidos")}
        self.usos = {r[0]: r[1] for r in c.execute("SELECT codigo, COUNT(*) FROM registros WHERE data >= ? GROUP BY codigo",
                                                   ((hoje - timedelta(days=DIAS_DE_USO)).isoformat(),))}
        self._prontas, self._medidas = prontas, {}

    def busca(self, receita: bool = False) -> Busca:
        """A mesma busca serve enquanto nada seu mudar."""
        seus = [(c, n) for c, a in self.alimentos.items() if not a["arquivado"] for n in dict.fromkeys((a["nome"], f'{a["nome"]} {a["marca"]}'.strip()))]
        seus += [(c, r["nome"]) for c, r in self.receitas.items() if not r["arquivada"]]
        pesos = {}
        if not receita:  # o que você come mais sobe um pouco, sem passar na frente do nome exato
            pesos = {c: min(0.1, 0.02 * n) for c, n in self.usos.items()}
            for c in (*self.favoritos, *self.alimentos):
                pesos[c] = pesos.get(c, 0) + 0.04
        marca = (sorted(seus), sorted(pesos.items()), sorted(self.apelidos.items()))
        if self._prontas.get(receita, (None,))[0] != marca:
            self._prontas[receita] = marca, Busca(seus, pesos, self.apelidos)
        return self._prontas[receita][1]

    def leitor(self) -> Leitor:
        return Leitor(self.busca(), self.medidas, {m for ms in self.suas.values() for m in ms})

    def medidas(self, codigo: str) -> list[dict]:
        """A mais usada primeiro: as suas, as da tabela e, no fim, g e ml."""
        if codigo not in self._medidas:
            suas, outras = self.suas.get(codigo, {}), {}
            if a := TABELA.get(codigo):
                outras = {**a.get("medidas", {}), **({"ml": a["ml"]} if a.get("ml") else {}), "g": 1}
            elif a := self.alimentos.get(codigo):
                outras = {"unidade": 1} if a["unidade"] == "un" else {**({"porção": a["base"]} if a["base"] != 100 else {}), a["unidade"]: 1}
            elif a := self.receitas.get(codigo):
                outras = {"porção": 1, **({"g": a["porcoes"] / a["rende_g"]} if a["rende_g"] else {})}
            self._medidas[codigo] = [{"nome": n, "quantidade": q, "sua": True} for n, q in suas.items()] + [
                {"nome": n, "quantidade": q} for n, q in outras.items() if n not in suas]
        return self._medidas[codigo]

    def item(self, codigo: str) -> dict:
        """O alimento com os nutrientes da quantidade "base"."""
        d = {"codigo": codigo, "marca": "", "obs": "", "arquivado": False, "minimos": [], "fonte": "", "referencia": ""}
        if a := TABELA.get(codigo):
            tabela = FONTES.get(codigo.split(":")[0])
            d.update({n: a.get(n) for n in NUTRIENTES}, nome=a["nome"], tipo="tabela", grupo=a["grupo"], base=100, unidade="ml" if a.get("ml") == 1 else "g",
                     fonte=f'{tabela}: {a["fonte"]}' if tabela else a["fonte"], referencia=a.get("referencia", ""))
        elif a := self.alimentos.get(codigo):
            d.update({n: a[n] for n in ("nome", "marca", "base", "unidade", "obs", *NUTRIENTES)}, tipo="seu", grupo="Seus alimentos",
                     arquivado=bool(a["arquivado"]), fonte="Cadastrado por você")
        elif a := self.receitas.get(codigo):
            r = self.receita(codigo)
            d.update({n: r["por_porcao"][n] for n in NUTRIENTES}, nome=a["nome"], tipo="receita", grupo="Suas receitas", base=1, unidade="porção",
                     arquivado=bool(a["arquivada"]), minimos=list(r["por_porcao"]["faltam"]), fonte="Soma dos ingredientes da sua receita")
        else:
            raise ErroRegra("Alimento não encontrado.", 404)
        return {**d, "medidas": self.medidas(codigo), "favorito": codigo in self.favoritos, "basico": codigo in self.basicos, "foto": self.fotos.get(codigo)}

    def tem(self, codigo: str) -> bool:
        return codigo in TABELA or codigo in self.alimentos or codigo in self.receitas

    # --- receitas ------------------------------------------------------------
    def receita(self, codigo: str) -> dict:
        """Nutrientes da receita. Ingrediente sem valor aparece com o motivo e deixa o total como "pelo menos"."""
        r = self.receitas[codigo]
        linhas = [self._ingrediente(i) for i in json.loads(r["ingredientes"])]
        contam = [i for i in linhas if not i["tempero"]]
        total = somar(contam)
        porcao = {**total, **{n: None if all(i[n] is None for i in contam) else round(sum(i[n] or 0 for i in contam) / r["porcoes"], 2) for n in NUTRIENTES}}
        return {"codigo": codigo, "nome": r["nome"], "porcoes": r["porcoes"], "rende_g": r["rende_g"], "ingredientes": linhas, "total": total, "por_porcao": porcao}

    def _ingrediente(self, i: dict) -> dict:
        achados = self.busca(True).buscar(i["nome"], 1, receita=True)
        d = {"nome": i["nome"], "texto": A_GOSTO if i["quantidade"] is None else qtd_texto(i["quantidade"], i["unidade"]), "codigo": None, "alimento": None, "base": None, "unidade": None,
             "problema": None, "nota": "", "medida": None, "tempero": False, "escolhido": bool(i.get("codigo")), **dict.fromkeys(NUTRIENTES)}
        if i.get("codigo"):  # escolhido na lista de alimentos: não há nome para interpretar
            d["texto"] = quantidade_texto(i["vezes"], i["medida"], i["quantidade"], i["unidade"])
            a = self.item(i["codigo"]) if self.tem(i["codigo"]) else None
            if not a or a["unidade"] != i["unidade"]:
                return {**d, "problema": "a unidade deste alimento mudou, escolha de novo" if a else "este alimento não existe mais"}
            return {**d, "codigo": a["codigo"], "alimento": a["nome"], "unidade": a["unidade"], "base": i["quantidade"],
                    **{n: None if a[n] is None else a[n] * i["quantidade"] / a["base"] for n in NUTRIENTES}}
        ps = set(normalizar(i["nome"]).split())
        d["tempero"] = bool(ps & TEMPEROS) and ps <= TEMPEROS | _DE_TEMPERO and not (achados and achados[0]["certeza"] == "certa")
        if d["tempero"] or not achados or achados[0]["certeza"] == "duvidosa":
            d["problema"] = "tempero, não contado" if d["tempero"] else "não reconheci este ingrediente"
            return d
        a = self.item(achados[0]["codigo"])
        d.update(codigo=a["codigo"], alimento=a["nome"], unidade=a["unidade"])
        if all(a[n] == 0 for n in NUTRIENTES):  # água e sal: a medida não importa
            return {**d, **dict.fromkeys(NUTRIENTES, 0.0)}
        if i["quantidade"] is None:
            return {**d, "problema": "sem quantidade na receita"}
        fator, emprestado = self._fator(a["codigo"], i["nome"], i["unidade"])
        if fator is None:
            d["medida"] = "unidade" if i["unidade"] == "un" else i["unidade"]
            d["problema"] = f'não sei quanto pesa 1 {d["medida"]}'
            return d
        d["base"] = round(i["quantidade"] * fator, 1)
        if emprestado:
            d["nota"] = f"peso de 1 unidade de {emprestado}"
        return {**d, **{n: None if a[n] is None else a[n] * d["base"] / a["base"] for n in NUTRIENTES}}

    def _fator(self, codigo: str, nome: str, un: str) -> tuple[float | None, str]:
        """Quanto vale 1 da unidade da receita, na unidade do alimento. Colher e xícara de receita são de medida: 15, 5 e 240 ml."""
        tem = {m["nome"]: m["quantidade"] for m in self.medidas(codigo)}
        vezes, dim = para_base(1, un)
        if dim in ("massa", "volume") and (exata := tem.get(unidades.BASE[dim])):
            return vezes * exata, ""
        medida = "unidade" if un == "un" else un
        if medida in tem:
            return tem[medida], ""
        if dim == "volume":  # pela medida caseira que houver: 1 xícara são 16 colheres de sopa
            for caseira in ("colher de sopa", "xícara", "colher de chá"):
                if caseira in tem:
                    return tem[caseira] * vezes / para_base(1, caseira)[0], ""
        elif dim != "massa":  # "2 un batata": a crua não tem peso por unidade, a cozida tem
            for outro in self.busca().buscar(nome, 4):
                if outro["certeza"] != "duvidosa" and not outro["codigo"].startswith("receita:"):
                    q = next((m["quantidade"] for m in self.medidas(outro["codigo"]) if m["nome"] == medida), None)
                    if q:
                        return q, self.item(outro["codigo"])["nome"].lower()
        return None, ""


class Nutricao:
    def __init__(self, planner: Planner, relogio=datetime.now):
        self.p, self.db, self.relogio = planner, planner.db, relogio
        self._prontas: dict = {}
        self.fichas = None  # quem cria as fichas se apresenta aqui (fichas.py)

    def hoje(self) -> date:
        """O dia do registro, que vira às 4h. O planejamento e a despensa seguem o calendário."""
        return self.p.hoje() - timedelta(days=self.relogio().time() < VIRADA)

    def _cadastro(self) -> Cadastro:
        with self.db.leitura() as c:
            return Cadastro(c, self.hoje(), self._prontas)

    def _dia(self, valor: str | None, futuro: bool = False) -> date:
        """futuro: as fichas podem ser de um dia que ainda vem; o que foi comido, não."""
        try:
            dia = date.fromisoformat(valor) if valor else self.hoje()
        except ValueError:
            raise ErroRegra("Data inválida. Use o formato AAAA-MM-DD.") from None
        if futuro:
            return dia
        if dia > self.p.hoje():
            raise ErroRegra("Esse dia ainda não chegou. O registro é do que você já comeu; para o que vai comer, use o planejamento.")
        return min(dia, self.hoje())  # antes das 4h, a data do calendário ainda é o dia anterior

    def refeicao_agora(self) -> str:
        h = self.relogio().time()
        return next((r for ate, r in HORARIOS if h < ate), "ceia")

    # --- ler o que foi escrito -------------------------------------------------
    def ler(self, texto: str, data: str | None = None, refeicao: str | None = None, completar: bool = False, escolhas: dict[str, str] | None = None, futuro: bool = False) -> dict:
        """Entende a frase sem gravar nada. Cada item diz o que ficou em dúvida. escolhas: o alimento que a pessoa apontou para cada termo."""
        cad = self._cadastro()
        cad.apelidos |= {"registro " + " ".join(raizes(t)): c for t, c in (escolhas or {}).items()}
        lido = cad.leitor().ler(texto, completar)
        dia = self._dia(data, futuro) if lido["dia"] is None else self.hoje() + timedelta(days=lido["dia"])
        # "o mesmo de ontem no almoço e 1 banana": sem outra refeição dita, a banana também é do almoço
        dita = next((r for c in lido["copias"] if (r := c["refeicao"] or c["depois"])), None)
        sugerida = next((c["fonte"] for c in lido["copias"] if c["quando"] is not None and c["fonte"]), None)
        itens = [(i["ini"], self._linha(cad, i, i["refeicao"] or dita or refeicao or sugerida or self.refeicao_agora(), bool(i["refeicao"] or dita or not refeicao and sugerida))) for i in lido["itens"]]
        notas: list[str] = []
        tirados: set[str] = set()
        for c in lido["copias"]:
            novos, nota = self._copiar(cad, c, dia, refeicao, escolhas or {})
            for termo in c["sem"]:
                tira = set(raizes(termo))  # vazio em "sem o", ainda incompleto
                if fora := [x for x in novos if tira and x["duvida"] != "copia" and tira <= set(raizes(x["termo"]))]:
                    tirados.add(termo)
                    novos = [x for x in novos if x not in fora]
            itens += [(c["ini"], x) for x in novos]
            notas += [nota] if nota else []
        for c in lido["copias"]:
            for termo in c["sem"]:
                if termo not in tirados and any(x["copiado"] and x["duvida"] != "copia" for _, x in itens):
                    tirados.add(termo)
                    itens.append((c["ini"], {**self._pergunta(termo, itens[0][1]["refeicao"]), "pergunta": f'Não achei "{termo}" no que você quer repetir.'}))
        if lido["copias"] and not itens:
            itens.append((0, {**self._pergunta(texto, dita or refeicao or self.refeicao_agora()), "pergunta": "Tirando isso, não sobra nada para repetir."}))
        if lido["soltas"] and any(x["duvida"] != "copia" for _, x in itens):  # calar seria anotar só uma parte
            quais = " e ".join(lido["soltas"])
            itens.append((len(texto), {**self._pergunta(quais, itens[0][1]["refeicao"]), "pergunta": f"Faltou: {quais}. Escreva as refeições juntas, assim: o mesmo de ontem no almoço e no jantar."}))
        vistos: dict[str, int] = {}
        for _, x in itens:  # o mesmo alimento duas vezes: cada linha com o seu nome, para a tela não confundir as duas
            vistos[x["texto"]] = n = vistos.get(x["texto"], 0) + 1
            x["texto"] += f" ({n})" if n > 1 and x["copiado"] else ""
        return {"data": dia.isoformat(), "itens": [x for _, x in sorted(itens, key=lambda i: i[0])], "notas": notas}

    @staticmethod
    def _pergunta(texto: str, refeicao: str) -> dict:
        """Uma linha que não é alimento: só diz o que falta para copiar a refeição."""
        return {"texto": texto, "termo": texto, "refeicao": refeicao, "dita": True, "quantidade": None, "medida": None, "pediu": None, "costume": False, "trocou": False,
                "ignorou": [], "duvida": "copia", "pergunta": "", "opcoes": [], "copiado": True, "disse": True}

    def _copiar(self, cad: Cadastro, c: dict, dia: date, refeicao: str | None, escolhas: dict[str, str]) -> tuple[list[dict], str]:
        """"o mesmo de ontem no almoço": os itens daquela refeição, para conferir antes de gravar. Sem achar a refeição, pergunta."""
        fonte, depois = c["fonte"], c["depois"]
        dita = depois if fonte and depois else c["refeicao"] or depois
        sugerida = fonte if c["quando"] is not None else None
        para = dita or refeicao or sugerida or self.refeicao_agora()
        fonte = fonte or depois or para
        de = dia if c["quando"] is None else self.hoje() + timedelta(days=c["quando"])
        base = {**self._pergunta(c["texto"], para), "dita": bool(dita or not refeicao and sugerida)}
        if (de, fonte) == (dia, para):
            return [{**base, "texto": c["texto"], "pergunta": "O mesmo de que dia? Escreva, por exemplo: o mesmo de ontem no almoço."}], ""
        with self.db.leitura() as con:
            antes = con.execute("SELECT * FROM registros WHERE data = ? AND refeicao = ? ORDER BY id", (de.isoformat(), fonte)).fetchall()
        if not antes:
            return [{**base, "texto": c["texto"], "pergunta": f"Não há nada anotado para repetir: {fonte} de {de:%d/%m/%Y}."}], ""
        trocas, linhas = {" ".join(raizes(t)): codigo for t, codigo in escolhas.items()}, []
        for r in antes:
            termo = r["nome"][:120]
            codigo = trocas.get(" ".join(raizes(termo)), r["codigo"])
            x = {**base, "texto": termo, "termo": termo, "quantidade": r["quantidade"], "medida": r["medida"], "pediu": r["medida"], "duvida": None}
            if not cad.tem(codigo):
                linhas.append({**x, "duvida": "alimento", "pergunta": f'Não achei mais "{termo}" nos seus alimentos.'})
                continue
            a = {**cad.item(codigo), "certeza": "certa"}
            if not any(m["nome"] == r["medida"] for m in a["medidas"]):
                x.update(medida=None, duvida="medida", pergunta=f'Quanto pesa 1 {r["medida"]} de {a["nome"]}?')
            linhas.append({**x, "opcoes": [a]})
        return linhas, f'"{c["texto"]}" repete: {fonte} de {de:%d/%m/%Y}.'

    def _linha(self, cad: Cadastro, i: dict, refeicao: str, dita: bool) -> dict:
        opcoes = [{**cad.item(a["codigo"]), "certeza": a["certeza"]} for a in i["achados"][:6]]
        d = {"texto": i["texto"], "termo": i["termo"], "refeicao": refeicao, "dita": dita, "copiado": False, "quantidade": i["quantidade"], "medida": i["medida"], "pediu": i["pediu"],
             "costume": False, "trocou": i["trocou"], "disse": i["quantidade"] is not None, "ignorou": i["achados"][0]["sobra"] if opcoes else [], "duvida": None, "pergunta": "", "opcoes": opcoes}
        if not opcoes:
            return {**d, "duvida": "alimento", "pergunta": f'Não achei "{i["termo"]}" na tabela nem nos seus alimentos.'}
        a = opcoes[0]
        if d["quantidade"] is None:
            ultima = self.costume(cad, a["codigo"])
            q, medida = ultima or ((1, d["medida"]) if d["medida"] else (100, a["medidas"][0]["nome"]))
            foi = f' Da última vez foi {quantidade_texto(q, medida, medir(a, q, medida)["base"], a["unidade"])}.' if ultima else ""
            nome = a["nome"] if set(raizes(i["termo"])) <= set(raizes(a["nome"])) else f'"{i["termo"]}"'
            conta = "" if nome == a["nome"] else f' Conta como {a["nome"]}.'
            d.update(quantidade=q, medida=medida, costume=bool(ultima), duvida="quantidade", pergunta=f"Quanto de {nome}?{conta}{foi}")
        elif d["medida"] is None:
            d.update(duvida="medida", pergunta=f'Quanto pesa 1 {i["pediu"] or "unidade"} de {a["nome"]}?')
        if a["certeza"] == "duvidosa":
            d.update(duvida="alimento", pergunta=f'"{i["termo"]}" é {a["nome"]}?')
        return d

    def costume(self, cad: Cadastro, codigo: str) -> tuple[float, str] | None:
        """A quantidade da última vez."""
        with self.db.leitura() as c:
            r = c.execute("SELECT quantidade, medida FROM registros WHERE codigo = ? ORDER BY data DESC, id DESC LIMIT 1", (codigo,)).fetchone()
        return (r["quantidade"], r["medida"]) if r and any(m["nome"] == r["medida"] for m in cad.medidas(codigo)) else None

    # --- registro ----------------------------------------------------------------
    def _entrada(self, r) -> dict:
        d = {k: r[k] for k in ("id", "data", "refeicao", "codigo", "nome", "quantidade", "medida", "base", "unidade", "ficha", *NUTRIENTES)}
        return {**d, "minimos": r["minimos"].split(), "texto": quantidade_texto(d["quantidade"], d["medida"], d["base"], d["unidade"])}

    def _gravar(self, c, dia: date, refeicao: str, a: dict, quantidade: float, medida: str, origem: str, ficha: int | None = None) -> int:
        v = medir(a, quantidade, medida)
        nome = f'{a["nome"]} ({a["marca"]})' if a["marca"] else a["nome"]
        campos = {"data": dia.isoformat(), "refeicao": refeicao, "codigo": a["codigo"], "nome": nome, "quantidade": quantidade, "medida": medida, **v,
                  "minimos": " ".join(a["minimos"]), "criado_em": agora(), "origem": origem, "ficha": ficha}
        return c.execute(f"INSERT INTO registros ({','.join(campos)}) VALUES ({','.join('?' * len(campos))})", tuple(campos.values())).lastrowid

    def _resumo(self, c, dia: date, ids: list[int]) -> dict:
        """O que mudou e como ficou o dia: serve para a tela e para a Cortana contar."""
        x = self.dia(dia.isoformat())
        return {"data": x["data"], "hoje": x["hoje"], "itens": [i for r in x["refeicoes"] for i in r["itens"] if i["id"] in ids], "total_do_dia": x["total"], "metas": x["metas"]}

    def registrar(self, data: str | None, itens: list[dict], origem: str = "navegador") -> dict:
        """Cada item: codigo, quantidade, medida, refeicao e, se a pessoa trocou o alimento sugerido, o termo que ela escreveu."""
        dia = self._dia(data)
        with self.db.escrita() as c:
            cad, ids = self._cadastro(), []
            for i in itens:
                a = cad.item(i["codigo"])
                ids.append(self._gravar(c, dia, i.get("refeicao") or self.refeicao_agora(), a, i["quantidade"], i["medida"], origem))
                if i.get("termo"):
                    self._aprender(c, cad, i["termo"], i["codigo"])
            r = self._resumo(c, dia, ids)
            self.p._registrar(c, origem, "registro", f"Anotou {len(ids)} item(ns) em {dia:%d/%m/%Y}")
            return r

    def _aprender(self, c, cad: Cadastro, termo: str, codigo: str) -> None:
        """Da próxima vez, a mesma palavra já traz o alimento escolhido. O que era certo só muda quando a troca vira costume."""
        chave = "registro " + " ".join(raizes(termo))
        antes = cad.busca().buscar(termo, 1)
        if antes and antes[0]["certeza"] == "certa" and (antes[0]["codigo"] == codigo or chave not in cad.apelidos and cad.usos.get(codigo, 0) < 2):
            return
        self._apelidar(c, chave, codigo)

    def _apelidar(self, c, chave: str, codigo: str) -> None:
        c.execute("INSERT INTO apelidos (chave, codigo, desde) VALUES (?,?,?) ON CONFLICT (chave) DO UPDATE SET codigo = excluded.codigo, desde = excluded.desde",
                  (chave, codigo, agora()))

    def _registro(self, c, rid: int):
        r = c.execute("SELECT * FROM registros WHERE id = ?", (rid,)).fetchone()
        if not r:
            raise ErroRegra("Esse item não está mais no registro.", 404)
        return r

    def mudar_registro(self, rid: int, mudancas: dict, origem: str = "navegador") -> dict:
        """Os valores acompanham a quantidade, na mesma proporção de quando foi anotado."""
        with self.db.escrita() as c:
            r = self._registro(c, rid)
            n = {**dict(r), **mudancas}
            dia = self._dia(n["data"])
            n["data"] = dia.isoformat()
            if (n["quantidade"], n["medida"]) != (r["quantidade"], r["medida"]):
                base = r["base"] * n["quantidade"] / r["quantidade"] if n["medida"] == r["medida"] else medir(self._cadastro().item(r["codigo"]), n["quantidade"], n["medida"])["base"]
                n.update({k: None if r[k] is None else round(r[k] * base / r["base"], 3) for k in NUTRIENTES}, base=round(base, 3))
                if n["base"] > LIMITE[r["unidade"]]:
                    raise ErroRegra(f'{n_texto(base)} {r["unidade"]} é demais para uma anotação. Confira a quantidade.')
            campos = ("data", "refeicao", "quantidade", "medida", "base", *NUTRIENTES)
            c.execute(f"UPDATE registros SET {','.join(k + '=?' for k in campos)} WHERE id = ?", (*(n[k] for k in campos), rid))
            self.p._registrar(c, origem, "registro", f"Corrigiu um item de {dia:%d/%m/%Y}")
            return self._resumo(c, dia, [rid])

    def remover_registro(self, rid: int, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            r = self._registro(c, rid)
            c.execute("DELETE FROM registros WHERE id = ?", (rid,))
            if r["ficha"] and not c.execute("SELECT 1 FROM registros WHERE ficha = ?", (r["ficha"],)).fetchone():
                c.execute("UPDATE fichas SET estado = 'excluida' WHERE id = ?", (r["ficha"],))  # saiu tudo: não sobra ficha verde vazia
            self.p._registrar(c, origem, "registro", f'Tirou um item de {date.fromisoformat(r["data"]):%d/%m/%Y}')
            return self._entrada(r)

    def repetir(self, de: str, refeicao: str, para: str | None = None, para_refeicao: str | None = None, origem: str = "navegador") -> dict:
        """Copia uma refeição de outro dia, com os valores de hoje de cada alimento."""
        dia = self._dia(para)
        with self.db.escrita() as c:
            cad, ids = self._cadastro(), []
            for r in c.execute("SELECT * FROM registros WHERE data = ? AND refeicao = ? ORDER BY id", (de, refeicao)).fetchall():
                a = cad.item(r["codigo"]) if cad.tem(r["codigo"]) else None
                if a and any(m["nome"] == r["medida"] for m in a["medidas"]):
                    ids.append(self._gravar(c, dia, para_refeicao or refeicao, a, r["quantidade"], r["medida"], origem))
                else:  # a medida não existe mais: vale o que foi anotado antes
                    campos = {**{k: r[k] for k in r.keys() if k != "id"}, "data": dia.isoformat(), "refeicao": para_refeicao or refeicao, "criado_em": agora(), "origem": origem, "ficha": None}
                    ids.append(c.execute(f"INSERT INTO registros ({','.join(campos)}) VALUES ({','.join('?' * len(campos))})", tuple(campos.values())).lastrowid)
            if not ids:
                raise ErroRegra("Não há nada anotado nessa refeição para repetir.", 404)
            self.p._registrar(c, origem, "registro", f"Repetiu {len(ids)} item(ns) em {dia:%d/%m/%Y}")
            return self._resumo(c, dia, ids)

    def dia(self, data: str | None = None, futuro: bool = False) -> dict:
        """O dia por refeição, com totais e metas, e a semana em volta dele."""
        dia = self._dia(data, futuro)
        inicio = self.p.inicio_da_semana(dia)
        with self.db.leitura() as c:
            itens = [self._entrada(r) for r in c.execute("SELECT * FROM registros WHERE data = ? ORDER BY id", (dia.isoformat(),))]
            semana = {r["data"]: dict(r) for r in c.execute("SELECT data, COUNT(*) AS itens, SUM(kcal) AS kcal, SUM(proteina) AS proteina, COUNT(*) - COUNT(kcal) + SUM(minimos LIKE '%kcal%') AS sem_kcal "
                      "FROM registros WHERE data BETWEEN ? AND ? GROUP BY data", (inicio.isoformat(), (inicio + timedelta(days=6)).isoformat()))}
            plano = self.plano_alimentar(dia.isoformat())
            refeicoes = []
            for t in TIPOS:
                seus = [i for i in itens if i["refeicao"] == t]
                r = {"refeicao": t, "itens": seus, "total": somar(seus), "metas": comparar(somar(seus), [m for m in plano["metas"] if m["refeicao"] == t]), "anterior": None}
                ultimo = None if seus else c.execute("SELECT MAX(data) FROM registros WHERE refeicao = ? AND data < ?", (t, dia.isoformat())).fetchone()[0]
                if ultimo:
                    antes = [self._entrada(x) for x in c.execute("SELECT * FROM registros WHERE refeicao = ? AND data = ? ORDER BY id", (t, ultimo))]
                    r["anterior"] = {"data": ultimo, "itens": [i["nome"] for i in antes], "total": somar(antes)}
                refeicoes.append(r)
        dias = [(inicio + timedelta(days=n)).isoformat() for n in range(7)]
        total = somar(itens)
        return {"data": dia.isoformat(), "hoje": self.hoje().isoformat(), "agora": self.refeicao_agora(), "refeicoes": refeicoes, "total": total, "itens": len(itens),
                "metas": comparar(total, [m for m in plano["metas"] if not m["refeicao"]]), "plano": {k: plano[k] for k in ("desde", "nome")},
                **(self.fichas.do_dia(dia) if self.fichas else {}),
                "semana": [{"data": d, "itens": 0, "kcal": None, "proteina": None, "sem_kcal": 0, **semana.get(d, {})} for d in dias]}

    def tudo(self) -> list[dict]:
        with self.db.leitura() as c:
            return [self._entrada(r) for r in c.execute("SELECT * FROM registros ORDER BY data, id")]

    def rapidos(self, refeicao: str, limite: int = 8) -> list[dict]:
        """O que você costuma comer nesta refeição e, depois, seus favoritos: um toque registra."""
        cad, vistos = self._cadastro(), {}
        desde = (self.hoje() - timedelta(days=DIAS_DE_USO)).isoformat()
        with self.db.leitura() as c:
            for r in c.execute("SELECT codigo, quantidade, medida FROM registros WHERE refeicao = ? AND data >= ? GROUP BY codigo, quantidade, medida "
                               "ORDER BY COUNT(*) DESC, MAX(data) DESC, MAX(id) DESC", (refeicao, desde)):
                vistos.setdefault(r["codigo"], (r["quantidade"], r["medida"]))
        for codigo in sorted(cad.favoritos - set(vistos)):
            primeira = cad.medidas(codigo)[0]["nome"] if cad.tem(codigo) else ""
            vistos[codigo] = self.costume(cad, codigo) or (100 if primeira in ABSOLUTAS else 1, primeira)
        saida = []
        for codigo, (q, medida) in vistos.items():
            if len(saida) < limite and cad.tem(codigo) and any(m["nome"] == medida for m in cad.medidas(codigo)):
                a = cad.item(codigo)
                if not a["arquivado"]:
                    v = medir(a, q, medida)
                    saida.append({"codigo": codigo, "nome": a["nome"], "quantidade": q, "medida": medida, "favorito": a["favorito"], "kcal": v["kcal"],
                                  "texto": quantidade_texto(q, medida, v["base"], v["unidade"])})
        return saida

    # --- alimentos -----------------------------------------------------------------
    def alimentos(self, busca: str = "", limite: int = 30) -> list[dict]:
        """Sem busca, os seus e os favoritos."""
        cad = self._cadastro()
        if limpar(busca):
            achados = cad.busca().buscar(busca, limite, completar=True)
            corte = 0.45 * achados[0]["pontos"] if achados else 0  # nada de lista cheia de parentes distantes
            return [{**cad.item(a["codigo"]), "certeza": a["certeza"]} for a in achados if a["pontos"] >= corte]
        seus = [c for c, a in cad.alimentos.items() if not a["arquivado"]]
        return sorted((cad.item(c) for c in {*seus, *cad.favoritos}), key=lambda a: (a["tipo"] != "seu", unidades.sem_acento(f'{a["nome"]} {a["marca"]}').lower(), a["codigo"]))

    def alimento(self, codigo: str) -> dict:
        a = self._cadastro().item(codigo)
        with self.db.leitura() as c:
            a["usos"] = c.execute("SELECT COUNT(*) FROM registros WHERE codigo = ?", (codigo,)).fetchone()[0]
        return a

    def salvar_alimento(self, dados: dict, aid: int | None = None, corrigir: bool = False, origem: str = "navegador") -> dict:
        """Alimento seu. Os valores do rótulo são opcionais. Com corrigir=True, o que já foi anotado com ele também muda."""
        with self.db.escrita() as c:
            atual = c.execute("SELECT * FROM alimentos WHERE id = ?", (aid,)).fetchone() if aid else None
            if aid and not atual:
                raise ErroRegra("Alimento não encontrado.", 404)
            d = {"marca": "", "obs": "", **dict.fromkeys(NUTRIENTES), **(dict(atual) if atual else {}), **dados}
            nome, marca = limpar(d["nome"]), limpar(d["marca"] or "")
            if not raizes(nome):
                raise ErroRegra("Dê um nome ao alimento.")
            chave = f"{normalizar(nome)}|{normalizar(marca)}"
            if c.execute("SELECT 1 FROM alimentos WHERE chave = ? AND arquivado = 0 AND id <> ?", (chave, aid or 0)).fetchone():
                raise ErroRegra(f'Você já tem "{nome}"{f" ({marca})" if marca else ""}. Edite o que existe ou ponha a marca para diferenciar.', 409)
            campos = {"nome": nome, "marca": marca, "chave": chave, "base": d["base"], "unidade": d["unidade"], **{n: d[n] for n in NUTRIENTES},
                      "obs": limpar(d["obs"] or ""), "atualizado_em": agora()}
            if atual:
                c.execute(f"UPDATE alimentos SET {','.join(k + '=?' for k in campos)} WHERE id = ?", (*campos.values(), aid))
            else:
                campos["criado_em"] = agora()
                aid = c.execute(f"INSERT INTO alimentos ({','.join(campos)}) VALUES ({','.join('?' * len(campos))})", tuple(campos.values())).lastrowid
            codigo = f"meu:{aid}"
            if atual and atual["unidade"] != d["unidade"]:  # um pote de 30 g não vira 30 ml
                c.execute("DELETE FROM medidas WHERE codigo = ?", (codigo,))
            for m in dados.get("medidas") or []:
                self._salvar_medida(c, codigo, m["nome"], m["quantidade"])
            corrigidos = 0
            if atual and corrigir:
                for r in c.execute("SELECT id, base FROM registros WHERE codigo = ? AND unidade = ?", (codigo, d["unidade"])).fetchall():
                    valores = [None if d[n] is None else round(d[n] * r["base"] / d["base"], 3) for n in NUTRIENTES]
                    c.execute(f"UPDATE registros SET {','.join(n + '=?' for n in NUTRIENTES)} WHERE id = ?", (*valores, r["id"]))
                    corrigidos += 1
            self.p._registrar(c, origem, "alimentos", f'{"Editou" if atual else "Cadastrou"} "{nome}"')
            return {**self.alimento(codigo), "avisos": conferir_rotulo(campos), "corrigidos": corrigidos}

    def arquivar_alimento(self, aid: int, arquivar: bool = True, origem: str = "navegador") -> dict:
        """Sai da busca, mas o que já foi anotado com ele continua."""
        with self.db.escrita() as c:
            r = c.execute("SELECT * FROM alimentos WHERE id = ?", (aid,)).fetchone()
            if not r:
                raise ErroRegra("Alimento não encontrado.", 404)
            if not arquivar and c.execute("SELECT 1 FROM alimentos WHERE chave = ? AND arquivado = 0 AND id <> ?", (r["chave"], aid)).fetchone():
                raise ErroRegra("Já existe um alimento seu com esse nome.", 409)
            c.execute("UPDATE alimentos SET arquivado = ? WHERE id = ?", (int(arquivar), aid))
            self.p._registrar(c, origem, "alimentos", f'{"Arquivou" if arquivar else "Recuperou"} "{r["nome"]}"')
            return self.alimento(f"meu:{aid}")

    def _salvar_medida(self, c, codigo: str, nome: str, quantidade: float) -> None:
        nome = limpar(nome).lower()
        if not raizes(nome) or nome in {*ABSOLUTAS, "grama", "gramas"}:
            raise ErroRegra('Dê um nome à medida, como "pote" ou "fatia".')
        c.execute("INSERT INTO medidas (codigo, nome, quantidade) VALUES (?,?,?) ON CONFLICT (codigo, nome) DO UPDATE SET quantidade = excluded.quantidade", (codigo, nome, quantidade))

    def salvar_medida(self, codigo: str, nome: str, quantidade: float, origem: str = "navegador") -> dict:
        """Quanto pesa a sua concha, o seu copo ou a sua fatia. Vale no lugar da medida da tabela."""
        with self.db.escrita() as c:
            a = self._cadastro().item(codigo)
            self._salvar_medida(c, codigo, nome, quantidade)
            self.p._registrar(c, origem, "alimentos", f'{a["nome"]}: 1 {limpar(nome).lower()} = {n_texto(quantidade)} {a["unidade"]}')
            return self.alimento(codigo)

    def remover_medida(self, codigo: str, nome: str, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            if not c.execute("DELETE FROM medidas WHERE codigo = ? AND nome = ?", (codigo, nome)).rowcount:
                raise ErroRegra("Essa medida não é sua ou já foi removida.", 404)
            self.p._registrar(c, origem, "alimentos", f'Removeu a medida "{nome}"')
            return self.alimento(codigo)

    def favoritar(self, codigo: str, favorito: bool) -> dict:
        with self.db.escrita() as c:
            self._cadastro().item(codigo)
            if favorito:
                c.execute("INSERT OR IGNORE INTO favoritos (codigo, desde) VALUES (?,?)", (codigo, agora()))
            else:
                c.execute("DELETE FROM favoritos WHERE codigo = ?", (codigo,))
            return self.alimento(codigo)

    def basicos(self) -> list[dict]:
        """Os alimentos básicos que a pessoa escolheu, juntos por grupo. São os mesmos da tabela e do cadastro, sem cópia."""
        cad = self._cadastro()
        itens = [a for a in map(cad.item, cad.basicos) if not a["arquivado"]]
        return sorted(itens, key=lambda a: (unidades.sem_acento(a["grupo"]).lower(), unidades.sem_acento(a["nome"]).lower(), a["codigo"]))

    def marcar_basico(self, codigo: str, basico: bool) -> dict:
        with self.db.escrita() as c:
            if self._cadastro().item(codigo)["tipo"] == "receita":
                raise ErroRegra("Receita não entra nos alimentos básicos: ela já aparece em Alimentos, como montada.")
            if basico:
                c.execute("INSERT OR IGNORE INTO basicos (codigo, desde) VALUES (?,?)", (codigo, agora()))
            else:
                c.execute("DELETE FROM basicos WHERE codigo = ?", (codigo,))
            return self.alimento(codigo)

    # --- a aba Receitas: as fichas e os alimentos que já vêm prontos ----------------
    def cartoes(self) -> dict:
        """Receitas são as fichas. Prontos são os alimentos cadastrados, menos os que estão nos básicos."""
        cad, por_nome = self._cadastro(), lambda a: unidades.sem_acento(a["nome"]).lower()
        prontos = [cad.item(c) for c, a in cad.alimentos.items() if not a["arquivado"] and c not in cad.basicos]
        receitas = [{**cad.item(f'receita:{r["id"]}'), **{k: r[k] for k in ("id", "ficha", "categoria", "rendimento", "tempo", "obs", "foto_alt")}, "ingredientes": [i["nome"] for i in r["ingredientes"]], "avisos": r["avisos"]}
                    for r in self.p.receitas()]
        return {"prontos": sorted(prontos, key=por_nome), "receitas": sorted(receitas, key=por_nome)}

    def pesar_ingredientes(self, dados: dict) -> dict:
        """"2 fatias de queijo", escolhido na lista, vira 40 g para as contas e para as compras, e guarda como foi montado."""
        if not dados.get("ingredientes"):
            return dados
        cad, saida = self._cadastro(), []
        for i in dados["ingredientes"]:
            if i.get("codigo"):
                a = cad.item(i["codigo"])
                if a["tipo"] == "receita":
                    raise ErroRegra("Uma receita não entra dentro de outra. Escolha um alimento.")
                if i.get("quantidade") is None:  # a gosto: não há peso para guardar
                    saida.append({"nome": a["nome"], "quantidade": None, "obs": i.get("obs")})
                    continue
                medida = i.get("medida") or a["medidas"][0]["nome"]
                i = {"ate": i.get("ate"), "obs": i.get("obs"), "nome": a["nome"], "quantidade": medir(a, i["quantidade"], medida)["base"], "unidade": a["unidade"], "codigo": a["codigo"], "medida": medida, "vezes": i["quantidade"]}
            saida.append({k: v for k, v in i.items() if v is not None})
        return {**dados, "ingredientes": saida}

    def foto(self, codigo: str) -> tuple[bytes, str]:
        with self.db.leitura() as c:
            r = c.execute("SELECT imagem, tipo FROM fotos WHERE codigo = ?", (codigo,)).fetchone()
        if not r:
            raise ErroRegra("Esse alimento ainda não tem foto.", 404)
        return r["imagem"], r["tipo"]

    def salvar_foto(self, codigo: str, imagem: bytes, origem: str = "navegador") -> dict:
        tipo = next((t for inicio, t in TIPOS_DE_FOTO.items() if imagem.startswith(inicio)), None)
        if not tipo:
            raise ErroRegra("A foto precisa ser JPG ou PNG.")
        if len(imagem) > FOTO_MAXIMA:
            raise ErroRegra("A foto é grande demais.", 413)
        with self.db.escrita() as c:
            a = self._cadastro().item(codigo)
            if a["tipo"] == "tabela":
                raise ErroRegra("Só os seus alimentos e as suas receitas têm foto.")
            c.execute("INSERT INTO fotos (codigo, imagem, tipo, mudou_em) VALUES (?,?,?,?) ON CONFLICT (codigo) DO UPDATE SET imagem = excluded.imagem, tipo = excluded.tipo, mudou_em = excluded.mudou_em",
                      (codigo, imagem, tipo, datetime.now().isoformat(timespec="milliseconds")))
            self.p._registrar(c, origem, "alimentos", f'Pôs a foto de "{a["nome"]}"')
            return self.alimento(codigo)

    def remover_foto(self, codigo: str, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            if not c.execute("DELETE FROM fotos WHERE codigo = ?", (codigo,)).rowcount:
                raise ErroRegra("Esse alimento não tem foto.", 404)
            a = self.alimento(codigo)
            self.p._registrar(c, origem, "alimentos", f'Tirou a foto de "{a["nome"]}"')
            return a

    def fotos(self) -> list[dict]:
        with self.db.leitura() as c:
            return [dict(r) for r in c.execute("SELECT codigo, imagem, tipo FROM fotos ORDER BY codigo")]

    # --- receitas ------------------------------------------------------------------
    def receita(self, rid: int) -> dict:
        cad = self._cadastro()
        if f"receita:{rid}" not in cad.receitas:
            raise ErroRegra("Receita não encontrada.", 404)
        return cad.receita(f"receita:{rid}")

    def ligar_ingrediente(self, rid: int, nome: str, codigo: str, origem: str = "navegador") -> dict:
        """Corrige qual alimento um ingrediente representa. Vale para todas as receitas."""
        with self.db.escrita() as c:
            a = self._cadastro().item(codigo)
            if a["tipo"] == "receita":
                raise ErroRegra("Escolha um alimento, não outra receita.")
            self._apelidar(c, "receita " + " ".join(raizes(nome)), codigo)
            self.p._registrar(c, origem, "receitas", f'"{limpar(nome)}" conta como {a["nome"]}')
            return self.receita(rid)

    def peso_da_receita(self, rid: int, gramas: float | None, origem: str = "navegador") -> dict:
        """Quanto a receita pronta pesa: com isso dá para anotar em gramas."""
        with self.db.escrita() as c:
            r = self.receita(rid)
            c.execute("UPDATE receitas SET rende_g = ? WHERE id = ?", (gramas, rid))
            self.p._registrar(c, origem, "receitas", f'"{r["nome"]}" pronta: {n_texto(gramas) + " g" if gramas else "peso não informado"}')
            return self.receita(rid)

    # --- metas -----------------------------------------------------------------------
    def plano_alimentar(self, data: str | None = None) -> dict:
        """As metas que valem no dia: as do plano mais recente que já começou."""
        with self.db.leitura() as c:
            r = c.execute("SELECT * FROM planos_alimentares WHERE desde <= ? ORDER BY desde DESC LIMIT 1", (data or self.hoje().isoformat(),)).fetchone()
            if not r:
                return {"desde": None, "nome": "", "obs": "", "metas": []}
            metas = [dict(m) for m in c.execute("SELECT refeicao, nutriente, minimo, maximo FROM metas WHERE plano = ?", (r["desde"],))]
        ordem = {"": -1, **{t: i for i, t in enumerate(TIPOS)}}
        return {"desde": r["desde"], "nome": r["nome"], "obs": r["obs"], "metas": sorted(metas, key=lambda m: (ordem[m["refeicao"]], NUTRIENTES.index(m["nutriente"])))}

    def planos_alimentares(self) -> list[dict]:
        with self.db.leitura() as c:
            return [self.plano_alimentar(r[0]) for r in c.execute("SELECT desde FROM planos_alimentares ORDER BY desde DESC").fetchall()]

    def salvar_plano_alimentar(self, desde: str | None, metas: list[dict], nome: str = "", obs: str = "", origem: str = "navegador") -> dict:
        """Troca as metas a partir de um dia. Os dias anteriores continuam com as metas que valiam. Sem meta nenhuma, desliga."""
        try:
            desde = (date.fromisoformat(desde) if desde else self.hoje()).isoformat()
        except ValueError:
            raise ErroRegra("Data inválida. Use o formato AAAA-MM-DD.") from None
        with self.db.escrita() as c:
            c.execute("INSERT INTO planos_alimentares (desde, nome, obs, salvo_em) VALUES (?,?,?,?) "
                      "ON CONFLICT (desde) DO UPDATE SET nome = excluded.nome, obs = excluded.obs, salvo_em = excluded.salvo_em", (desde, limpar(nome), limpar(obs), agora()))
            c.execute("DELETE FROM metas WHERE plano = ?", (desde,))
            for m in metas:
                minimo, maximo = m.get("minimo"), m.get("maximo")
                onde = f'{ROTULOS[m["nutriente"]]} ({m.get("refeicao") or "dia inteiro"})'
                if minimo is None and maximo is None:
                    raise ErroRegra(f"Informe o mínimo ou o máximo de {onde}.")
                if minimo is not None and maximo is not None and minimo > maximo:
                    raise ErroRegra(f"Em {onde}, o mínimo está maior que o máximo.")
                if c.execute("SELECT 1 FROM metas WHERE plano = ? AND refeicao = ? AND nutriente = ?", (desde, m.get("refeicao") or "", m["nutriente"])).fetchone():
                    raise ErroRegra(f"Há duas metas para {onde}.")
                c.execute("INSERT INTO metas (plano, refeicao, nutriente, minimo, maximo) VALUES (?,?,?,?,?)", (desde, m.get("refeicao") or "", m["nutriente"], minimo, maximo))
            self.p._registrar(c, origem, "metas", f"Definiu {len(metas)} meta(s) a partir de {date.fromisoformat(desde):%d/%m/%Y}")
            return self.plano_alimentar(desde)

    def remover_plano_alimentar(self, desde: str, origem: str = "navegador") -> dict:
        with self.db.escrita() as c:
            if not c.execute("DELETE FROM planos_alimentares WHERE desde = ?", (desde,)).rowcount:
                raise ErroRegra("Não há metas começando nesse dia.", 404)
            self.p._registrar(c, origem, "metas", f"Removeu as metas que começavam em {date.fromisoformat(desde):%d/%m/%Y}")
            return self.plano_alimentar()


def conferir_rotulo(a: dict) -> list[str]:
    """Avisos de digitação: as calorias precisam bater com os nutrientes, e os nutrientes não pesam mais que a porção."""
    avisos, p, g, c, kcal = [], a["proteina"], a["gordura"], a["carboidrato"], a["kcal"]
    if None not in (p, g, c, kcal):
        conta = 4 * p + 9 * g + 4 * c
        if abs(conta - kcal) > max(15, 0.2 * max(conta, kcal)):
            avisos.append(f"Com esses nutrientes, o normal seriam umas {n_texto(conta)} kcal, e você pôs {n_texto(kcal)}. Confira o rótulo (álcool e adoçante explicam a diferença).")
    soma = sum(x or 0 for x in (p, g, c))
    if a["unidade"] == "g" and soma > a["base"] * 1.02:
        avisos.append(f'Os nutrientes somam {n_texto(soma)} g em uma porção de {n_texto(a["base"])} g. Confira o rótulo.')
    return avisos
