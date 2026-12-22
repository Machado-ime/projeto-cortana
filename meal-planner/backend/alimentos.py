"""Tabela de alimentos e busca por nome. Os valores estão em dados/alimentos.json e as fontes em docs/FONTES.md."""
import difflib
import json
import re
from pathlib import Path

from .unidades import limpar, sem_acento

NUTRIENTES = ["kcal", "proteina", "gordura", "carboidrato", "fibra"]
TABELA = {a["codigo"]: a for a in json.loads((Path(__file__).resolve().parent / "dados/alimentos.json").read_text(encoding="utf-8"))}

LIGACAO = {"de", "do", "da", "dos", "das", "d", "a", "o", "as", "os", "ao", "aos", "e", "com", "em", "no", "na", "nos", "nas", "para", "pra", "por", "tipo"}
# Palavras que não mudam o alimento: "arroz quentinho" é arroz.
NEUTRAS = {"quente", "quentinho", "quentinha", "frio", "fria", "gelado", "gelada", "morno", "morna", "caseiro", "caseira", "fresco", "fresca", "natural", "pequeno",
           "pequena", "medio", "media", "grande", "inteiro", "inteira", "picado", "picada", "ralado", "ralada", "fatiado", "fatiada", "cortado", "cortada", "chapa",
           "simples", "tradicional", "normal", "comum", "maduro", "madura", "temperado", "temperada", "acebolado", "acebolada", "cozido", "cozida", "pronto", "pronta",
           "sem_lact", "sem_sal", "meu", "minha"}
# Palavras que a regra de plural e gênero confundiria com outra: salsa e sal, coca e coco.
_INTEIRAS = {"salsa", "coca", "formosa", "moranga", "calda", "pure", "prata"}
_PLURAIS = (("oes", "ao"), ("aes", "ao"), ("aos", "ao"), ("ais", "al"), ("eis", "el"), ("ois", "ol"), ("ns", "m"))


def raiz(p: str) -> str:
    """Junta plural e gênero: "franceses", "francesa" e "francês" ficam iguais."""
    if len(p) > 3 and p not in _INTEIRAS:
        for fim, troca in _PLURAIS:
            if p.endswith(fim):
                p = p[: -len(fim)] + troca
                break
        if not p.endswith("ao"):
            while len(p) > 3 and p[-1] in "aeos":
                p = p[:-1]
    return p


def palavras(texto: str) -> list[str]:
    """As palavras que importam. "sem" gruda na seguinte: "sem pele" é uma coisa só."""
    saida, sem = [], False
    for p in re.findall(r"[a-z0-9]+", sem_acento(limpar(texto)).lower()):
        if p == "sem":
            sem = True
        elif p not in LIGACAO:
            saida.append("sem_" + raiz(p) if sem else p)
            sem = False
    return saida


def raizes(texto: str) -> list[str]:
    return [p if p.startswith("sem_") else raiz(p) for p in palavras(texto)]


def _sem_diminutivo(p: str) -> list[str]:
    """"franguinho" pode ser frango; "arrozinho", arroz."""
    m = re.fullmatch(r"(.{2,}?)(z?)inh[oa]s?", p)
    if not m:
        return []
    base = m[1][:-2] + "c" if m[1].endswith("qu") else m[1][:-1] if m[1].endswith("gu") else m[1]
    return [raiz(base + m[2]), raiz(base), raiz(base + "o")]


class Nome:
    """Um jeito de chamar um alimento."""
    __slots__ = ("codigo", "texto", "raizes", "so_receita")

    def __init__(self, codigo: str, texto: str, so_receita: bool = False):
        ps = palavras(texto)
        self.codigo, self.so_receita = codigo, so_receita
        self.texto, self.raizes = " ".join(ps), [p if p.startswith("sem_") else raiz(p) for p in ps]


_NOMES = [Nome(a["codigo"], n) for a in TABELA.values() for n in (a["nome"], *a.get("tambem", []))]
_NOMES += [Nome(a["codigo"], n, True) for a in TABELA.values() for n in a.get("na_receita", [])]


def _vocabulario(nomes: list[Nome]) -> dict[str, str]:
    return {p: r for n in nomes for p, r in zip(n.texto.split(), n.raizes)}


_VOCABULARIO = _vocabulario(_NOMES)


class Busca:
    """Procura na tabela e no que é seu: alimentos cadastrados e receitas."""

    def __init__(self, seus: list[tuple[str, str]] = (), pesos: dict[str, float] | None = None, apelidos: dict[str, str] | None = None):
        extras = [Nome(c, n) for c, n in seus]
        self.nomes = _NOMES + extras
        self.vocabulario = _VOCABULARIO | _vocabulario(extras)
        self.conhecidas = set(self.vocabulario.values())
        self.pesos, self.apelidos = pesos or {}, apelidos or {}
        self._feitas: dict[tuple, list[dict]] = {}
        self._aceitas: dict[tuple, dict[str, float]] = {}

    def _aceita(self, palavra: str, completar: bool) -> dict[str, float]:
        """Raízes que a palavra pode representar e o quanto cada uma vale."""
        if (palavra, completar) not in self._aceitas:
            r = palavra if palavra.startswith("sem_") else raiz(palavra)
            vale = {r: 1.0} if r in self.conhecidas else {}
            if completar:
                for p, rp in self.vocabulario.items():
                    if p.startswith(palavra):
                        vale.setdefault(rp, 0.93)
            if not vale and len(palavra) > 3 and palavra not in NEUTRAS:
                curto = next((r for r in _sem_diminutivo(palavra) if r in self.conhecidas), None)
                if curto:
                    vale = {curto: 0.96}
                for p in [] if curto else difflib.get_close_matches(palavra, self.vocabulario, 2, 0.8):
                    vale[self.vocabulario[p]] = 0.92 * difflib.SequenceMatcher(None, palavra, p).ratio()
            self._aceitas[palavra, completar] = vale or {r: 0.0}
        return self._aceitas[palavra, completar]

    def buscar(self, texto: str, limite: int = 8, receita: bool = False, completar: bool = False) -> list[dict]:
        """Do mais parecido para o menos. Em receita, "arroz" é o cru; no registro, o cozido."""
        qs = palavras(texto)
        if not qs:
            return []
        marca = (" ".join(qs), receita, completar)
        if marca not in self._feitas:
            if len(self._feitas) > 1000:  # cada letra digitada é uma busca: não deixa acumular
                self._feitas.clear()
            self._feitas[marca] = self._procurar(qs, receita, completar)[:40]
        return self._feitas[marca][:limite]

    def _procurar(self, qs: list[str], receita: bool, completar: bool) -> list[dict]:
        alvo, chave = " ".join(qs), " ".join(p if p.startswith("sem_") else raiz(p) for p in qs)
        aceitas = [self._aceita(p, completar and i == len(qs) - 1 and len(p) + i > 1) for i, p in enumerate(qs)]
        quer_cru = any(raiz(p) == "cru" for p in qs)
        melhor: dict[str, dict] = {}
        for n in self.nomes:
            if n.so_receita and not receita or receita and n.codigo.startswith("receita:"):
                continue
            notas = [max((a.get(r, 0.0) for r in n.raizes), default=0.0) for a in aceitas]
            achadas = sum(x > 0 for x in notas)
            if not achadas:
                continue
            cobre_nome = all(any(a.get(r) for a in aceitas) for r in n.raizes)
            sobra = [p for p, x in zip(qs, notas) if not x]
            media = sum(notas) / achadas
            if not sobra and cobre_nome:
                pontos, certeza = media, "certa" if media > 0.95 else "provável" if media > 0.8 else "duvidosa"
                pontos += 0.05 if n.texto == alvo else 0
            elif not sobra:
                # Erro de digitação só vale quando o nome inteiro confere: "louro" não é banana-ouro.
                pontos, certeza = media * (0.6 + 0.3 * len(qs) / len(n.raizes)), "provável" if min(notas) >= 0.93 else "duvidosa"
            elif cobre_nome:
                fortes = [p for p in sobra if p not in NEUTRAS]
                # O começo diz o que é ("torta de limão" não é limão); outro alimento sobrando também muda tudo.
                outro = not notas[0] or any(raiz(p) in self.conhecidas for p in fortes)
                pontos = media * (0.9 - 0.05 * len(sobra) if not fortes else 0.45 + 0.35 * achadas / len(qs)) - ((0.25 if notas[0] else 0.35) if outro and fortes else 0)
                certeza = "duvidosa" if outro and fortes else "provável"
            else:
                pontos, certeza = media * 0.7 * achadas / (len(qs) + len(n.raizes)) * (1 if notas[0] else 0.5), "duvidosa"
            a = TABELA.get(n.codigo, {})
            pontos += self.pesos.get(n.codigo, 0) + 0.01 * a.get("comum", 0) - 0.001 * len(n.raizes)
            if a.get("cru") and not quer_cru:
                pontos += 0.05 if receita else -0.12
            if n.codigo not in melhor or pontos > melhor[n.codigo]["pontos"]:
                melhor[n.codigo] = {"codigo": n.codigo, "pontos": pontos, "certeza": certeza, "sobra": [p.replace("sem_", "sem ") for p in sobra if p not in NEUTRAS]}
        seu = self.apelidos.get(("receita " if receita else "registro ") + chave)
        if seu and any(n.codigo == seu for n in self.nomes):
            melhor[seu] = {"codigo": seu, "pontos": 2.0, "certeza": "certa", "sobra": []}
        return sorted(melhor.values(), key=lambda x: -x["pontos"])
