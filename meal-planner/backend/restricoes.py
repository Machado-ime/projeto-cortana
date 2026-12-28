"""Confere restrições alimentares por código. Vale para as receitas, o planejamento e a lista de mercado."""
import re

from .unidades import normalizar

_LACTEOS = ("leite|queijo|manteiga|iogurte|nata|requeijao|mucarela|mussarela|parmesao|ricota|cream cheese|coalhada|catupiry|"
            "chantilly|whey|cheddar|gorgonzola|provolone|ghee|kefir|bechamel|molho branco|chocolate ao leite|lacteo|laticinio|coalho")
_PEIXES = "peixe|atum|salmao|sardinha|tilapia|bacalhau|merluza|anchova|pescada|truta|cacao em posta"
_MAR = "camarao|lula|polvo|marisco|mexilhao|ostra|caranguejo|siri|lagosta|vieira|fruto do mar|kani"
_PORCO = "porco|suino|suina|bacon|linguica|presunto|calabresa|lombo|pernil|salame|mortadela|toucinho|torresmo|pancetta|salsicha"
_BOI = "carne|boi|bovino|bovina|bife|patinho|alcatra|acem|musculo|coxao|mignon|picanha|costela|charque|hamburguer|almondega|cordeiro"
_AVES = "frango|galinha|peru|pato|chester|ave|coxa|sobrecoxa"
_CARNES = f"{_BOI}|{_PORCO}|{_AVES}|{_PEIXES}|{_MAR}|gelatina|figado|molho ingles"
_OVO = "ovo|gema|clara|maionese|omelete"
_VEGETAIS = ("leite (?:vegetal|de (?:coco|amendoa|aveia|soja|arroz|castanha))|(?:manteiga|pasta) de (?:amendoim|castanha|cacau)|"
             "(?:carne|bife|hamburguer|almondega|linguica|proteina) (?:de soja|de jaca|de lentilha|de grao de bico|vegetal|vegetariano|"
             "vegetariana|vegano|vegana)|queijo (?:vegetal|vegano)|creme vegetal|iogurte (?:vegetal|de coco)|maionese vegana")

# nome -> (como reconhecer a restrição escrita pela pessoa, termos proibidos, exceções)
GRUPOS = {
    "vegano": (r"vegan[oa]|vegana", f"{_CARNES}|{_LACTEOS}|{_OVO}|mel", _VEGETAIS),
    "vegetariano": (r"vegetarian[oa]|sem carnes?$|nao como carnes?$", _CARNES, _VEGETAIS),
    "lactose": (r"lactose|leite|lacteo|laticinio|aplv", _LACTEOS, _VEGETAIS + r"|[a-z ]*(?:sem|zero) lactose"),
    "glúten": (r"gluten|celiac[oa]|trigo",
               "trigo|pao|macarrao|massa|espaguete|lasanha|cevada|centeio|aveia|bulgur|seitan|shoyu|molho de soja|cerveja|torrada|"
               "farinha de rosca|biscoito|bolacha|nhoque|panko|penne|talharim|fusilli|parafuso|semola|malte|cuscuz marroquino|bolo|granola|wrap",
               r"[a-z ]*sem gluten|(?:macarrao|massa|espaguete) de (?:arroz|milho|abobrinha)|pao de queijo|massa de tomate"),
    "ovo": (r"ovos?", _OVO, "maionese vegana"),
    "amendoim": (r"amendoim", "amendoim|pacoca", ""),
    "castanhas": (r"castanhas?|noz|nozes|oleaginosas?|amendoas?|avela",
                  "castanha|noz|amendoa|avela|pistache|macadamia|peca|nutella", "noz moscada"),
    "soja": (r"soja", "soja|shoyu|tofu|misso|tempeh|edamame|proteina texturizada", ""),
    "frutos do mar": (r"frutos? do mar|crustaceos?|camarao|moluscos?", _MAR, ""),
    "peixe": (r"peixes?", _PEIXES, ""),
    "porco": (r"porco|suin[oa]", _PORCO, _VEGETAIS + "|linguica de frango|presunto de peru"),
    "carne vermelha": (r"carnes? vermelhas?", f"{_BOI}|{_PORCO}", _VEGETAIS + "|carne de (?:frango|peixe)"),
    "açúcar": (r"acucar", "acucar|mel|xarope|leite condensado|doce de leite|melado|rapadura|goiabada|sorvete", ""),
}
# Dietas que dependem de quantidade ou de preparo: uma lista de palavras não dá conta.
_NAO_VERIFICAVEL = re.compile(r"diabet|low carb|sodio|hipertens|fodmap|kosher|halal|cetogenic|renal|calori|colesterol|gordura|reflux|gastrit")
_SOBRA = re.compile(r"\b(sem|alergia|alergic[oa]|intolerancia|intolerante|nao|posso|como|comer|gosto|consumo|evitar|evito|contem|tenho|"
                    r"eu|a|ao|aos|as|o|os|de|do|da|e|por|favor|nenhum|nenhuma|nada)\b")


def interpretar(restricao: str) -> dict:
    n = normalizar(restricao)
    if _NAO_VERIFICAVEL.search(n):
        return {"texto": restricao, "tipo": "não verificável"}
    # A mais ampla vem primeiro na tabela, então "vegano" não cai em "ovo".
    for nome, (reconhece, termos, excecoes) in GRUPOS.items():
        if re.search(rf"\b(?:{reconhece})\b", n):
            if nome == "lactose" and re.search(r"\bleite de\b", n):
                continue
            return {"texto": restricao, "tipo": nome, "termos": termos, "excecoes": excecoes}
    termo = re.sub(r"\s+", " ", _SOBRA.sub(" ", n)).strip()
    if not termo:
        return {"texto": restricao, "tipo": "não verificável"}
    return {"texto": restricao, "tipo": "ingrediente", "termos": re.escape(termo).replace(r"\ ", " "), "excecoes": ""}


def violacoes(textos: list[str], restricoes: list[str]) -> list[str]:
    """Quais restrições são violadas, em frases curtas. Lista vazia = nada encontrado."""
    achados = []
    for r in map(interpretar, restricoes):
        if "termos" not in r:
            continue
        for texto in textos:
            n = normalizar(texto)
            if r["excecoes"]:
                n = re.sub(rf"\b(?:{r['excecoes']})\b", " ", n)
            m = re.search(rf"\b(?:{r['termos']})\b", n)
            if m:
                achados.append(f'"{texto[:60]}" não combina com "{r["texto"]}"')
                break
    return achados


def nao_verificaveis(restricoes: list[str]) -> list[str]:
    return [r["texto"] for r in map(interpretar, restricoes) if "termos" not in r]
