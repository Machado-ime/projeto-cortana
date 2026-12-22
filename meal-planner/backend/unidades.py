"""Nomes, unidades e quantidades. Tudo aqui é conta exata, sem IA."""
import math
import re
import unicodedata

# unidade -> (dimensão, quanto vale na unidade base da dimensão)
UNIDADES = {
    "g": ("massa", 1), "kg": ("massa", 1000),
    "ml": ("volume", 1), "l": ("volume", 1000),
    "colher de chá": ("volume", 5), "colher de sopa": ("volume", 15), "xícara": ("volume", 240),
    "un": ("un", 1),
    "dente": ("dente", 1), "fatia": ("fatia", 1), "maço": ("maço", 1), "folha": ("folha", 1),
    "pitada": ("pitada", 1), "lata": ("lata", 1), "pacote": ("pacote", 1),
}
BASE = {"massa": "g", "volume": "ml"}

_APELIDOS = {
    "grama": "g", "gramas": "g", "gr": "g", "quilo": "kg", "quilos": "kg", "kilo": "kg", "kgs": "kg",
    "mililitro": "ml", "mililitros": "ml", "litro": "l", "litros": "l", "lt": "l",
    "unidade": "un", "unidades": "un", "und": "un", "unid": "un", "u": "un",
    "colher (cha)": "colher de chá", "colheres de cha": "colher de chá", "colher de cha": "colher de chá",
    "colher cha": "colher de chá", "cc": "colher de chá",
    "colher (sopa)": "colher de sopa", "colheres de sopa": "colher de sopa", "colher sopa": "colher de sopa",
    "cs": "colher de sopa", "xicara": "xícara", "xicaras": "xícara", "xicara de cha": "xícara",
    "xicaras de cha": "xícara", "dentes": "dente", "fatias": "fatia", "maco": "maço", "macos": "maço",
    "folhas": "folha", "pitadas": "pitada", "latas": "lata", "pacotes": "pacote",
}
_VAZIAS = {"de", "do", "da", "dos", "das", "em", "a", "o", "e", "com", "ao", "para", "no", "na", "um", "uma"}
_ESTADO = {"fresco", "fresca", "picado", "picada", "maduro", "madura", "medio", "media", "grande", "pequeno",
           "pequena", "cru", "crua", "seco", "seca", "inteiro", "inteira", "ralado", "ralada", "fatiado", "fatiada"}


class UnidadeInvalida(ValueError):
    pass


def sem_acento(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", texto) if not unicodedata.combining(c))


def limpar(texto: str) -> str:
    """Uma linha só, sem caracteres de controle."""
    texto = "".join(" " if unicodedata.category(c)[0] == "C" else c for c in str(texto))
    return re.sub(r"\s+", " ", texto).strip()


def arredondar(v: float) -> float:
    """Como aparece na tela: uma casa até 10 e nenhuma daí em diante, com meio para cima."""
    vezes = 1 if v >= 9.95 else 10
    return math.floor(v * vezes + 0.5) / vezes


def n_texto(v: float) -> str:
    """1234.5 vira "1.235" e 7.26 vira "7,3"."""
    v = arredondar(v)
    return f"{v:,.{0 if v == int(v) else 1}f}".replace(",", "_").replace(".", ",").replace("_", ".")


def _singular(p: str) -> str:
    if len(p) <= 3 or not p.endswith("s") or p in {"mais", "lapis", "tres", "gas"}:
        return p
    for fim, troca in (("oes", "ao"), ("aes", "ao"), ("ais", "al"), ("eis", "el"), ("ois", "ol"), ("ns", "m"),
                       ("ores", "or"), ("eres", "er"), ("ares", "ar"), ("zes", "z")):
        if p.endswith(fim):
            return p[: -len(fim)] + troca
    return p if p.endswith(("ss", "us", "is")) else p[:-1]


def normalizar(nome: str) -> str:
    """Forma usada para comparar: "Tomates  maduros" e "tomate maduro" ficam iguais."""
    palavras = re.findall(r"[a-z0-9]+", sem_acento(limpar(nome)).lower())
    return " ".join(_singular(p) for p in palavras)


def chave(nome: str) -> str:
    """Como normalizar, mas sem ligações e estados: "cebola picada" e "cebola" são o mesmo produto."""
    todas = normalizar(nome).split()
    ps = [p for p in todas if p not in _VAZIAS] or todas
    if "arroz" in ps:  # "arroz branco" é o arroz comum da despensa
        ps = [p for p in ps if p != "branco"]
    uteis = [p for p in ps if p not in _ESTADO]
    return " ".join(sorted(set(uteis or ps)))


def unidade(texto: str) -> str:
    t = sem_acento(limpar(texto or "un")).lower().rstrip(".")
    for u in UNIDADES:
        if t == sem_acento(u):
            return u
    if t in _APELIDOS:
        return _APELIDOS[t]
    raise UnidadeInvalida(f'Unidade "{limpar(texto)}" desconhecida. Use: {", ".join(UNIDADES)}.')


def para_base(quantidade: float, un: str) -> tuple[float, str]:
    dim, fator = UNIDADES[unidade(un)]
    return quantidade * fator, dim


def de_base(quantidade: float, dim: str, un: str | None = None) -> tuple[float, str]:
    """Volta da base. Sem unidade pedida, escolhe a mais legível (g ou kg, ml ou l)."""
    if un is None:
        un = BASE.get(dim, dim)
        if dim in BASE and quantidade >= 1000:
            un = {"massa": "kg", "volume": "l"}[dim]
    return round(quantidade / UNIDADES[un][1], 3), un


def numero(texto: str) -> float:
    t = str(texto).strip().replace("½", ".5").replace("¼", ".25").replace("¾", ".75")
    m = re.fullmatch(r"(\d+)\s+(\d+)/(\d+)", t)
    if re.search(r"/0+$", t):
        raise ValueError(f'Não entendi o número "{t}".')
    if m:
        return int(m[1]) + int(m[2]) / int(m[3])
    m = re.fullmatch(r"(\d+)/(\d+)", t)
    if m:
        return int(m[1]) / int(m[2])
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"[1-9]\d{0,2}(\.\d{3})+", t):  # 1.000 = mil, como se escreve no Brasil
        t = t.replace(".", "")
    return float(t)


_NUM = r"\d+\s+\d+/\d+|\d+/\d+|\d*[½¼¾]|\d+(?:[.,]\d+)*"
_FORMAS = sorted({*(sem_acento(u) for u in UNIDADES), *_APELIDOS}, key=len, reverse=True)
_LINHA = re.compile(rf"^\s*({_NUM})\s*(?:({'|'.join(map(re.escape, _FORMAS))})\b\.?)?\s*(?:de\s+)?(.+)$", re.I)


def ler_ingrediente(linha: str) -> dict:
    """Lê "300 g de peito de frango". Levanta ValueError se não entender."""
    original = limpar(linha)
    # sem_acento pode mudar o tamanho do texto; por isso o acento é removido letra a letra.
    plano = "".join((sem_acento(c) or " ")[0] if c not in "½¼¾" else c for c in original)
    m = _LINHA.match(plano)
    if not m:
        raise ValueError(f'Não entendi o ingrediente "{original}". Escreva como "300 g frango".')
    qtd = numero(m[1])
    if not 0 < qtd < 1_000_000:
        raise ValueError(f'Quantidade inválida em "{original}".')
    return {"nome": original[m.start(3):].strip(" ,;"), "quantidade": round(qtd, 3), "unidade": unidade(m[2] or "un")}


AGUA = {"agua", "agua filtrada", "agua fervente", "agua morna", "agua fria", "agua quente", "agua gelada"}  # não entra na lista de mercado


# --- categorias de mercado brasileiras -------------------------------------
CATEGORIAS = ["Hortifrúti", "Açougue e peixaria", "Frios e laticínios", "Padaria", "Mercearia",
              "Temperos e condimentos", "Congelados", "Bebidas", "Outros"]
_POR_CATEGORIA = {
    "Congelados": "congelado|polpa de fruta|sorvete",
    "Temperos e condimentos": "sal|pimenta do reino|oregano|cominho|paprica|curry|acafrao|canela|noz moscada|louro|colorau|"
        "vinagre|azeite|oleo|shoyu|molho de soja|mostarda|ketchup|maionese|caldo de legume|caldo de galinha|caldo de carne|acucar|mel",
    "Frios e laticínios": "leite|queijo|manteiga|iogurte|requeijao|creme de leite|nata|mucarela|mussarela|parmesao|ricota|"
        "presunto|mortadela|salame|margarina|ovo|cream cheese|tofu",
    "Açougue e peixaria": "carne|frango|boi|bife|porco|bacon|linguica|calabresa|peixe|atum|salmao|sardinha|tilapia|bacalhau|"
        "camarao|peru|salsicha|costela|lombo|pernil|patinho|alcatra|acem|musculo|picanha|merluza|galinha|charque",
    "Padaria": "pao|torrada|bolo|croissant|bisnaguinha",
    "Mercearia": "arroz|feijao|macarrao|espaguete|penne|massa|lentilha|grao de bico|farinha|aveia|quinoa|milho|ervilha|tapioca|"
        "fuba|cuscuz|granola|extrato de tomate|molho de tomate|leite de coco|castanha|amendoim|noz|chia|linhaca|gergelim|"
        "azeitona|fermento|amido|chocolate|cacau|biscoito|soja|polvilho|cha|cafe",
    "Hortifrúti": "tomate|cebola|alho|batata|cenoura|alface|couve|brocolis|abobrinha|berinjela|pimentao|pepino|repolho|"
        "espinafre|rucula|abobora|mandioca|inhame|beterraba|chuchu|vagem|quiabo|cogumelo|salsinha|salsa|cebolinha|coentro|"
        "manjericao|hortela|alecrim|gengibre|limao|laranja|banana|maca|mamao|abacate|manga|abacaxi|morango|uva|melancia|pera|"
        "maracuja|coco|salada|agriao|acelga|pimenta|couve flor|legume|verdura|fruta",
    "Bebidas": "suco|refrigerante|agua|cerveja|vinho",
}
_ENLATADO = re.compile(r"\b(lata|enlatad\w)\b")


def _achar(termos: str, texto: str) -> list[str]:
    return re.findall(rf"\b(?:{termos})\b", texto)


# Compostos que enganariam a busca por palavra solta.
_COMPOSTOS = {"leite de coco": "Mercearia", "molho de tomate": "Mercearia", "extrato de tomate": "Mercearia",
              "farinha": "Mercearia", "carne de soja": "Mercearia", "pasta de amendoim": "Mercearia",
              "manteiga de amendoim": "Mercearia", "agua de coco": "Bebidas", "cafe": "Mercearia", "caldo": "Temperos e condimentos",
              "suco": "Bebidas", "pao": "Padaria", "batata": "Hortifrúti", "alho": "Hortifrúti"}


def categoria(nome: str) -> str:
    n = normalizar(nome)
    if "congelad" in n:
        return "Congelados"
    if _ENLATADO.search(n) or "conserva" in n:
        return "Mercearia"
    for composto, cat in _COMPOSTOS.items():
        if _achar(composto, n):
            return cat
    for cat, termos in _POR_CATEGORIA.items():
        if _achar(termos, n):
            return cat
    return "Outros"


ALIMENTOS = "|".join(sorted((t for ts in _POR_CATEGORIA.values() for t in ts.split("|")
                             if t not in {"congelado", "massa", "agua", "sal", "salada", "legume", "verdura", "fruta", "caldo"}),
                            key=len, reverse=True))


def alimentos_citados(texto: str) -> set[str]:
    return set(_achar(ALIMENTOS, normalizar(texto)))
