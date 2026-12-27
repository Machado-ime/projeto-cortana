"""Conversa com o modelo local (Ollama). A IA propõe; quem confere e grava é o código."""
import json
import math
import re
from ipaddress import ip_address
from urllib.parse import urlsplit

import httpx

from . import ideias, restricoes, unidades
from .banco import ErroRegra
from .servico import DIAS_VENCENDO, TIPOS, Planner, consolidar_iguais, qtd_texto
from .unidades import alimentos_citados, chave, ler_ingrediente, limpar, normalizar

MODELO_PADRAO = "gemma4:e2b"
MINIMO, MAXIMO = 8, 12
# O Ollama só deixa o modelo escrever ingredientes neste formato.
INGREDIENTE = r"^[1-9][0-9]{0,3} (g|ml|un|dente|fatia|folha|pitada|maço|lata|colher de sopa|colher de chá) [a-zà-ú][a-zà-ú -]{2,34}$"
_PREPARO = re.compile(r"\s+(?:cortad|picad|fatiad|ralad|cozid|desfiad|descascad|amassad|escorrid|moíd[oa] na hora|em (?:cubos|tiras|rodelas|fatias|pedaços)|a gosto|para ).*$")
_ROTULO = re.compile(r"^(?:café da manhã|colação|almoço|lanche|jantar|ceia|prato(?: do dia| \d+)?|refeição \d+)[^:]{0,20}:\s*", re.I)
SISTEMA = ("Você planeja refeições caseiras no Brasil. Responda sempre em português do Brasil, com pratos reais e simples, "
           "ingredientes fáceis de achar em mercado brasileiro e medidas em g, ml ou unidades.")


class IAIndisponivel(ErroRegra):
    def __init__(self, mensagem: str):
        super().__init__(mensagem, 503)


class Ollama:
    """Só fala com este computador. Não existe caminho para serviço externo ou pago."""

    def __init__(self, endereco: str):
        host = urlsplit(endereco).hostname or ""
        try:
            local = host == "localhost" or ip_address(host).is_loopback
        except ValueError:
            local = False
        if not local:
            raise ValueError("O Ollama precisa estar neste computador (127.0.0.1).")
        self.http = httpx.Client(base_url=endereco, timeout=httpx.Timeout(600, connect=3), trust_env=False)

    def modelos(self) -> list[str]:
        try:
            lista = self.http.get("/api/tags", timeout=5).raise_for_status().json()["models"]
        except (httpx.HTTPError, KeyError, ValueError):
            raise IAIndisponivel("A IA local está desligada. Receitas, despensa, planejamento e compras continuam funcionando.") from None
        # Modelos de nuvem do Ollama aparecem com "remote_host" ou "cloud" no nome: ficam de fora.
        return sorted(m["name"] for m in lista if not m.get("remote_host") and "cloud" not in m["name"])

    def pedir(self, modelo: str, mensagem: str, formato: dict, criatividade: float = 0.7, limite: int = 1200) -> dict:
        if modelo not in self.modelos():
            raise IAIndisponivel(f'O modelo "{modelo}" não está instalado neste computador.')
        corpo = {"model": modelo, "stream": False, "think": False, "format": formato, "keep_alive": "1m",
                 "messages": [{"role": "system", "content": SISTEMA}, {"role": "user", "content": mensagem}],
                 "options": {"temperature": criatividade, "num_ctx": 3072, "num_predict": limite, "repeat_penalty": 1.05}}
        try:
            r = self.http.post("/api/chat", json=corpo)
            r.raise_for_status()
            return json.loads(r.json()["message"]["content"])
        except httpx.HTTPError as e:
            raise IAIndisponivel(f"A IA local não respondeu ({type(e).__name__}).") from None
        except (KeyError, ValueError):
            return {}  # resposta cortada ou fora do formato: quem chamou tenta de novo


def _objeto(**campos) -> dict:
    return {"type": "object", "properties": campos, "required": list(campos)}


TEXTO, INTEIRO = {"type": "string"}, {"type": "integer"}
_lista = lambda item, minimo=0, maximo=20: {"type": "array", "items": item, "minItems": minimo, "maxItems": maximo}


class Cozinheiro:
    def __init__(self, planner: Planner, ollama: Ollama):
        self.p, self.ollama = planner, ollama

    def modelo(self) -> str:
        return self.p.preferencias()["modelo"] or MODELO_PADRAO

    def estado(self) -> dict:
        try:
            modelos = self.ollama.modelos()
        except IAIndisponivel as e:
            return {"disponivel": False, "modelo": self.modelo(), "modelos": [], "motivo": str(e)}
        ok = self.modelo() in modelos
        return {"disponivel": ok, "modelo": self.modelo(), "modelos": modelos,
                "motivo": None if ok else f'O modelo "{self.modelo()}" não está instalado.'}

    # --- pedido em linguagem natural ----------------------------------------
    def interpretar(self, pedido: str) -> dict:
        """Transforma o pedido em filtros. Restrições e orçamento não saem daqui: só a pessoa muda."""
        r = self.ollama.pedir(self.modelo(), (
            "Uma pessoa pediu sugestões de refeições. Extraia só o que ela disse, sem adivinhar.\n"
            f'Pedido: "{pedido}"\n\n'
            "Campos:\n"
            "- sobre_comida: false se o pedido não tiver relação com refeições ou for impossível de entender.\n"
            f"- tipos: quais destes ela citou ({', '.join(TIPOS)}); vazio se não citou.\n"
            "- tempo_maximo_min: minutos, se ela deu um tempo; senão 0.\n"
            "- ingredientes: alimentos que ela quer usar.\n"
            "- evitar: alimentos que ela não quer desta vez.\n"
            "- estilo: em poucas palavras, o jeito de comida que ela quer; vazio se não disse."),
            _objeto(sobre_comida={"type": "boolean"}, tipos=_lista({"type": "string", "enum": TIPOS}, 0, len(TIPOS)), tempo_maximo_min=INTEIRO,
                    ingredientes=_lista(TEXTO, 0, 6), evitar=_lista(TEXTO, 0, 6), estilo=TEXTO), 0, 250)
        texto = normalizar(pedido)

        def citado(x: str) -> bool:  # só vale o que está mesmo no pedido
            return any(len(p) > 2 and re.search(rf"\b{re.escape(p)}", texto) for p in chave(x).split())

        numeros = {int(n) for n in re.findall(r"\d+", pedido)}
        minutos = r.get("tempo_maximo_min") or 0
        if minutos not in numeros and not (minutos % 60 == 0 and (minutos // 60 in numeros or "hora" in texto)):
            minutos = 0
        filtros = {"tipos": [t for t in TIPOS if t in r.get("tipos", []) and citado(t)], "tempo_maximo_min": max(0, minutos) or None,
                   "ingredientes": [limpar(i) for i in r.get("ingredientes", []) if citado(i)],
                   "evitar": [limpar(i) for i in r.get("evitar", []) if citado(i)], "estilo": limpar(r.get("estilo", ""))[:120]}
        util = any(filtros[k] for k in ("tipos", "tempo_maximo_min", "ingredientes", "evitar")) or (r.get("sobre_comida") and filtros["estilo"])
        if not util:
            filtros["duvida"] = ("Não entendi que tipo de refeição você quer. Diga, por exemplo, a refeição (jantar), um ingrediente "
                                 "(frango) ou o tempo que tem (30 minutos).")
        return filtros

    # --- opções --------------------------------------------------------------
    def _exigir_restricoes(self) -> dict:
        pref = self.p.preferencias()
        if not pref["restricoes_confirmadas"]:
            raise ErroRegra("As sugestões de refeição estão desligadas: elas dependem das restrições alimentares confirmadas, e essa tela saiu do programa.", 409)
        return pref

    def gerar_opcoes(self, pedido: str = "", tipos: list[str] | None = None, quantidade: int = 10, avisar=lambda t: None) -> dict:
        pref = self._exigir_restricoes()
        quantidade = min(MAXIMO, max(MINIMO, quantidade))
        filtros = {"tipos": [], "tempo_maximo_min": None, "ingredientes": [], "evitar": [], "estilo": ""}
        avisos: list[str] = []
        ligada = self.estado()["disponivel"]
        if limpar(pedido) and ligada:
            avisar("Entendendo o seu pedido")
            filtros = self.interpretar(limpar(pedido)[:400])
            if filtros.get("duvida"):
                return {"duvida": filtros["duvida"]}
        tipos = [t for t in TIPOS if t in (filtros["tipos"] or tipos or pref["tipos"])]
        if not tipos:
            tipos = ["almoço", "jantar"]
            avisos.append("Você não escolheu tipos de refeição; usei almoço e jantar.")
        porcoes = pref["porcoes"] or 2
        if not pref["porcoes"]:
            avisos.append("Você não informou para quantas pessoas cozinha; usei 2 porções.")
        limites = [t for t in (filtros["tempo_maximo_min"], pref["tempo_maximo_min"]) if t]
        minutos = min(limites) if limites else None
        proibidas, frequentes = self.p.repeticao()
        estoque = [i for i in self.p.despensa() if i["dias_para_vencer"] is None or i["dias_para_vencer"] >= 0]
        vencendo = [i for i in estoque if i["dias_para_vencer"] is not None and i["dias_para_vencer"] <= DIAS_VENCENDO]
        regra = {"restricoes": pref["restricoes"] + [f"sem {x}" for x in filtros["evitar"]], "minutos": minutos, "tipos": tipos,
                 "proibidas": proibidas, "vencendo": {chave(i["nome"]) for i in vencendo}}

        opcoes: list[dict] = []
        for r in self._salvas(regra, porcoes, frequentes, filtros)[: quantidade if not ligada else 3]:
            opcoes.append(r)
        recusadas: list[str] = []
        usadas: set[str] = set()
        if ligada:
            for rodada in range(8):
                falta = quantidade - len(opcoes)
                if falta <= 0:
                    break
                avisar(f"Criando opções: {len(opcoes)} de {quantidade} prontas")
                novas = self._pedir_opcoes(min(4, falta), tipos, porcoes, minutos, pref, filtros, estoque, vencendo, opcoes, regra, usadas, rodada)
                for bruta in novas:
                    try:
                        o = self._validar_opcao(bruta, regra, porcoes, opcoes)
                    except ValueError as e:
                        recusadas.append(f'{limpar(bruta.get("nome", "?"))[:60]}: {e}')
                        continue
                    if len(opcoes) < quantidade:
                        opcoes.append(o)
        else:
            avisos.append("A IA local está desligada: estas opções vêm só das suas receitas salvas.")
        if not opcoes:
            raise ErroRegra("Não consegui montar nenhuma opção que respeite suas regras. " +
                            ("Tente um pedido menos restrito." if ligada else "A IA local está desligada e não há receita salva que sirva."), 422 if ligada else 503)
        if len(opcoes) < MINIMO:
            avisos.append(f"Só {len(opcoes)} opções passaram na conferência; o normal são {MINIMO} a {MAXIMO}.")
        if vencendo and not any(o["flexivel"] for o in opcoes):
            avisos.append("Nenhuma opção aproveitou o que está para vencer: " + ", ".join(i["nome"] for i in vencendo) + ".")
        if pref["restricoes_nao_verificaveis"]:
            avisos.append("Não consigo conferir por código: " + ", ".join(pref["restricoes_nao_verificaveis"]) + ". Confira você antes de cozinhar.")
        opcoes.sort(key=lambda o: (TIPOS.index(o["tipo"]), not o["flexivel"], o["frequente"]))
        for n, o in enumerate(opcoes, 1):
            o["numero"] = n
            o["custo"] = self.p.custo(o["ingredientes"], o["porcoes"])
        return {"pedido": limpar(pedido), "filtros": filtros, "opcoes": opcoes, "avisos": avisos, "recusadas": recusadas,
                "modelo": self.modelo() if ligada else None, "receitas": [],
                "sugeridas": [], "orcamento_centavos": pref["orcamento_centavos"]}

    def _salvas(self, regra: dict, porcoes: float, frequentes: set, filtros: dict) -> list[dict]:
        """Receitas já guardadas que cabem nas regras; as muito usadas vão para o fim."""
        achadas = []
        for r in self.p.receitas():
            tempo = (r["preparo_min"] or 0) + (r["cozimento_min"] or 0)
            nomes = [i["nome"] for i in r["ingredientes"]]
            if (r["tipo"] not in regra["tipos"] or chave(r["nome"]) in regra["proibidas"] or (regra["minutos"] and tempo > regra["minutos"])
                    or restricoes.violacoes([r["nome"], *nomes], regra["restricoes"])):
                continue
            quer = {chave(i) for i in filtros["ingredientes"]}
            if quer and not any(q in chave(" ".join([r["nome"], *nomes])) for q in quer):
                continue
            achadas.append({"nome": r["nome"], "tipo": r["tipo"], "minutos": tempo or None, "porcoes": porcoes, "receita_id": r["id"],
                            "ingredientes": self.p.receita(r["id"], porcoes)["ingredientes"], "frequente": chave(r["nome"]) in frequentes,
                            "flexivel": any(chave(n) in regra["vencendo"] for n in nomes), "vezes": r["vezes_usada"]})
        achadas.sort(key=lambda o: (o["frequente"], not o["flexivel"], o["vezes"]))
        return achadas

    def _pedir_opcoes(self, n, tipos, porcoes, minutos, pref, filtros, estoque, vencendo, opcoes, regra, usadas, rodada) -> list[dict]:
        contagem = {t: sum(o["tipo"] == t for o in opcoes) for t in tipos}
        alvos = []
        for _ in range(n):
            t = min(tipos, key=lambda t: contagem[t])
            contagem[t] += 1
            alvos.append(t)
        faltam_flex = max(0, 2 - sum(o["flexivel"] for o in opcoes)) if vencendo else 0
        fora = regra["proibidas"] | {chave(o["nome"]) for o in opcoes} | usadas
        pedidos = []
        for i, t in enumerate(alvos):
            querer = {v["nome"] for v in vencendo} if i < faltam_flex else set(filtros["ingredientes"])
            achadas = ideias.sortear(t, 1, regra["restricoes"], fora | {chave(x[1]) for x in pedidos}, querer)
            pedidos.append((t, achadas[0] if achadas else "prato simples à sua escolha", i < faltam_flex))
            usadas.update(map(chave, achadas))
        livre = filtros["estilo"] or filtros["ingredientes"] or pref["culinaria"]
        linhas = [f"Monte {n} refeições, nesta ordem:"]
        for i, (t, ideia, flex) in enumerate(pedidos, 1):
            linhas.append(f"{i}. {t}: {ideia}" + (" (adapte para usar " + " e ".join(v["nome"] for v in vencendo[:3]) + ")" if flex else ""))
        if livre:
            linhas.append("As ideias acima são só inspiração: troque o prato sempre que outro combine melhor com o pedido abaixo.")
        linhas.append(f"As quantidades são o total para {porcoes:g} porções.")
        if minutos:
            linhas.append(f"Tempo total de no máximo {minutos} minutos.")
        if pref["restricoes"]:
            linhas.append("PROIBIDO, por restrição alimentar: " + "; ".join(pref["restricoes"]) + ".")
        if filtros["evitar"]:
            linhas.append("Não use: " + ", ".join(filtros["evitar"]) + ".")
        if filtros["ingredientes"]:
            linhas.append("Todas devem usar: " + " ou ".join(filtros["ingredientes"]) + ".")
        for rotulo, valor in (("Pedido", filtros["estilo"]), ("Preferências", pref["preferencias"]), ("Culinária preferida", pref["culinaria"])):
            if valor:
                linhas.append(f"{rotulo}: {valor}.")
        if pref["orcamento_centavos"]:
            linhas.append("Prefira ingredientes baratos.")
        if estoque:
            linhas.append("Se a refeição usar algo desta lista, escreva o nome igual: " + ", ".join(i["nome"] for i in estoque[:20]) + ".")
        with self.p.db.leitura() as c:
            recentes = [r[0] for r in c.execute("SELECT DISTINCT nome FROM refeicoes ORDER BY data DESC LIMIT 10")]
        if recentes:
            linhas.append("Não repita: " + "; ".join(recentes) + ".")
        linhas.append("nome: só o nome do prato, curto. ingredientes: de 4 a 8, com temperos, no formato \"quantidade unidade nome\", como "
                      "\"300 g peito de frango\", \"2 un ovo\", \"2 dente alho\", \"1 colher de sopa azeite\", \"1 pitada sal\". "
                      "Carnes, grãos crus, massas e queijos em gramas.")
        r = self.ollama.pedir(self.modelo(), "\n".join(linhas), _objeto(opcoes=_lista(_objeto(
            nome={"type": "string", "maxLength": 60}, tipo={"type": "string", "enum": tipos}, minutos=INTEIRO,
            ingredientes=_lista({"type": "string", "pattern": INGREDIENTE}, 3, 9)), n, n)), min(0.9, 0.5 + rodada * 0.08), 240 * n)
        lista = r.get("opcoes")
        return [o for o in lista if isinstance(o, dict)] if isinstance(lista, list) else []

    def _validar_opcao(self, o: dict, regra: dict, porcoes: float, prontas: list[dict]) -> dict:
        nome = _ROTULO.sub("", re.sub(r"\s*\([^)]*\)?", "", limpar(o.get("nome", "")))).strip(" .")
        nome = nome[:1].upper() + nome[1:]
        if not 3 <= len(nome) <= 90 or not chave(nome):
            raise ValueError("nome inválido")
        if o.get("tipo") not in regra["tipos"]:
            raise ValueError("tipo de refeição não pedido")
        minutos = o.get("minutos")
        if not isinstance(minutos, int) or not 1 <= minutos <= 480:
            raise ValueError("tempo inválido")
        if regra["minutos"] and minutos > regra["minutos"]:
            raise ValueError(f"leva {minutos} min, acima do limite")
        ings = []
        for i in map(ler_ingrediente, o.get("ingredientes", [])):
            i["nome"] = re.sub(r"^água ou ", "", _PREPARO.sub("", i["nome"]))
            if chave(i["nome"]) in unidades.AGUA:
                continue
            base, dim = unidades.para_base(i["quantidade"], i["unidade"])
            if dim == "volume" and re.search(r"\b(oleo|azeite)\b", normalizar(i["nome"])) and base > 15 * porcoes:
                i["quantidade"], i["unidade"] = porcoes, "colher de sopa"  # modelos pequenos exageram na gordura
            ings.append(i)
        ings = consolidar_iguais(ings)
        if len(ings) < 2:
            raise ValueError("faltam ingredientes")
        for i in ings:
            base, dim = unidades.para_base(i["quantidade"], i["unidade"])
            teto = {"massa": 800, "volume": 800, "un": 6}.get(dim, 10) * max(porcoes, 1)
            if base > teto:
                raise ValueError(f'quantidade exagerada de {i["nome"]}')
        ruins = restricoes.violacoes([nome, *(i["nome"] for i in ings)], regra["restricoes"])
        if ruins:
            raise ValueError(ruins[0])
        texto = normalizar(" . ".join(i["nome"] for i in ings))
        carnes = any(unidades.categoria(i["nome"]) == "Açougue e peixaria" for i in ings)
        faltam = [a for a in alimentos_citados(nome) if a not in texto and not (carnes and a in {"carne", "peixe", "bife"})]
        if faltam:
            raise ValueError(f'o nome cita {", ".join(faltam)}, que não está nos ingredientes')
        meu = set(chave(nome).split())
        for outra in [*regra["proibidas"], *(chave(p["nome"]) for p in prontas)]:
            dela = set(outra.split())
            if len(meu & dela) / len(meu | dela) >= 0.75:
                raise ValueError("repete uma refeição recente ou outra opção")
        return {"nome": nome, "tipo": o["tipo"], "minutos": minutos, "porcoes": porcoes, "receita_id": None, "ingredientes": ings,
                "frequente": False, "flexivel": any(chave(i["nome"]) in regra["vencendo"] for i in ings)}

    # --- receitas completas ----------------------------------------------------
    def gerar_receitas(self, proposta_id: int, numeros: list[int], avisar=lambda t: None) -> dict:
        p = self.p.proposta(proposta_id)
        por_numero = {o["numero"]: o for o in p["opcoes"]}
        numeros = list(dict.fromkeys(numeros))
        if not numeros or any(n not in por_numero for n in numeros):
            raise ErroRegra("Escolha pelo menos uma opção que exista na proposta.")
        prontas = {r["opcao"]: r for r in p["receitas"]}
        for pos, n in enumerate(numeros, 1):
            if n in prontas:
                continue
            o = por_numero[n]
            avisar(f'Escrevendo a receita {pos} de {len(numeros)}: {o["nome"]}')
            if o["receita_id"]:
                r = self.p.receita(o["receita_id"], o["porcoes"])
                prontas[n] = {"opcao": n, "receita_id": o["receita_id"], "avisos": r["avisos"],
                              **{k: r[k] for k in ("nome", "tipo", "porcoes", "preparo_min", "cozimento_min", "ingredientes", "passos", "armazenamento", "obs", "tags")}}
            else:
                prontas[n] = {"opcao": n, "receita_id": None, **self.escrever(o)}
            # Grava a cada receita: se algo falhar no meio, o que já ficou pronto não se perde.
            self.p.mudar_proposta(proposta_id, "opções", receitas=list(prontas.values()))
        return self.p.mudar_proposta(proposta_id, "receitas prontas", receitas=[prontas[n] for n in numeros])

    def escrever(self, o: dict) -> dict:
        """O modo de preparo vem da IA; nome, quantidades e porções são os da opção já conferida."""
        regras = self.p.preferencias()["restricoes"]
        permitidos = alimentos_citados(" . ".join([o["nome"], *(i["nome"] for i in o["ingredientes"])]))
        lista = "\n".join(f'- {qtd_texto(i["quantidade"], i["unidade"])} {i["nome"]}' for i in o["ingredientes"])
        melhor, extra = None, ""
        for tentativa in range(3):
            r = self.ollama.pedir(self.modelo(), (
                f'Escreva o modo de preparo de "{o["nome"]}" ({o["tipo"]}), para {o["porcoes"]:g} porções, em cerca de {o["minutos"]} minutos.\n'
                f"Ingredientes (use todos e só estes, além de água):\n{lista}\n"
                f"preparo_min é o tempo de cortar e temperar; cozimento_min, o tempo no fogo ou forno; a soma é {o['minutos']}. "
                "De 4 a 7 passos, de uma ou duas frases cada, na ordem, com tempo e ponto de cozimento, sem títulos. Em armazenamento, diga em uma frase onde guardar e por quantos dias."
                + extra), _objeto(preparo_min=INTEIRO, cozimento_min=INTEIRO, passos=_lista(TEXTO, 3, 8), armazenamento=TEXTO), 0.4, 700)
            passos = [re.sub(r"^\s*(?:passo\s*)?\d+\s*[.):-]\s*", "", limpar(x).replace("**", ""), flags=re.I) for x in r.get("passos", []) if limpar(x)]
            if len(passos) < 2:
                continue
            ruins = restricoes.violacoes(passos, regras)
            citados = {a for a in alimentos_citados(" . ".join(passos)) if not any(a in p or p in a for p in permitidos)}
            nota = (len(ruins), len(citados))
            if melhor is None or nota < melhor[0]:
                preparo, cozimento = max(0, r.get("preparo_min") or 0), max(0, r.get("cozimento_min") or 0)
                if not 0 < preparo + cozimento <= o["minutos"]:  # os tempos precisam caber no que foi prometido na opção
                    preparo = min(preparo, o["minutos"]) or math.ceil(o["minutos"] / 3)
                    cozimento = o["minutos"] - preparo
                melhor = (nota, {"nome": o["nome"], "tipo": o["tipo"], "porcoes": o["porcoes"], "preparo_min": preparo, "cozimento_min": cozimento,
                                 "ingredientes": o["ingredientes"], "passos": passos, "armazenamento": limpar(r.get("armazenamento", "")), "obs": "", "tags": [],
                                 "avisos": ruins + ([f'O preparo cita {", ".join(sorted(citados))}, fora da lista de ingredientes.'] if citados else [])})
            if nota == (0, 0):
                break
            extra = "\nNão cite de forma alguma: " + ", ".join(sorted(citados)) + "." if citados else ""
        if melhor is None:
            raise ErroRegra(f'A IA não conseguiu escrever a receita de "{o["nome"]}". Tente de novo.', 502)
        if melhor[0][0]:
            raise ErroRegra(f'A receita de "{o["nome"]}" saiu em conflito com suas restrições e foi descartada. Escolha outra opção.')
        return melhor[1]

    # --- semana pronta -----------------------------------------------------------
    def gerar_semana(self, pedido: str = "", refeicoes: int = 5, tipos: list[str] | None = None, avisar=lambda t: None) -> dict:
        """Opções + escolha feita por código + receitas. Continua sendo proposta até alguém confirmar."""
        opcoes = self.gerar_opcoes(pedido, tipos, MAXIMO if refeicoes > 8 else 10, avisar)
        if opcoes.get("duvida"):
            return opcoes
        escolha = sugerir(opcoes["opcoes"], refeicoes)
        proposta = self.p.criar_proposta({**opcoes, "sugeridas": escolha})
        return self.gerar_receitas(proposta["id"], escolha, avisar)


def sugerir(opcoes: list[dict], quantas: int) -> list[int]:
    """Escolha por pontos: aproveita o que vence, varia o tipo, repete ingredientes e evita as muito usadas."""
    escolhidas: list[dict] = []
    while len(escolhidas) < min(quantas, len(opcoes)):
        em_uso = {chave(i["nome"]) for e in escolhidas for i in e["ingredientes"]}

        def pontos(o):
            comuns = sum(chave(i["nome"]) in em_uso for i in o["ingredientes"]) / len(o["ingredientes"])
            do_tipo = sum(e["tipo"] == o["tipo"] for e in escolhidas)
            flex = o["flexivel"] and sum(e["flexivel"] for e in escolhidas) < 2
            return 3 * flex + comuns - 1.5 * do_tipo - 4 * o["frequente"]

        escolhidas.append(max((o for o in opcoes if o not in escolhidas), key=pontos))
    return sorted(o["numero"] for o in escolhidas)
