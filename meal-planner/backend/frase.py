"""Lê "2 ovos e 1 pão francês" e diz o alimento, a quantidade e a medida de cada coisa. Só regras, sem IA."""
import contextlib
import re

from .alimentos import LIGACAO, TABELA, Busca, raiz, raizes
from .unidades import limpar, numero, sem_acento

ABSOLUTAS = {"g": ("g", 1), "kg": ("g", 1000), "ml": ("ml", 1), "l": ("ml", 1000)}
_ABSOLUTAS = {p: u for u, ps in {"g": "g gr grs grama gramas", "kg": "kg kgs kilo kilos quilo quilos", "ml": "ml mls mililitro mililitros",
                                 "l": "l lt lts litro litros"}.items() for p in ps.split()}
_EXTENSO = dict(um=1, uma=1, dois=2, duas=2, tres=3, quatro=4, cinco=5, seis=6, sete=7, oito=8, nove=9, dez=10, onze=11, doze=12, treze=13, quatorze=14, catorze=14,
                quinze=15, dezesseis=16, dezessete=17, dezoito=18, dezenove=19, vinte=20, trinta=30, quarenta=40, cinquenta=50, sessenta=60, setenta=70, oitenta=80,
                noventa=90, cem=100, cento=100, duzentos=200, duzentas=200, trezentos=300, trezentas=300, quatrocentos=400, quatrocentas=400, quinhentos=500,
                quinhentas=500, seiscentos=600, setecentos=700, oitocentos=800, novecentos=900, mil=1000)
_PARTES = {("um", "quarto"): 0.25, ("um", "terco"): 1 / 3, ("dois", "tercos"): 2 / 3, ("tres", "quartos"): 0.75}
_JUNTA = {"e", "com", "mais", "junto"}

# Jeitos de falar que apontam para uma medida da tabela.
_MEDIDAS = {"cs": "colher de sopa", "colher": "colher de sopa", "colherada": "colher de sopa", "colherinha": "colher de chá", "colher de arroz": "colher de servir",
            "colher grande": "colher de servir", "prato": "prato raso", "pires": "pires", "latinha": "lata", "unid": "unidade", "und": "unidade", "un": "unidade",
            "porção": "porção", "quadrado": "quadradinho", "copo duplo": "copo", "copo de requeijão": "copo", "copo médio": "copo", "copinho": "copo americano",
            "xícara de chá": "xícara", "xicrinha": "xícara de café", "copo de cafezinho": "xícara de café", "naco": "pedaço", "tablete": "barra", "scoop": "scoop"}
_PARECIDAS = {"pedaço": ["fatia"], "fatia": ["pedaço", "rodela"], "rodela": ["fatia"], "prato raso": ["prato fundo"], "tigela": ["cumbuca", "prato fundo"],
              "cumbuca": ["tigela"], "filé": ["bife"], "bife": ["filé"], "garrafa": ["garrafinha", "long neck"], "copo": ["copo americano"], "barra": ["unidade"]}
# "1 pizza" é uma fatia e "1 suco" é um copo, mas "1 arroz" não diz quanto.
_CONTAVEIS = {"unidade", "fatia", "pedaço", "bife", "filé", "posta", "copo", "xícara", "xícara de café", "lata", "pote", "garrafa", "garrafinha", "dose", "taça", "bola",
              "espetinho", "dente", "espiga", "coco", "metade", "gomo", "bago", "pacote", "saco", "prato fundo", "porção"}
_REFEICOES = {"cafe da manha": "café da manhã", "cafe": "café da manhã", "desjejum": "café da manhã", "colacao": "colação", "almoco": "almoço", "almocei": "almoço",
              "lanche da tarde": "lanche", "lanche": "lanche", "lanchei": "lanche", "jantar": "jantar", "janta": "jantar", "jantei": "jantar", "ceia": "ceia", "ceei": "ceia"}
_REFEICAO = re.compile(r"(?:\b(no|na|do|da|pro|pra|pela|para o|para a)\s+)?\b(cafe da manha|desjejum|colacao|almoco|lanche da tarde|lanche|jantar|janta|ceia|cafe"
                       r"|almocei|jantei|lanchei|ceei)\b(\s*:)?")
_NOMES = "cafe[ ]da[ ]manha|desjejum|colacao|almoco|lanche[ ]da[ ]tarde|lanche|jantar|janta|ceia|cafe"  # [ ]: com re.X, um espaço solto não conta
# "o mesmo de ontem no almoço", "a mesma janta de ontem", "repete o almoço de ontem", "almoço igual ao de ontem", "jantei o mesmo do almoço".
_MESMO = re.compile(rf"""(?:\b(?:e|com|mais)\s+)?(?:(?:\b(?:no|na|o|a|meu|minha)\s+)?\b(?P<antes>{_NOMES})\s+(?=(?:foi\s+)?(?:[oa]\s+mesm|igual)))?(?:\bfoi\s+)?
    (?:\b(?:repet(?:e|i|ir)|repita)\s+(?=(?:[oa]\s+)?mesm))?(?:\b[oa]\s+)?
    \b(?P<jeito>mesm[oa]s?(?:\s+(?:coisas?|comida|refeicao|prato))?|igual(?:zinho)?(?:\s+ao)?|repet(?:e|i|ir)|repita)\b(?:\s+[oa]\b)?
    (?:\s+que\s+(?:eu\s+)?(?P<verbo>comi|almocei|jantei|lanchei|ceei|tomei)\b)?
    (?:\s+(?:que\s+)?(?:(?:do|da|no|na|o|a)\s+)?(?P<fonte>{_NOMES})\b)?
    (?:\s+(?:(?:de|que)\s+)?(?P<dia>anteontem|ontem|hoje)\b(?:\s+(?:no|na|do|da)\s+(?P<depois>{_NOMES})\b)?)?""", re.X)
# Depois da cópia: "... no almoço e no jantar" copia as duas; "... no almoço e no jantar 2 ovos", só a primeira.
_OUTRA = re.compile(rf"\s*(?:,|\be\b)\s*(?:no|na|do|da)\s+({_NOMES})\b(?=\s*(?:$|[,;.+]|e\b|sem\b|menos\b))")
_SEM = re.compile(r"\s*,?\s*\b(?:mas\s+|e\s+)?(?:sem|menos|tirando|exceto)\s+([a-z].*?)(?=\s*(?:$|[,;.+&\n(]|\b(?:com|mais|no|na|hoje|ontem|anteontem|sem|menos|tirando|exceto)\b|\be\s+(?:sem|menos|\d|[½¼¾]|(?:"
                  + "|".join(_EXTENSO) + r"|meio|meia|metade|no|na)\b)))")
_DIA = {"hoje": 0, "ontem": -1, "anteontem": -2}
_ENFEITE = re.compile(r"\b(?:mais ou menos|cerca de|aproximadamente|quase|(?:um )?(?:pouco|pouquinho|bocado) de|bastante|uns|umas|alguns|algumas|comi|comendo|tomei|bebi|belisquei|"
                      r"provei|eu|tambem|so|ai|depois|entao|foi|foram|registr[ae]|anot[ae]|coloc[ae]|adicion[ae]|cortana|sobremesa(?=\s*:))\b")
_PEDACO = re.compile(r"(?P<n>\d+\s+\d+/\d+|\d+/\d+|\d*\s?[½¼¾]|\d{1,3}(?:\.\d{3})+(?!\d)(?:,\d+)?|\d+(?:[.,]\d+)?)(?!\s?%)|(?P<p>\d+\s?%|[a-z]+)|(?P<s>[,;+&\n]|\.(?=\s|$))|(?P<f>[()])")


_DA_TABELA = {tuple(raizes(m)): m for a in TABELA.values() for m in a.get("medidas", {})} | {tuple(raizes(k)): v for k, v in _MEDIDAS.items()}


class _T:
    """Um pedaço do texto: número (n), palavra (p) ou separador (s)."""
    __slots__ = ("tipo", "v", "ini", "fim", "par")

    def __init__(self, tipo, v, ini, fim, par):
        self.tipo, self.v, self.ini, self.fim, self.par = tipo, v, ini, fim, par

    def e(self, *ps) -> bool:
        return self.tipo == "p" and self.v in ps


def _plano(texto: str) -> str:
    """Sem acento e em minúsculas, letra por letra, para as posições valerem no texto original."""
    return "".join(c if c in "½¼¾\n" else (sem_acento(c) or " ")[0] for c in texto).lower()


def _separar(plano: str) -> list[_T]:
    ts, par = [], False
    for m in _PEDACO.finditer(re.sub(r"\b([cs])/(?=\s*\w)", lambda m: m[1] + " ", plano)):
        if m.lastgroup == "f":
            par = m[0] == "("
        elif m.lastgroup == "n":
            with contextlib.suppress(ValueError):  # "1/0"
                ts.append(_T("n", numero(m[0].replace(" ½", "½").replace(" ¼", "¼").replace(" ¾", "¾")), m.start(), m.end(), par))
        else:
            ts.append(_T(m.lastgroup, {"c": "com", "s": "sem"}.get(m[0], m[0]) if plano[m.end():m.end() + 1] == "/" else m[0], m.start(), m.end(), par))
    return ts


def _quantidades(ts: list[_T], i: int) -> list[tuple[float, int]]:
    """Números a partir de i: "2", "dois", "1 e meia", "meia dúzia", "metade de um"."""
    if i >= len(ts):
        return []
    t, j = ts[i], i + 1
    if t.tipo == "n":
        v = t.v
    elif t.e("meio", "meia"):
        v = 0.5
    elif t.e("metade"):
        j += j < len(ts) and ts[j].e("de", "do", "da")
        return [(0.5, j + (j < len(ts) and ts[j].e("um", "uma")))]
    elif t.tipo == "p" and j < len(ts) and (t.v, ts[j].v) in _PARTES:
        v, j = _PARTES[t.v, ts[j].v], j + 1
    elif t.tipo == "p" and t.v in _EXTENSO:
        v = _EXTENSO[t.v]
        ordem = 1000 if v == 1000 else 100 if v >= 100 else 10 if v >= 20 else 1
        while j + 1 < len(ts) and ts[j].e("e") and ts[j + 1].tipo == "p" and 0 < _EXTENSO.get(ts[j + 1].v, 0) < ordem:
            x = _EXTENSO[ts[j + 1].v]
            v, j, ordem = v + x, j + 2, 10 if x >= 20 else 1
    else:
        return []
    if j + 1 < len(ts) and ts[j].e("e") and (ts[j + 1].e("meio", "meia") or ts[j + 1].tipo == "n" and ts[j + 1].v < 1):
        v, j = v + (0.5 if ts[j + 1].tipo == "p" else ts[j + 1].v), j + 2
    if j < len(ts) and ts[j].e("duzia", "duzias"):
        v, j = v * 12, j + 1
    if j < len(ts) and ts[j].e("x"):  # "2x banana", mas também "2 x-burger"
        return [(v, j + 1), (v, j)]
    return [(v, j)]


def _peso(ts: list[_T], i: int) -> tuple[float, str, int] | None:
    """Um peso ou volume a partir de i: "de 150 g", "200 ml"."""
    i += i < len(ts) and ts[i].e("de", "com")
    for v, j in _quantidades(ts, i):
        if j < len(ts) and ts[j].tipo == "p" and ts[j].v in _ABSOLUTAS:
            un, vezes = ABSOLUTAS[_ABSOLUTAS[ts[j].v]]
            return v * vezes, un, j + 1
    return None


class Leitor:
    def __init__(self, busca: Busca, medidas_de, suas: set[str] = frozenset()):
        """medidas_de(codigo) devolve as medidas do alimento, com a mais usada primeiro. suas: nomes de medida que a pessoa criou."""
        self.busca, self.medidas_de = busca, medidas_de
        self.medidas = _DA_TABELA | {tuple(raizes(m)): m for m in suas}

    def _medidas(self, ts: list[_T], i: int) -> list[tuple[str, int]]:
        """Medidas escritas a partir de i, da mais longa para a mais curta."""
        if i < len(ts) and ts[i].tipo == "p" and ts[i].v in _ABSOLUTAS:
            return [(_ABSOLUTAS[ts[i].v], i + 1)]
        saida, chave = [], ()
        while i < len(ts) and len(chave) < 3 and ts[i].tipo == "p":
            if ts[i].v not in LIGACAO:
                chave += (raiz(ts[i].v),)
                if chave in self.medidas:
                    saida.append((self.medidas[chave], i + 1))
            elif not chave:
                break
            i += 1
        return saida[::-1]

    def _no_alimento(self, codigo: str, medida: str | None, pequeno: bool = False, contou: bool = True) -> str | None:
        """O nome da medida como está no alimento. "2 tomates" conta unidades; só "tomate" sugere a medida mais usada."""
        tem = [m["nome"] for m in self.medidas_de(codigo)]
        caseiras = [m for m in tem if m not in ABSOLUTAS]
        if not caseiras and medida not in ABSOLUTAS:
            return None
        if medida is None and not contou:
            return caseiras[0]
        if medida is None or medida == "unidade":
            if pequeno and "unidade pequena" in caseiras:
                return "unidade pequena"
            sua = next((m["nome"] for m in self.medidas_de(codigo) if m.get("sua")), None)
            return "unidade" if "unidade" in caseiras else sua or (caseiras[0] if caseiras[0] in _CONTAVEIS else None)
        alvo = raizes(medida)
        for m in tem:
            if raizes(m) == alvo:
                return m
        return next((m for p in _PARECIDAS.get(medida, []) for m in caseiras if m == p), None)

    def _item(self, ts: list[_T], completar: bool) -> tuple[float, dict] | None:
        """A melhor leitura de um trecho como um alimento só, com nota."""
        while ts and ts[0].e(*_JUNTA, "de", "da", "do", "a", "o", "as", "os", "no", "na"):
            ts = ts[1:]
        solto = bool(ts) and ts[-1].tipo == "p" and (ts[-1].v in LIGACAO or ts[-1].e("sem", "mais"))
        while ts and ts[-1].tipo == "p" and (ts[-1].v in LIGACAO or ts[-1].e("sem", "mais")):
            ts = ts[:-1]
        if not ts:
            return None
        melhor = None
        if len(ts) > 3 and ts[-2].e("e") and ts[-1].e("meio", "meia") and _quantidades(ts, 0):  # "um pão e meio"
            r = self._item(ts[:-2], False)
            return r and (r[0] + 0.3, {**r[1], "quantidade": (r[1]["quantidade"] or 1) + 0.5})
        for q, i in [*_quantidades(ts, 0), (None, 0)]:
            for medida, j in [*self._medidas(ts, i), (None, i)]:
                if medida and q and j + 2 < len(ts) and ts[j].e("e") and ts[j + 1].e("meio", "meia") and ts[j + 2].e("de", "do", "da"):
                    q, j = q + 0.5, j + 2  # "1 colher e meia de azeite"
                leituras = [(q, medida, None, ts[j:])]
                peso = _peso(ts, j) if medida not in ABSOLUTAS and j else None
                if peso:  # "1 copo de 200 ml de leite"
                    leituras.append((q, medida, (peso[0], peso[1], ts[peso[2] - 1].par), ts[peso[2]:]))
                for k in range(j + 1, len(ts)):  # o que vier depois do alimento: "arroz 100 g", "arroz 4 colheres", "1 bife de 150 g"
                    fim = _peso(ts, k)
                    if fim and fim[2] == len(ts) and medida not in ABSOLUTAS:
                        leituras.append((q, medida, (fim[0], fim[1], ts[-1].par), ts[j:k]) if q is not None else (fim[0], fim[1], None, ts[j:k]))
                    if medida is None and q is not None:  # "1 coca zero lata"
                        leituras += [(q, m2, None, ts[j:k]) for m2, k2 in self._medidas(ts, k) if k2 == len(ts) and m2 not in ABSOLUTAS]
                    elif medida is None:
                        for q2, k2 in _quantidades(ts, k + ts[k].e("x")):
                            leituras += [(q2, m2, None, ts[j:k]) for m2, k3 in self._medidas(ts, k2) if k3 == len(ts)]
                            if k2 == len(ts):
                                leituras.append((q2, None, None, ts[j:k]))
                for l in leituras:
                    r = self._avaliar(*l, completar)
                    if r and j and l[3] and l[3][0] is ts[min(j, len(ts) - 1)] and ts[j].e(*_JUNTA):  # "200 g com farofa": os 200 g são de outra coisa
                        r = (r[0] - 0.3, r[1])
                    if r and (melhor is None or r[0] > melhor[0] + 1e-9):
                        melhor = r
        if not melhor:
            return None
        tamanho = sum(t.tipo == "n" or t.v not in LIGACAO for t in ts)
        return melhor[0] * tamanho - 0.15 - (0.1 if melhor[1]["quantidade"] is None else 0) - (0.5 if solto else 0), melhor[1]

    def _avaliar(self, q, medida, peso, ts: list[_T], completar: bool) -> tuple[float, dict] | None:
        while ts and ts[0].tipo == "p" and (ts[0].v in LIGACAO or ts[0].e("x")) and len(ts) > 1 and not (ts[0].e("x") and ts[1].v in ("burger", "burguer", "salada", "tudo", "bacon", "egg")):
            ts = ts[1:]
        while ts and ts[-1].tipo == "p" and ts[-1].v in LIGACAO:
            ts = ts[:-1]
        if not any(t.tipo == "p" and t.v not in LIGACAO for t in ts):
            return None
        termo = " ".join(f"{t.v:g}" if t.tipo == "n" else t.v for t in ts)
        achados = self.busca.buscar(termo, 8, completar=completar)
        if not achados:
            return -0.2, {"termo": termo, "achados": [], "quantidade": q, "medida": medida, "pediu": medida, "trocou": False}
        if medida is not None and q is None:
            q = 1  # "copo de leite"
        a, nota = achados[0], achados[0]["pontos"]
        trocou = False
        # "arroz e whey", "whey e arroz": o que não é conhecido de um lado do "e" ou de um número é outra coisa, não um detalhe do arroz.
        for k, t in enumerate(ts):
            if k and (t.e(*_JUNTA) or t.tipo == "n") and any(lado and lado <= set(a["sobra"]) for lado in (
                    {x.v for x in parte if x.tipo == "p" and x.v not in LIGACAO} for parte in (ts[:k], ts[k + 1:]))):
                nota -= 0.8
                break
        if peso:
            un, valor = peso[1], peso[0] if peso[2] or q is None else q * peso[0]
            nome = un if any(m["nome"] == un for m in self.medidas_de(a["codigo"])) else None
            q, nota = valor, nota + (0.05 if nome else -0.2)
            pediu = un
        elif medida in ABSOLUTAS:
            un, vezes = ABSOLUTAS[medida]
            nome = un if any(m["nome"] == un for m in self.medidas_de(a["codigo"])) else None
            q, nota, pediu = q * vezes, nota + (0.05 if nome else -0.2), un
        else:
            pediu = medida
            pequeno = any(raiz(t.v) == "pequen" for t in ts if t.tipo == "p")
            nome = self._no_alimento(a["codigo"], medida, pequeno, q is not None)
            if medida is None and termo.startswith("salada") and any(m["nome"] == "prato raso" for m in self.medidas_de(a["codigo"])):
                nome = "prato raso"  # uma salada de alface não é um pé de alface
            if medida and (nome is None or raizes(nome) != raizes(medida)):
                # "2 fatias de pão": o pão mais comum não vem em fatias, mas o de forma vem.
                for outro in achados[1:]:
                    n2 = self._no_alimento(outro["codigo"], medida)
                    if outro["certeza"] != "duvidosa" and outro["pontos"] > a["pontos"] - 0.4 and n2 and raizes(n2) == raizes(medida):
                        a, nome, nota = outro, n2, outro["pontos"]
                        break
            if medida:
                nota += 0.05 if nome and raizes(nome) == raizes(medida) else -0.05 if nome else -0.2
            trocou = bool(medida and nome and raizes(nome) != raizes(medida) and medida != "unidade")
            if q is not None and medida is None:
                tem = {m["nome"]: m["quantidade"] for m in self.medidas_de(a["codigo"])}
                if q < 1 and nome and not nome.startswith("unidade"):
                    nome = None  # "1/4 de melancia" não é um quarto de fatia
                elif q >= 30 and tem.get(nome, 99) >= 15 and ("ml" in tem or "g" in tem):
                    nome = pediu = "ml" if "ml" in tem else "g"  # "150 de arroz"
                    trocou = True
        return nota, {"termo": termo, "achados": [a, *(x for x in achados if x is not a)], "quantidade": q, "medida": nome, "pediu": pediu, "trocou": trocou}

    def _trecho(self, ts: list[_T], completar: bool) -> list[tuple[list[_T], dict | None]]:
        """Divide "café com leite e pão com manteiga" do jeito que mais combina com alimentos conhecidos."""
        n = len(ts)
        cortes, colados = {0, n}, set()
        for i in range(1, n):
            if ts[i].e(*_JUNTA):
                if not (ts[i].e("e") and i + 1 < n and ts[i + 1].e("meio", "meia") and (i + 2 == n or ts[i + 2].e(*_JUNTA))):  # "um pão e meio"
                    cortes.add(i)
            elif _quantidades(ts, i) and not ts[i - 1].e(*_JUNTA) and not ts[i - 1].e("de", "x"):
                cortes.add(i)
        for i in range(n):
            for _, j in _quantidades(ts, i):
                colados.update(k for _, k in self._medidas(ts, j) if i and k < n and not ts[k].e("de", "do", "da"))  # "arroz 100 g feijão 80 g"
        colados -= cortes
        cortes = sorted(cortes | colados)
        otimo: dict[int, tuple[float, list]] = {0: (0.0, [])}
        for b, j in enumerate(cortes[1:], 1):
            for a in range(max(0, b - 7), b):
                i = cortes[a]
                if i not in otimo:
                    continue
                r = self._item(ts[i:j], completar and j == n)
                if r is None:
                    continue
                total = otimo[i][0] + r[0] - (0.3 if i in colados else 0)
                if j not in otimo or total > otimo[j][0] + 1e-9:
                    otimo[j] = (total, [*otimo[i][1], (ts[i:j], r[1])])
        return otimo[n][1] if n in otimo else [(ts, None)]

    def ler(self, texto: str, completar: bool = False) -> dict:
        texto = limpar(str(texto).replace("\n", "; "))
        plano = _plano(texto)
        copias = []  # "o mesmo de ontem": sai do texto antes, para esse "ontem" não virar o dia do registro
        for m in _MESMO.finditer(plano):
            fonte, depois = (_REFEICOES.get(m[g]) for g in ("fonte", "depois"))
            antes = _REFEICOES.get(m["antes"])
            sozinho = m["jeito"].startswith("mesm") and plano[m.end():].lstrip()[:1] in ("", ",", ";", ".", "+")
            if m["dia"] or m["fonte"] or sozinho:  # em "o mesmo pão", é um alimento
                fim, outras, sem = m.end(), [depois], []
                while depois and (x := _OUTRA.match(plano, fim)):
                    outras.append(_REFEICOES[x[1]])
                    fim = x.end()
                while x := _SEM.match(plano, fim):
                    sem += [re.sub(r"^(?:[oa]s?)\s+", "", t.strip()) for t in re.split(r"\be\b", x[1]) if t.strip()]
                    fim = x.end()
                copias += [{"ini": m.start(), "texto": texto[m.start():fim].strip(), "refeicao": antes, "quando": _DIA.get(m["dia"]),
                            "fonte": fonte or _REFEICOES.get(m["verbo"]), "depois": d, "sem": sem} for d in dict.fromkeys(outras)]
                plano = plano[:m.start()] + ";" + " " * (fim - m.start() - 1) + plano[fim:]
        dias = [_DIA[m[0]] for m in re.finditer(r"\b(?:anteontem|ontem|hoje)\b", plano)]
        plano = re.sub(r"\b(?:anteontem|ontem|hoje)\b", lambda m: " " * len(m[0]), plano)
        ditas = []  # (posição, refeição)
        for m in _REFEICAO.finditer(plano):
            sozinha = not plano[:m.start()].strip(" ,;.") or not plano[m.end():].strip(" ,;.")
            certa = m[2] in ("cafe da manha", "desjejum", "colacao", "almocei", "jantei", "lanchei", "ceei") or m[3] or m[1]
            if m[2] == "cafe" and not (m[1] in ("no", "pro") and sozinha or m[3]):
                continue
            if certa or sozinha and m[2] != "lanche":
                ditas.append((m.start(), _REFEICOES[m[2]]))
                plano = plano[:m.start()] + ";" + " " * (m.end() - m.start() - 1) + plano[m.end():]
        plano = _ENFEITE.sub(lambda m: " " * len(m[0]), plano)
        itens, trecho = [], []
        ts = _separar(plano)
        for t in [*ts, _T("s", ";", len(plano), len(plano), False)]:
            if t.tipo != "s":
                trecho.append(t)
                continue
            while trecho and trecho[0].e(*_JUNTA):
                trecho.pop(0)
            if trecho:
                q = _quantidades(trecho, 0)
                so_numero = q and (q[0][1] == len(trecho) or any(k == len(trecho) for _, k in self._medidas(trecho, q[0][1])))
                if so_numero and itens and itens[-1][1] and itens[-1][1]["quantidade"] is None:  # "arroz, 100 g"
                    antes = itens.pop()
                    itens += self._trecho(antes[0] + trecho, False)
                else:
                    itens += self._trecho(trecho, completar and trecho[-1] is ts[-1])
            trecho = []
        def onde(ini: int) -> str | None:
            """A refeição dita que vale para o que está nesta posição."""
            if len(ditas) < 2:
                return ditas[0][1] if ditas else None
            return ([d for p, d in ditas if p <= ini] or [ditas[0][1]])[-1] if antes else ([d for p, d in ditas if p >= ini] or [ditas[-1][1]])[0]
        antes = bool(ditas) and not any(c["ini"] < ditas[0][0] for c in copias) and not any(t.tipo != "s" and t.ini < ditas[0][0] and t.v not in _JUNTA for t in ts)
        saida = []
        for pedacos, r in itens:
            ini, fim = pedacos[0].ini, pedacos[-1].fim
            if pedacos[0].e(*_JUNTA) and len(pedacos) > 1:
                ini = pedacos[1].ini
            r = r or {"termo": texto[ini:fim], "achados": [], "quantidade": None, "medida": None, "pediu": None, "trocou": False}
            escrito = texto[ini:fim].strip(" ,;.")
            saida.append({"ini": ini, "texto": escrito + ")" * (escrito.count("(") - escrito.count(")")), "refeicao": onde(ini), **r})
        for c in copias:  # em "jantei o mesmo de ontem no almoço", vai para o jantar; em "no café 2 ovos e o mesmo de ontem no almoço", fica no almoço
            colada = next((d for p, d in reversed(ditas) if p < c["ini"] and not any(p < i["ini"] < c["ini"] for i in saida)), None)
            c["refeicao"] = c["refeicao"] or (colada if c["depois"] else onde(c["ini"]))
        usadas = {i["refeicao"] for i in saida} | {c[k] for c in copias for k in ("refeicao", "fonte", "depois")}
        soltas = [d for d in dict.fromkeys(d for _, d in ditas) if d not in usadas] if copias else []  # em "o mesmo de ontem no almoço e jantar", o jantar
        return {"itens": saida, "copias": copias, "soltas": soltas, "dia": dias[0] if dias else None, "refeicao": ditas[0][1] if len({d for _, d in ditas}) == 1 else None}
