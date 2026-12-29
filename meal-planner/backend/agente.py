"""O agente que lê o que a pessoa ditou. Aqui se monta o pedido e se confere a resposta; quem chama o modelo é a Cortana (motor/nutricionista.ts).
O modelo só escolhe alimento, medida e quantidade: toda conta continua em nutricao.py. Cada pedido, resposta e correção fica guardado, para um modelo local aprender depois."""
import hashlib
import json
from datetime import timedelta
from pathlib import Path

from .alimentos import NEUTRAS, palavras
from .banco import ErroRegra, agora
from .nutricao import LIMITE, Cadastro, Nutricao
from .servico import TIPOS
from .unidades import limpar, n_texto

INSTRUCOES = Path(__file__).resolve().parent.parent / "agente/instrucoes.md"
DIAS = {"hoje": 0, "ontem": -1, "anteontem": -2}
MAXIMO = 120  # alimentos na lista que o modelo vê
_TEXTO, _NULO = {"type": "string"}, {"type": "null"}
_NUMERO = {"anyOf": [{"type": "number"}, _NULO]}
_ITEM = {"trecho": _TEXTO, "alimento": _TEXTO, "codigo": {"anyOf": [_TEXTO, _NULO]}, "certeza": {"type": "string", "enum": ["certa", "duvidosa"]},
         "outros": {"type": "array", "items": _TEXTO}, "quantidade": _NUMERO, "medida": {"anyOf": [_TEXTO, _NULO]}, "medida_dita": {"anyOf": [_TEXTO, _NULO]}}


def _objeto(campos: dict) -> dict:
    return {"type": "object", "additionalProperties": False, "required": list(campos), "properties": campos}


ESQUEMA = _objeto({"dia": {"anyOf": [{"type": "string", "enum": list(DIAS)}, _NULO]}, "refeicoes": {"type": "array", "items": _objeto({
    "nome": _TEXTO, "refeicao": {"anyOf": [{"type": "string", "enum": TIPOS}, _NULO]}, "itens": {"type": "array", "items": _objeto(_ITEM)}})}})


class Agente:
    def __init__(self, n: Nutricao):
        self.n, self.db = n, n.db

    # --- o pedido --------------------------------------------------------------
    def _candidatos(self, cad: Cadastro, texto: str) -> dict[str, str]:
        """O que a frase parece dizer vem primeiro; depois, o que é da pessoa: receitas, cadastrados, básicos, favoritos e o que ela mais come.
        Ao lado de cada código, como a pessoa já chamou esse alimento, se ela corrigiu alguma ficha."""
        busca, ps, notas, chamados = cad.busca(), palavras(texto), {}, {}
        for tamanho in (1, 2, 3):
            for i in range(len(ps) - tamanho + 1):
                trecho = ps[i:i + tamanho]
                if all(p in NEUTRAS or p.isdigit() for p in trecho):
                    continue
                dito = " ".join(p.replace("sem_", "sem ") for p in trecho)
                for a in busca.buscar(dito, 8 if tamanho == 1 else 5):
                    if a["pontos"] == 2:  # nota só de quem foi escolhido por ela
                        chamados[a["codigo"]] = dito
                    if a["certeza"] != "duvidosa" or a["pontos"] >= 0.4:
                        notas[a["codigo"]] = max(notas.get(a["codigo"], 0), a["pontos"] + 0.1 * tamanho)
        ativo = lambda c: cad.tem(c) and not cad.alimentos.get(c, {}).get("arquivado") and not cad.receitas.get(c, {}).get("arquivada")
        seus = [*cad.receitas, *cad.alimentos, *sorted(cad.basicos), *sorted(cad.favoritos), *sorted(cad.usos, key=lambda c: -cad.usos[c])]
        return {c: chamados.get(c, "") for c in [c for c in dict.fromkeys([*sorted(notas, key=lambda c: -notas[c])[:70], *seus]) if ativo(c)][:MAXIMO]}

    @staticmethod
    def _descrever(cad: Cadastro, codigo: str, chamado: str) -> str:
        a = cad.alimentos.get(codigo) or cad.receitas.get(codigo)
        nome = f'{a["nome"]} {a.get("marca") or ""}'.strip() if a else cad.item(codigo)["nome"]
        de = "receita da pessoa" if codigo in cad.receitas else "básico" if codigo in cad.basicos else "cadastrado pela pessoa" if codigo in cad.alimentos else "ela já comeu" if codigo in cad.usos or codigo in cad.favoritos else "tabela"
        unidade = "porção" if codigo in cad.receitas else cad.item(codigo)["unidade"]
        medidas = [m["nome"] if m["nome"] in ("g", "ml") or unidade in ("un", "porção") else f'{m["nome"]} = {n_texto(m["quantidade"])} {unidade}' for m in cad.medidas(codigo)]
        return f'{codigo} | {limpar(nome).replace("|", "/")} | {de}{f', ela chama de "{chamado}"' if chamado else ""} | {"; ".join(medidas)}'

    def pedir(self, texto: str, data: str | None, refeicao: str | None, origem: str) -> dict:
        """O que mandar ao modelo. "O mesmo de ontem" não precisa dele: as regras copiam a refeição."""
        texto = limpar(texto.replace("\n", "; "))
        dia = self.n._dia(data, futuro=origem == "navegador")
        cad = self.n._cadastro()
        if cad.leitor().ler(texto)["copias"]:
            return {"regras": True}
        codigos = self._candidatos(cad, texto)
        sistema = INSTRUCOES.read_text(encoding="utf-8")
        pergunta = "Alimentos:\n" + "\n".join(self._descrever(cad, c, dito) for c, dito in codigos.items()) + f"\n\nFrase:\n{texto}"
        with self.db.escrita() as c:
            rid = c.execute("INSERT INTO interpretacoes (quando, origem, texto, data, refeicao, sistema, pergunta, codigos) VALUES (?,?,?,?,?,?,?,?)",
                            (agora(), origem, texto, dia.isoformat(), refeicao, sistema, pergunta, json.dumps(list(codigos)))).lastrowid
        return {"id": rid, "sistema": sistema, "pergunta": pergunta, "esquema": ESQUEMA}

    # --- a resposta --------------------------------------------------------------
    def _linha(self, c, rid: int):
        r = c.execute("SELECT * FROM interpretacoes WHERE id = ?", (rid,)).fetchone()
        if not r:
            raise ErroRegra("Essa leitura não existe.", 404)
        return r

    def responder(self, rid: int, bruta: str, modelo: str, ms: int, erro: str = "") -> dict:
        """Guarda a resposta como veio e devolve a leitura já conferida. Resposta que não serve fica guardada também."""
        with self.db.escrita() as c:
            if self._linha(c, rid)["respondido_em"]:
                raise ErroRegra("Essa leitura já foi respondida.", 409)
            c.execute("UPDATE interpretacoes SET resposta = ?, modelo = ?, ms = ?, erro = ?, respondido_em = ? WHERE id = ?", (bruta, modelo, ms, erro, agora(), rid))
        if erro:
            return {"id": rid, "falhou": True}
        try:
            return self.ler(rid)
        except (ValueError, KeyError, TypeError, AttributeError):
            with self.db.escrita() as c:
                c.execute("UPDATE interpretacoes SET erro = 'fora do formato' WHERE id = ?", (rid,))
            raise ErroRegra("O agente respondeu fora do formato.", 502) from None

    def ler(self, rid: int) -> dict:
        """As refeições da resposta, com cada campo conferido: código que não estava na lista vira "sem cadastro", e medida que o alimento não tem fica em aberto."""
        with self.db.leitura() as c:
            r = self._linha(c, rid)
        if r["erro"] or not r["resposta"]:
            raise ErroRegra("Essa leitura não tem resposta.", 409)
        d, cad = json.loads(r["resposta"]), self.n._cadastro()
        oferecidos = set(json.loads(r["codigos"]))
        serve = lambda codigo: codigo in oferecidos and cad.tem(codigo)
        refeicoes = []
        for x in d["refeicoes"][:len(TIPOS)]:
            itens = []
            for i in x["itens"][:40]:
                termo = limpar(i["alimento"] or i["trecho"])[:120]
                if not termo:
                    continue
                codigo = i["codigo"] if serve(i["codigo"]) else None
                q, medida = i["quantidade"], i["medida"]
                if isinstance(q, bool) or not isinstance(q, (int, float)) or not 0 < q <= LIMITE["g"]:
                    q = None
                if not codigo or medida not in [m["nome"] for m in cad.medidas(codigo)]:
                    medida = None
                itens.append({"texto": limpar(i["trecho"])[:300] or termo, "termo": termo, "codigo": codigo, "certa": i["certeza"] == "certa", "quantidade": q, "medida": medida,
                              "pediu": limpar(i["medida_dita"] or "").lower()[:40] or None, "outros": [c for c in dict.fromkeys(i["outros"]) if serve(c) and c != codigo][:5]})
            if itens:
                refeicoes.append({"nome": limpar(x["nome"]), "refeicao": x["refeicao"] if x["refeicao"] in TIPOS else r["refeicao"] or self.n.refeicao_agora(), "itens": itens})
        dia = r["data"] if d["dia"] not in DIAS else (self.n.hoje() + timedelta(days=DIAS[d["dia"]])).isoformat()
        return {"id": rid, "data": dia, "texto": r["texto"], "refeicoes": refeicoes}

    def historico(self) -> str:
        """Um exemplo por linha (JSONL), pronto para treinar um modelo: a conversa exata, a resposta como veio e, no mesmo formato, o que ficou certo."""
        with self.db.leitura() as c:
            linhas = [(r, self.n.fichas.da_leitura(c, r["id"])) for r in c.execute("SELECT * FROM interpretacoes ORDER BY id").fetchall()]
        return "".join(json.dumps(self._exemplo(r, fichas), ensure_ascii=False) + "\n" for r, fichas in linhas)

    @staticmethod
    def _exemplo(r, fichas: list[dict]) -> dict:
        d = {"id": r["id"], "date": r["quando"], "origin": r["origem"], "model": r["modelo"], "instructions": hashlib.sha256(r["sistema"].encode()).hexdigest()[:12],
             "messages": [{"role": "system", "content": r["sistema"]}, {"role": "user", "content": r["pergunta"]}], "raw_response": r["resposta"], "ms": r["ms"], "error": r["erro"], "final": None}
        if r["erro"] or not fichas:
            return {**d, "status": "error" if r["erro"] else "no_card"}
        if any(f["estado"] == "aguardando" for f in fichas):
            return {**d, "status": "pending"}
        dita, vivas = json.loads(r["resposta"]), [f for f in fichas if f["estado"] == "aprovada"]
        if not vivas:
            return {**d, "status": "discarded"}
        d["final"] = {"dia": dita["dia"], "refeicoes": [{k: f[k] for k in ("nome", "refeicao", "itens")} for f in vivas]}
        # Refeição que a frase não disse continua null: quem escolheu foi a tela.
        for x, f in zip(dita["refeicoes"], d["final"]["refeicoes"]):
            if len(vivas) == len(dita["refeicoes"]) and x["refeicao"] is None:
                f["refeicao"] = None
        essencial = lambda x: [(m["nome"], m["refeicao"], [(i["codigo"], i["quantidade"], i["medida"]) for i in m["itens"]]) for m in x["refeicoes"]]
        return {**d, "status": "approved" if essencial(dita) == essencial(d["final"]) else "corrected"}
