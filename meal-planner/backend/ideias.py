"""Pratos conhecidos no Brasil, para orientar um modelo pequeno. Entre parênteses, o que o nome não revela.
São só inspiração: quem monta a refeição é a IA e quem confere é o código."""
import random

from . import restricoes
from .unidades import chave

PRATOS = {
    "café da manhã": """pão na chapa com ovo mexido (pão, manteiga) | tapioca com queijo coalho | tapioca com banana e canela | cuscuz de milho com ovo |
        cuscuz de milho com tomate e coentro | mingau de aveia com banana (leite) | vitamina de banana com aveia (leite) | omelete de tomate e cebola (ovo) |
        panqueca de banana (ovo, aveia) | salada de frutas com granola | iogurte com frutas e granola | crepioca de frango (ovo) | torrada com abacate e ovo (pão) |
        batata-doce cozida com ovo | mamão com aveia | ovos mexidos com tomate | bolinho de banana sem açúcar (aveia, ovo) | pão com pasta de amendoim e banana""",
    "colação": """banana com aveia e canela | maçã com pasta de amendoim | iogurte natural com morango | mamão com chia | ovo cozido com tomate-cereja |
        mix de castanhas com uva-passa | vitamina de mamão (leite) | queijo minas com goiaba | salada de frutas com limão | melancia com hortelã |
        abacate amassado com limão | palitos de cenoura com homus (grão-de-bico) | pera com castanha-de-caju | iogurte com granola | laranja com amêndoas""",
    "almoço": """arroz, feijão, bife acebolado e salada (carne) | frango grelhado com arroz e brócolis | carne moída com batata, arroz e feijão |
        frango ensopado com batata e cenoura | peixe assado com batata e tomate | feijão tropeiro (linguiça, ovo) | baião de dois (queijo coalho, linguiça) |
        moqueca de peixe com arroz (leite de coco) | macarrão à bolonhesa (carne moída) | estrogonofe de frango com arroz (creme de leite) |
        panela única de arroz com frango e legumes | escondidinho de carne moída com mandioca | frango com quiabo e arroz | lentilha com arroz e legumes |
        grão-de-bico ensopado com espinafre e arroz | berinjela recheada com carne moída | abobrinha recheada com carne moída | abobrinha recheada com lentilha |
        salada de grão-de-bico com atum | carne de panela com mandioca | arroz de forno com frango (queijo) | feijão com arroz, couve e ovo frito |
        moqueca de banana-da-terra com arroz (leite de coco) | curry de legumes com arroz (leite de coco) | tilápia grelhada com purê de abóbora""",
    "lanche": """sanduíche natural de frango (pão, maionese) | sanduíche de atum com alface (pão, maionese) | banana assada com canela | pipoca caseira (milho) |
        bolo de cenoura simples (trigo, ovo) | bolinho de aveia com maçã (ovo) | homus com palitos de cenoura (grão-de-bico) | pão de queijo de frigideira (queijo, ovo, polvilho) |
        tapioca com frango desfiado | espetinho de tomate com queijo | batata-doce assada em palitos | ovo cozido com tomate | mix de frutas com castanhas |
        guacamole com torradas (abacate, pão) | muffin de ovo com legumes | milho cozido na espiga | wrap de frango com salada (trigo) | vitamina de abacate (leite)""",
    "jantar": """omelete de legumes (ovo) | sopa de legumes com frango | caldo verde com couve e linguiça | canja de galinha com arroz | sopa de abóbora com gengibre |
        sopa de lentilha com cenoura | macarrão ao alho e óleo com brócolis | macarrão com atum e tomate | frango xadrez com arroz (pimentão, shoyu, amendoim) |
        carne refogada com brócolis e arroz | panqueca de carne moída (trigo, leite, ovo) | arroz de frigideira com ovo e legumes | tilápia com legumes assados |
        frango assado com batata e alecrim | abobrinha refogada com frango em cubos | espaguete de abobrinha com carne moída | chili de feijão com carne moída |
        chili de feijão com milho | salada de arroz com frango e legumes | torta de liquidificador de legumes (trigo, leite, ovo) | wrap de carne moída com salada (trigo) |
        purê de batata com carne moída | risoto simples de cogumelo (queijo, manteiga) | berinjela à parmegiana (queijo, trigo) | tofu grelhado com legumes e arroz (soja)""",
    "ceia": """leite morno com canela | iogurte natural com mel | mingau de aveia pequeno (leite) | banana amassada com aveia | kiwi com iogurte |
        chá de camomila com torrada integral (trigo) | queijo minas com tomate | ovo mexido simples | creme de abacate com limão | maçã assada com canela |
        gelatina com frutas | caldo leve de legumes | morangos com iogurte | castanhas com chá de erva-doce | leite batido com cacau""",
}
_LISTA = {t: [" ".join(p.split()) for p in ps.split("|")] for t, ps in PRATOS.items()}


def sortear(tipo: str, quantas: int, regras: list[str], fora: set[str], preferir: set[str], sorte=random) -> list[str]:
    """Pratos permitidos; os que usam o que se quer aproveitar vêm antes."""
    bons = []
    for texto in _LISTA[tipo]:
        nome = texto.split(" (")[0]
        if chave(nome) not in fora and not restricoes.violacoes([texto], regras):
            palavras = set(chave(texto.replace("(", " ")).split())
            bons.append((not any(set(chave(i).split()) & palavras for i in preferir), sorte.random(), nome))
    return [n for _, _, n in sorted(bons)[:quantas]]
