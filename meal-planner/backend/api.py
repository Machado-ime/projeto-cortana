"""API do Meal Planner. O navegador e a Cortana usam as mesmas rotas e os mesmos dados."""
import asyncio
import contextlib
import hmac
import logging
import os
import secrets
from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from . import config, formatos
from .agente import Agente
from .alimentos import NUTRIENTES
from .banco import Banco, ErroRegra
from .estoque import Estoque
from .fichas import Fichas
from .nutricao import FOTO_MAXIMA, HORARIOS, Nutricao, conferir_rotulo
from .servico import CATEGORIAS_RECEITA, DIAS, TIPOS, Planner
from .unidades import CATEGORIAS, UNIDADES, UnidadeInvalida, ler_ingrediente

# --- formatos de entrada -----------------------------------------------------
Tipo = Literal[tuple(TIPOS)]
Categoria = Literal[tuple(CATEGORIAS)]
CategoriaDaReceita = Literal[tuple(CATEGORIAS_RECEITA)]
Dia = Literal[tuple(DIAS)]
Nome = Annotated[str, Field(min_length=1, max_length=120)]
Texto = Annotated[str, Field(max_length=500)]
Qtd = Annotated[float, Field(gt=0, le=100_000, allow_inf_nan=False)]
Porcoes = Annotated[float, Field(gt=0, le=50, allow_inf_nan=False)]
Data = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]


class Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Preferencias(Entrada):
    restricoes: list[Nome] | None = Field(None, max_length=30)
    restricoes_confirmadas: bool | None = None
    preferencias: Texto | None = None
    culinaria: Texto | None = None
    orcamento_centavos: int | None = Field(None, ge=0, le=100_000_000)
    tipos: list[Tipo] | None = None
    tempo_maximo_min: int | None = Field(None, ge=5, le=480)
    inicio_semana: Dia | None = None
    porcoes: Porcoes | None = None
    prepara_em_lote: bool | None = None
    essenciais: list[Nome] | None = Field(None, max_length=60)


class ItemDespensa(Entrada):
    nome: Nome
    quantidade: Qtd
    unidade: Annotated[str, Field(max_length=30)] = "un"
    validade: Data | None = None
    categoria: Categoria | None = None
    obs: Texto = ""


class ItensDespensa(Entrada):
    itens: list[ItemDespensa] = Field(min_length=1, max_length=60)


class MudaDespensa(Entrada):
    nome: Nome | None = None
    quantidade: Annotated[float, Field(ge=0, le=100_000, allow_inf_nan=False)] | None = None
    unidade: Annotated[str, Field(max_length=30)] | None = None
    validade: Data | None = None
    categoria: Categoria | None = None
    obs: Texto | None = None


class Ingrediente(Entrada):
    nome: Nome
    quantidade: Qtd | None = None  # sem quantidade é "a gosto"
    ate: Qtd | None = None  # "2 a 3 colheres": quantidade 2, ate 3
    obs: Annotated[str, Field(max_length=120)] = ""
    unidade: Annotated[str, Field(max_length=30)] = "un"
    codigo: Annotated[str, Field(pattern=r"^(agua|(taco|ibge|meu):[0-9-]{1,20})$")] | None = None  # escolhido na lista: a quantidade é na medida dele
    medida: Annotated[str, Field(min_length=1, max_length=40)] | None = None


Curto = Annotated[str, Field(max_length=80)]
Textos = list[Annotated[str, Field(max_length=1000)]]


class NovaReceita(Entrada):
    """A ficha: nome e categoria bastam."""
    nome: Nome
    categoria: CategoriaDaReceita
    tipo: Tipo | None = None
    rendimento: Curto = ""
    porcoes: Porcoes | None = None
    tempo: Curto = ""
    ingredientes: list[Ingrediente] = Field(default_factory=list, max_length=60)
    passos: Textos = Field(default_factory=list, max_length=40)
    dicas: Textos = Field(default_factory=list, max_length=20)
    foto_alt: Annotated[str, Field(max_length=200)] = ""
    armazenamento: Texto = ""
    obs: Annotated[str, Field(max_length=1000)] = ""
    tags: list[Annotated[str, Field(max_length=40)]] = Field(default_factory=list, max_length=20)


class MudaReceita(Entrada):
    nome: Nome | None = None
    categoria: CategoriaDaReceita | None = None
    tipo: Tipo | None = None
    rendimento: Curto | None = None
    porcoes: Porcoes | None = None
    tempo: Curto | None = None
    ingredientes: list[Ingrediente] | None = Field(None, max_length=60)
    passos: Textos | None = Field(None, max_length=40)
    dicas: Textos | None = Field(None, max_length=20)
    foto_alt: Annotated[str, Field(max_length=200)] | None = None
    armazenamento: Texto | None = None
    obs: Annotated[str, Field(max_length=1000)] | None = None
    tags: list[Annotated[str, Field(max_length=40)]] | None = Field(None, max_length=20)


class NovoComentario(Entrada):
    texto: Annotated[str, Field(min_length=1, max_length=1000)]


class Refeicao(Entrada):
    receita_id: int
    porcoes: Porcoes | None = None
    data: Data | None = None


class NovoPlano(Entrada):
    semana: Data | None = None
    refeicoes: list[Refeicao] = Field(min_length=1, max_length=40)


class MudaItemLista(Entrada):
    quantidade: Qtd | None = None
    unidade: Annotated[str, Field(max_length=30)] | None = None
    categoria: Categoria | None = None
    essencial: bool | None = None
    comprado: bool | None = None
    obs: Texto | None = None


class NovoItemLista(Entrada):
    nome: Nome
    quantidade: Qtd | None = None
    unidade: Annotated[str, Field(max_length=30)] | None = None
    categoria: Categoria | None = None
    obs: Texto = ""


class ItemGuardado(Entrada):
    id: int
    quantidade: Qtd | None = None
    unidade: Annotated[str, Field(max_length=30)] | None = None
    validade: Data | None = None


class Guardar(Entrada):
    itens: list[ItemGuardado] = Field(default_factory=list, max_length=300)


class Preco(Entrada):
    nome: Nome
    centavos: int = Field(ge=0, le=100_000_000)
    quantidade: Qtd
    unidade: Annotated[str, Field(max_length=30)]


class Arquivo(Entrada):
    nome: Annotated[str, Field(max_length=200)]
    texto: Annotated[str, Field(max_length=2_000_000)]


class Linhas(Entrada):
    linhas: list[Annotated[str, Field(max_length=200)]] = Field(max_length=60)


# --- registro de alimentos
Codigo = Annotated[str, Field(pattern=r"^(agua|(taco|ibge|meu|receita):[0-9-]{1,20})$")]
ComFoto = Annotated[str, Field(pattern=r"^(meu|receita|comida|taco|ibge):[0-9-]{1,20}$")]
Medida = Annotated[str, Field(min_length=1, max_length=40)]
Valor = Annotated[float, Field(ge=0, le=20_000, allow_inf_nan=False)]


class Frase(Entrada):
    texto: Annotated[str, Field(min_length=1, max_length=600)]
    data: Data | None = None
    refeicao: Tipo | None = None
    completar: bool = False
    escolhas: dict[Annotated[str, Field(max_length=120)], Codigo] = Field(default_factory=dict, max_length=40)


class PedidoAoAgente(Entrada):
    texto: Annotated[str, Field(min_length=1, max_length=2000)]
    data: Data | None = None
    refeicao: Tipo | None = None


class RespostaDoAgente(Entrada):
    resposta: Annotated[str, Field(max_length=60_000)] = ""
    modelo: Annotated[str, Field(max_length=80)]
    ms: Annotated[int, Field(ge=0)]
    erro: Annotated[str, Field(max_length=300)] = ""


class NovaFicha(Entrada):
    """A frase, lida por regras, ou o número de uma leitura do agente."""
    texto: Annotated[str, Field(min_length=1, max_length=2000)] | None = None
    data: Data | None = None
    refeicao: Tipo | None = None
    interpretacao: int | None = None


class NaFicha(Entrada):
    """Uma receita ou um alimento escolhido na tela, para qualquer dia."""
    codigo: Codigo
    quantidade: Qtd
    medida: Medida
    refeicao: Tipo | None = None
    data: Data | None = None


class MudaFicha(Entrada):
    nome: Annotated[str, Field(min_length=1, max_length=60)] | None = None
    refeicao: Tipo | None = None
    data: Data | None = None


class MudaItemDaFicha(Entrada):
    codigo: Codigo | None = None
    quantidade: Qtd | None = None
    medida: Medida | None = None


class ItemDaFicha(Entrada):
    codigo: Codigo


class ItemRegistro(Entrada):
    codigo: Codigo
    quantidade: Qtd
    medida: Medida
    refeicao: Tipo | None = None
    termo: Annotated[str, Field(max_length=120)] = ""


class NovoRegistro(Entrada):
    data: Data | None = None
    itens: list[ItemRegistro] = Field(min_length=1, max_length=40)


class MudaRegistro(Entrada):
    data: Data | None = None
    refeicao: Tipo | None = None
    quantidade: Qtd | None = None
    medida: Medida | None = None


class NovaCompra(Entrada):
    nome: Nome
    quantidade: Qtd | None = None
    unidade: Annotated[str, Field(max_length=30)] | None = None


class Comprado(Entrada):
    id: Annotated[str, Field(pattern=r"^(mao:\d{1,9}|falta:[a-z0-9 ]{1,200})$")]
    quantidade: Qtd | None = None
    unidade: Annotated[str, Field(max_length=30)] | None = None
    validade: Data | None = None


class Programada(Entrada):
    receita_id: int
    porcoes: Porcoes | None = None
    refeicao: Tipo | None = None
    data: Data | None = None


class Programadas(Entrada):
    receitas: list[Programada] = Field(min_length=1, max_length=40)


class Soltos(Entrada):
    data: Data
    refeicao: Tipo


class Repetir(Entrada):
    de: Data
    refeicao: Tipo
    para: Data | None = None
    para_refeicao: Tipo | None = None


class MedidaDoAlimento(Entrada):
    nome: Medida
    quantidade: Qtd


class Rotulo(Entrada):
    kcal: Valor | None = None
    proteina: Valor | None = None
    gordura: Valor | None = None
    carboidrato: Valor | None = None
    fibra: Valor | None = None


class NovoAlimento(Rotulo):
    nome: Nome
    marca: Annotated[str, Field(max_length=60)] = ""
    base: Qtd = 100
    unidade: Literal["g", "ml", "un"] = "g"
    medidas: list[MedidaDoAlimento] = Field(default_factory=list, max_length=12)
    obs: Texto = ""


class MudaAlimento(Rotulo):
    nome: Nome | None = None
    marca: Annotated[str, Field(max_length=60)] | None = None
    base: Qtd | None = None
    unidade: Literal["g", "ml", "un"] | None = None
    medidas: list[MedidaDoAlimento] | None = Field(None, max_length=12)
    obs: Texto | None = None
    corrigir: bool = False


class Favorito(Entrada):
    favorito: bool


class Basico(Entrada):
    basico: bool


class Ligacao(Entrada):
    nome: Nome
    codigo: Codigo


class PesoDaReceita(Entrada):
    gramas: Qtd | None


class Meta(Entrada):
    refeicao: Tipo | Literal[""] = ""
    nutriente: Literal[tuple(NUTRIENTES)]
    minimo: Valor | None = None
    maximo: Valor | None = None


class Metas(Entrada):
    desde: Data | None = None
    nome: Annotated[str, Field(max_length=80)] = ""
    obs: Texto = ""
    metas: list[Meta] = Field(max_length=(len(TIPOS) + 1) * len(NUTRIENTES))


# --- quem está chamando --------------------------------------------------------
class Quem(BaseModel):
    origem: str
    escreve: bool
    confirma: bool  # se precisa confirmar em um segundo pedido


def _segredo(pasta: Path, nome: str) -> str:
    """Lê ou cria uma chave que só o dono do computador consegue abrir."""
    pasta.mkdir(parents=True, exist_ok=True, mode=0o700)
    arquivo = pasta / nome
    with contextlib.suppress(FileExistsError):
        fd = os.open(arquivo, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(secrets.token_urlsafe(32))
    return arquivo.read_text().strip()


def criar_app(dados: Path = config.DADOS, segredos: Path = config.SEGREDOS, porta: int = config.PORTA,
              hoje=None, relogio=datetime.now) -> FastAPI:
    banco = Banco(dados)
    p = Planner(banco, hoje) if hoje else Planner(banco)
    n = Nutricao(p, relogio)
    fichas, agente, estoque = Fichas(n), Agente(n), Estoque(n)
    chaves = {_segredo(segredos, "cortana.token"): Quem(origem="Cortana", escreve=True, confirma=True),
              _segredo(segredos, "leitura.token"): Quem(origem="leitura", escreve=False, confirma=False)}
    sessao = _segredo(segredos, "navegador.token")
    enderecos = {f"localhost:{porta}", f"127.0.0.1:{porta}"}

    async def cuidar_backups():
        while True:
            try:
                await asyncio.to_thread(banco.backup_diario)
            except Exception:
                logging.exception("backup diário falhou")
            await asyncio.sleep(3600)

    @contextlib.asynccontextmanager
    async def vida(_app):
        tarefa = asyncio.create_task(cuidar_backups())
        yield
        tarefa.cancel()

    app = FastAPI(title="Meal Planner", version="1.0.0", lifespan=vida, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.planner, app.state.banco = p, banco

    @app.middleware("http")
    async def proteger(req: Request, seguir):
        # Só atende pelo endereço local: barra sites que apontem um domínio deles para este computador.
        if req.headers.get("host") not in enderecos:
            return JSONResponse({"erro": "Endereço não permitido."}, 421)
        origem = req.headers.get("origin")
        if origem and origem not in {f"http://{e}" for e in enderecos}:
            return JSONResponse({"erro": "Origem não permitida."}, 403)
        r = await seguir(req)
        r.headers.update({
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; "
                                       "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" if req.url.path.startswith("/api") else "no-cache"})
        return r

    @app.exception_handler(ErroRegra)
    async def _regra(_r, e: ErroRegra):
        return JSONResponse({"erro": str(e)}, e.status)

    @app.exception_handler(UnidadeInvalida)
    async def _unidade(_r, e):
        return JSONResponse({"erro": str(e)}, 422)

    @app.exception_handler(RequestValidationError)
    async def _validacao(_r, e: RequestValidationError):
        x = e.errors()[0]
        campo = " > ".join(str(l) for l in x["loc"][1:])
        return JSONResponse({"erro": f"Valor inválido em {campo or 'pedido'}: {x['msg']}"}, 422)

    def quem(req: Request) -> Quem:
        cab = req.headers.get("authorization", "")
        if cab.startswith("Bearer "):
            for k, q in chaves.items():
                if hmac.compare_digest(cab[7:].encode(), k.encode()):
                    return q
        elif hmac.compare_digest(req.cookies.get("meal_planner", "").encode(), sessao.encode()):
            return Quem(origem="navegador", escreve=True, confirma=False)
        raise ErroRegra("Acesso não autorizado.", 401)

    def escritor(q: Annotated[Quem, Depends(quem)]) -> Quem:
        if not q.escreve:
            raise ErroRegra("Esta chave só permite consulta.", 403)
        return q

    def dono(q: Annotated[Quem, Depends(quem)]) -> Quem:
        """Preferências, restrições, metas, preços e backups: só pela interface, nunca pela Cortana."""
        if q.origem != "navegador":
            raise ErroRegra("Isso só pode ser alterado por você, na tela do Meal Planner.", 403)
        return q

    Le, Escreve, Dono = Annotated[Quem, Depends(quem)], Annotated[Quem, Depends(escritor)], Annotated[Quem, Depends(dono)]
    mudou = lambda m: m.model_dump(exclude_unset=True)

    # Operações importantes: pela Cortana, a primeira chamada só mostra o efeito.
    operacoes = {
        "despensa.adicionar": lambda d, o: p.adicionar_despensa(d["itens"], o),
        "despensa.atualizar": lambda d, o: p.atualizar_despensa(d["id"], d["mudancas"], o),
        "receita.criar": lambda d, o: p.criar_receita(n.pesar_ingredientes(d), o),
        "receita.atualizar": lambda d, o: p.atualizar_receita(d["id"], n.pesar_ingredientes(d["mudancas"]), o),
        "plano.salvar": lambda d, o: p.salvar_plano(d["semana"], d["refeicoes"], o),
        "refeicao.cozida": lambda d, o: p.registrar_cozida(d["id"], o),
        "lista.guardar": lambda d, o: p.guardar_compras(d["id"], d["itens"], o),
        "registro.criar": lambda d, o: n.registrar(d["data"], d["itens"], o),
        "compra.comprar": lambda d, o: estoque.comprar(d["id"], d["quantidade"], d["unidade"], d["validade"], o),
        "fichas.programar": lambda d, o: estoque.programar(d["receitas"], o),
        "alimento.criar": lambda d, o: n.salvar_alimento(d, origem=o),
    }

    def executar(q: Quem, op: str, dados: dict, **mais):
        if not q.confirma:
            r = operacoes[op](dados, q.origem)
            return {**r, **mais} if mais else r
        with banco.escrita(simular=True):
            previa = operacoes[op](dados, q.origem)
        return JSONResponse({"precisa_confirmar": True, "codigo": p.criar_pendencia(op, dados), "efeito_previsto": previa, **mais}, 202)

    # --- rotas ---------------------------------------------------------------
    @app.get("/api/estado")
    def estado(_: Le):
        return {"hoje": p.hoje().isoformat(), "dia_do_registro": n.hoje().isoformat()}

    @app.get("/api/opcoes-de-campos")
    def campos(_: Le):
        return {"tipos": TIPOS, "horarios": [(f"{ate:%H:%M}", r) for ate, r in HORARIOS], "dias": DIAS, "unidades": list(UNIDADES), "categorias": CATEGORIAS, "categorias_receita": CATEGORIAS_RECEITA, "nutrientes": NUTRIENTES}

    @app.post("/api/ler-ingredientes")
    def ler(d: Linhas, _: Le):
        saida = []
        for l in d.linhas:
            if l.strip():
                try:
                    saida.append(ler_ingrediente(l))
                except ValueError as e:
                    raise ErroRegra(str(e)) from None
        return saida

    @app.get("/api/preferencias")
    def ver_preferencias(_: Le):
        return p.preferencias()

    @app.patch("/api/preferencias")
    def mudar_preferencias(m: Preferencias, q: Dono):
        d = mudou(m)
        nulaveis = {"orcamento_centavos", "tempo_maximo_min", "porcoes"}
        return p.salvar_preferencias({k: v for k, v in d.items() if v is not None or k in nulaveis}, q.origem)

    @app.get("/api/despensa")
    def ver_despensa(_: Le, busca: str = ""):
        return p.despensa(busca)

    @app.get("/api/despensa/vencendo")
    def ver_vencendo(_: Le, dias: int = 5):
        return p.vencendo(max(0, min(dias, 60)))

    @app.post("/api/despensa")
    def nova_despensa(d: ItensDespensa, q: Escreve):
        return executar(q, "despensa.adicionar", d.model_dump())

    @app.patch("/api/despensa/{item}")
    def muda_despensa(item: int, d: MudaDespensa, q: Escreve):
        m = {k: v for k, v in mudou(d).items() if v is not None or k == "validade"}
        return executar(q, "despensa.atualizar", {"id": item, "mudancas": m})

    # --- despensa com reservas, compras e os alimentos simples
    @app.get("/api/estoque")
    def ver_estoque(_: Le):
        return estoque.despensa()

    @app.get("/api/comidas")
    def ver_comidas(_: Le):
        return estoque.alimentos()

    @app.get("/api/compras")
    def ver_compras(_: Le):
        return estoque.compras()

    @app.post("/api/compras")
    def nova_compra(d: NovaCompra, q: Escreve):
        return estoque.acrescentar(d.nome, d.quantidade, d.unidade, q.origem)

    @app.post("/api/compras/comprar")
    def comprar(d: Comprado, q: Escreve):
        return executar(q, "compra.comprar", d.model_dump())

    @app.post("/api/compras/{cid}/desfazer")
    def desfazer_compra(cid: int, q: Dono):
        return estoque.descomprar(cid, q.origem)

    @app.delete("/api/compras/{iid}")
    def tira_compra(iid: str, q: Dono):
        return estoque.tirar(iid, q.origem)

    @app.get("/api/programadas")
    def ver_programadas(_: Le, de: Data, ate: Data):
        return estoque.programadas(de, ate)

    @app.post("/api/programadas")
    def programar(d: Programadas, q: Escreve):
        return executar(q, "fichas.programar", d.model_dump())

    # --- registro de alimentos
    @app.get("/api/registro")
    def ver_dia(q: Le, data: str | None = None):
        return n.dia(data, futuro=q.origem == "navegador")

    @app.get("/api/calendario")
    def ver_calendario(_: Dono):
        return fichas.calendario()

    @app.post("/api/registro/ler")
    def ler_frase(d: Frase, _: Le):
        return n.ler(d.texto, d.data, d.refeicao, d.completar, d.escolhas)

    @app.post("/api/registro/frase")
    def registrar_frase(d: Frase, q: Escreve):
        """Para a Cortana, que só tem a frase: se algo ficou em dúvida, devolve as perguntas e não grava nada."""
        lido = n.ler(d.texto, d.data, d.refeicao)
        duvidas = [i for i in lido["itens"] if i["duvida"]]
        if duvidas or not lido["itens"]:
            return {"registrado": False, "perguntas": [{"trecho": i["texto"], "pergunta": i["pergunta"], "opcoes": [a["nome"] for a in i["opcoes"][:4]],
                                                        "medidas": [m["nome"] for m in i["opcoes"][0]["medidas"]] if i["opcoes"] else []} for i in duvidas],
                    "entendi": [{"trecho": i["texto"], "alimento": i["opcoes"][0]["nome"]} for i in lido["itens"] if not i["duvida"]]}
        avisos = lido["notas"] + [f'Em "{i["texto"]}", não considerei "{" ".join(i["ignorou"])}".' for i in lido["itens"] if i["ignorou"]]
        avisos += [f'Em "{i["texto"]}", usei {i["medida"]} no lugar de {i["pediu"]}.' for i in lido["itens"] if i["trocou"] and i["pediu"]]
        return executar(q, "registro.criar", {"data": lido["data"], "itens": [
            {"codigo": i["opcoes"][0]["codigo"], "quantidade": i["quantidade"], "medida": i["medida"], "refeicao": i["refeicao"]} for i in lido["itens"]]}, avisos=avisos)

    # --- o agente que lê o que foi ditado; quem chama o modelo é a Cortana
    @app.post("/api/agente/pedido")
    def pedir_ao_agente(d: PedidoAoAgente, q: Escreve):
        return agente.pedir(d.texto, d.data, d.refeicao, q.origem)

    @app.post("/api/agente/{rid}/resposta")
    def resposta_do_agente(rid: int, d: RespostaDoAgente, _: Escreve):
        return agente.responder(rid, d.resposta, d.modelo, d.ms, d.erro)

    @app.get("/api/agente/historico")
    def historico_do_agente(_: Dono):
        return Response(agente.historico(), media_type="application/x-ndjson", headers={"Content-Disposition": 'attachment; filename="agente.jsonl"'})

    # --- fichas: criar pode vir da Cortana, porque nada conta antes da confirmação; confirmar e mudar é só na tela
    @app.post("/api/fichas")
    def nova_ficha(d: NovaFicha, q: Escreve):
        if d.interpretacao:
            return fichas.do_agente(agente.ler(d.interpretacao), q.origem)
        if not d.texto:
            raise ErroRegra("Escreva o que você comeu.")
        return fichas.por_regras(d.texto, d.data, d.refeicao, q.origem)

    @app.post("/api/fichas/adicionar")
    def adiciona_ficha(d: NaFicha, q: Dono):
        return fichas.adicionar(d.codigo, d.quantidade, d.medida, d.refeicao, d.data, q.origem)

    @app.patch("/api/fichas/{fid}")
    def muda_ficha(fid: int, d: MudaFicha, _: Dono):
        return fichas.mudar(fid, {k: v for k, v in mudou(d).items() if v is not None})

    @app.post("/api/fichas/{fid}/itens")
    def junta_na_ficha(fid: int, d: ItemDaFicha, _: Dono):
        return fichas.juntar(fid, d.codigo)

    @app.patch("/api/fichas/{fid}/itens/{k}")
    def muda_item_da_ficha(fid: int, k: int, d: MudaItemDaFicha, _: Dono):
        return fichas.mudar_item(fid, k, mudou(d))

    @app.delete("/api/fichas/{fid}/itens/{k}")
    def tira_item_da_ficha(fid: int, k: int, _: Dono):
        return fichas.tirar(fid, k)

    @app.post("/api/fichas/{fid}/recarregar")
    def recarrega_ficha(fid: int, _: Dono):
        return fichas.recarregar(fid)

    @app.post("/api/fichas/{fid}/aprovar")
    def aprova_ficha(fid: int, q: Dono):
        return fichas.aprovar(fid, q.origem)

    @app.post("/api/fichas/{fid}/reabrir")
    def reabre_ficha(fid: int, q: Dono):
        return fichas.reabrir(fid, q.origem)

    @app.delete("/api/fichas/{fid}")
    def exclui_ficha(fid: int, q: Dono):
        return fichas.excluir(fid, q.origem)

    @app.get("/api/registro/rapidos")
    def ver_rapidos(_: Le, refeicao: Tipo):
        return n.rapidos(refeicao)

    @app.post("/api/registro")
    def registrar(d: NovoRegistro, q: Escreve):
        return executar(q, "registro.criar", d.model_dump())

    @app.post("/api/registro/repetir")
    def repetir(d: Repetir, q: Dono):
        return fichas.repetir(d.de, d.refeicao, d.para, d.para_refeicao, q.origem)

    @app.post("/api/registro/reabrir")
    def reabre_soltos(d: Soltos, q: Dono):
        return fichas.reabrir_soltos(d.data, d.refeicao, q.origem)

    @app.patch("/api/registro/{rid}")
    def muda_registro(rid: int, d: MudaRegistro, q: Dono):
        return n.mudar_registro(rid, {k: v for k, v in mudou(d).items() if v is not None}, q.origem)

    @app.delete("/api/registro/{rid}")
    def tira_registro(rid: int, q: Dono):
        return n.remover_registro(rid, q.origem)

    @app.get("/api/alimentos")
    def ver_alimentos(_: Le, busca: Annotated[str, Field(max_length=120)] = "", limite: int = 30):
        return n.alimentos(busca, max(1, min(limite, 40)))

    @app.get("/api/alimentos/{codigo}")
    def ver_alimento(codigo: Codigo, _: Le):
        return n.alimento(codigo)

    @app.post("/api/alimentos")
    def novo_alimento(d: NovoAlimento, q: Escreve):
        return executar(q, "alimento.criar", d.model_dump())

    @app.post("/api/alimentos/conferir")
    def conferir_alimento(d: NovoAlimento, _: Le):
        return conferir_rotulo(d.model_dump())

    @app.patch("/api/alimentos/meu:{aid}")
    def muda_alimento(aid: int, d: MudaAlimento, q: Dono):
        m = {k: v for k, v in mudou(d).items() if k != "corrigir" and (v is not None or k in NUTRIENTES)}
        return n.salvar_alimento(m, aid, d.corrigir, q.origem)

    @app.post("/api/alimentos/meu:{aid}/arquivar")
    def arquiva_alimento(aid: int, q: Dono, arquivar: bool = True):
        return n.arquivar_alimento(aid, arquivar, q.origem)

    @app.put("/api/alimentos/{codigo}/favorito")
    def favoritar(codigo: Codigo, d: Favorito, _: Dono):
        return n.favoritar(codigo, d.favorito)

    @app.get("/api/basicos")
    def ver_basicos(_: Le):
        return n.basicos()

    @app.put("/api/alimentos/{codigo}/basico")
    def marcar_basico(codigo: Codigo, d: Basico, _: Dono):
        return n.marcar_basico(codigo, d.basico)

    @app.get("/api/cartoes")
    def ver_cartoes(_: Le):
        return n.cartoes()

    @app.get("/api/fotos/{codigo}")
    def ver_foto(codigo: ComFoto, _: Le):
        imagem, tipo = n.foto(codigo)
        return Response(imagem, media_type=tipo)

    @app.put("/api/fotos/{codigo}")
    async def poe_foto(codigo: ComFoto, req: Request, q: Dono):
        imagem = b""
        async for parte in req.stream():
            imagem += parte
            if len(imagem) > FOTO_MAXIMA:
                raise ErroRegra("A foto é grande demais.", 413)
        return await asyncio.to_thread(n.salvar_foto, codigo, imagem, q.origem)

    @app.delete("/api/fotos/{codigo}")
    def tira_foto(codigo: ComFoto, q: Dono):
        return n.remover_foto(codigo, q.origem)

    @app.put("/api/alimentos/{codigo}/medidas")
    def muda_medida(codigo: Codigo, d: MedidaDoAlimento, q: Dono):
        return n.salvar_medida(codigo, d.nome, d.quantidade, q.origem)

    @app.delete("/api/alimentos/{codigo}/medidas")
    def tira_medida(codigo: Codigo, nome: str, q: Dono):
        return n.remover_medida(codigo, nome, q.origem)

    @app.get("/api/metas")
    def ver_metas(_: Le):
        return {"atual": n.plano_alimentar(), "planos": n.planos_alimentares()}

    @app.put("/api/metas")
    def muda_metas(d: Metas, q: Dono):
        return n.salvar_plano_alimentar(d.desde, d.model_dump()["metas"], d.nome, d.obs, q.origem)

    @app.delete("/api/metas/{desde}")
    def tira_metas(desde: Data, q: Dono):
        return n.remover_plano_alimentar(desde, q.origem)

    @app.get("/api/receitas/{rid}/nutrientes")
    def nutrientes(rid: int, _: Le):
        return n.receita(rid)

    @app.put("/api/receitas/{rid}/ingrediente")
    def liga_ingrediente(rid: int, d: Ligacao, q: Dono):
        return n.ligar_ingrediente(rid, d.nome, d.codigo, q.origem)

    @app.put("/api/receitas/{rid}/peso")
    def peso_pronta(rid: int, d: PesoDaReceita, q: Dono):
        return n.peso_da_receita(rid, d.gramas, q.origem)

    # --- receitas
    @app.get("/api/receitas")
    def ver_receitas(_: Le, busca: str = "", tipo: str = "", arquivadas: bool = False, categoria: str = ""):
        return p.receitas(busca, tipo, arquivadas, categoria)

    @app.get("/api/receitas/{rid}")
    def ver_receita(rid: int, _: Le, porcoes: Porcoes | None = None):
        return estoque.ligar(p.receita(rid, porcoes))

    @app.post("/api/receitas")
    def nova_receita(d: NovaReceita, q: Escreve):
        return executar(q, "receita.criar", d.model_dump())

    @app.patch("/api/receitas/{rid}")
    def muda_receita(rid: int, d: MudaReceita, q: Escreve):
        m = {k: v for k, v in mudou(d).items() if v is not None}
        return executar(q, "receita.atualizar", {"id": rid, "mudancas": m})

    @app.post("/api/receitas/{rid}/arquivar")
    def arquivar(rid: int, q: Dono, arquivar: bool = True):
        return p.arquivar_receita(rid, arquivar, q.origem)

    @app.post("/api/receitas/{rid}/comentarios")
    def novo_comentario(rid: int, d: NovoComentario, q: Dono):
        return p.comentar(rid, d.texto, q.origem)

    @app.delete("/api/comentarios/{cid}")
    def tira_comentario(cid: int, q: Dono):
        return p.tirar_comentario(cid, q.origem)

    @app.get("/api/historico")
    def ver_historico(_: Le, dias: int | None = None):
        return p.historico(dias)

    @app.get("/api/planos")
    def ver_planos(_: Le):
        return p.planos()

    @app.get("/api/plano")
    def ver_plano(_: Le, id: int | None = None, semana: str | None = None):
        return p.plano(id, semana)

    @app.post("/api/planos")
    def novo_plano(d: NovoPlano, q: Escreve):
        return executar(q, "plano.salvar", d.model_dump())

    @app.post("/api/refeicoes/{rid}/cozida")
    def cozida(rid: int, q: Escreve):
        return executar(q, "refeicao.cozida", {"id": rid})

    @app.delete("/api/refeicoes/{rid}")
    def tirar_refeicao(rid: int, q: Dono):
        return p.remover_refeicao(rid, q.origem)

    @app.post("/api/planos/{pid}/lista")
    def nova_lista(pid: int, q: Escreve):
        return p.gerar_lista(pid, q.origem)

    @app.get("/api/lista")
    def ver_lista(_: Le, id: int | None = None):
        return p.lista(id)

    @app.post("/api/listas/{lid}/itens")
    def novo_item(lid: int, d: NovoItemLista, q: Escreve):
        return p.adicionar_item_lista(lid, d.model_dump(), q.origem)

    @app.patch("/api/lista-itens/{iid}")
    def muda_item(iid: int, d: MudaItemLista, q: Escreve):
        return p.atualizar_item_lista(iid, {k: v for k, v in mudou(d).items() if v is not None}, q.origem)

    @app.delete("/api/lista-itens/{iid}")
    def tira_item(iid: int, q: Dono):
        return p.remover_item_lista(iid, q.origem)

    @app.post("/api/listas/{lid}/guardar")
    def guardar(lid: int, d: Guardar, q: Escreve):
        return executar(q, "lista.guardar", {"id": lid, "itens": d.model_dump()["itens"]})

    @app.get("/api/precos")
    def ver_precos(_: Le):
        return p.precos()

    @app.put("/api/precos")
    def muda_preco(d: Preco, q: Dono):
        return p.salvar_preco(d.nome, d.centavos, d.quantidade, d.unidade, q.origem)

    @app.delete("/api/precos")
    def tira_preco(q: Dono, nome: str, unidade: str):
        p.remover_preco(nome, unidade, q.origem)
        return {"ok": True}

    @app.post("/api/pendencias/{codigo}/confirmar")
    def efetivar(codigo: str, q: Escreve):
        with banco.escrita():
            op, dados = p.usar_pendencia(codigo)
            return {"efetivado": True, "resultado": operacoes[op](dados, q.origem)}

    @app.get("/api/atividade")
    def ver_atividade(_: Le):
        return p.atividade()

    @app.get("/api/backups")
    def ver_backups(_: Dono):
        return banco.listar_backups()

    @app.post("/api/backups")
    def novo_backup(_: Dono):
        return {"nome": banco.fazer_backup("manual").name}

    @app.post("/api/backups/{nome}/restaurar")
    def restaurar(nome: str, _: Dono):
        return {"restaurado": nome, "copia_do_estado_anterior": banco.restaurar(nome).name}

    @app.get("/api/exportar")
    def exportar(_: Dono):
        return Response(formatos.exportar_zip(p, n, agente.historico()), media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="meal-planner-{p.hoje().isoformat()}.zip"'})

    @app.post("/api/importar")
    def importar(d: Arquivo, _: Dono):
        return formatos.importar(p, d.nome, d.texto)

    tela = config.RAIZ / "frontend"

    @app.get("/")
    def pagina(req: Request):
        r = FileResponse(tela / "index.html")
        # Cookie fora do alcance de scripts e que outros sites não conseguem usar.
        if req.headers.get("sec-fetch-site", "none") in ("none", "same-origin", "same-site"):
            r.set_cookie("meal_planner", sessao, httponly=True, samesite="strict", max_age=90 * 86400)
        return r

    app.mount("/", StaticFiles(directory=tela), name="tela")
    return app


def principal() -> None:
    import uvicorn
    uvicorn.run(criar_app(), host="127.0.0.1", port=config.PORTA, access_log=False)


if __name__ == "__main__":
    principal()
