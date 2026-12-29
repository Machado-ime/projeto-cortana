"""Armazenamento: um arquivo SQLite, com transações e backups."""
import contextlib
import json
import os
import sqlite3
import threading
from datetime import date, datetime
from pathlib import Path

from .unidades import AGUA, chave, limpar

VERSAO = 8
ESQUEMA = """
CREATE TABLE preferencias (id INTEGER PRIMARY KEY CHECK (id = 1), valor TEXT NOT NULL);
CREATE TABLE despensa (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, chave TEXT NOT NULL, categoria TEXT NOT NULL,
  quantidade REAL NOT NULL CHECK (quantidade > 0), unidade TEXT NOT NULL,
  validade TEXT, incluido_em TEXT NOT NULL, obs TEXT NOT NULL DEFAULT '');
CREATE TABLE receitas (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, chave TEXT NOT NULL, tipo TEXT NOT NULL,
  porcoes REAL NOT NULL CHECK (porcoes > 0), preparo_min INTEGER, cozimento_min INTEGER,
  ingredientes TEXT NOT NULL, passos TEXT NOT NULL, armazenamento TEXT NOT NULL DEFAULT '', obs TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]', origem TEXT NOT NULL, criada_em TEXT NOT NULL, atualizada_em TEXT NOT NULL,
  arquivada INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX receita_unica ON receitas (chave) WHERE arquivada = 0;
CREATE TABLE planos (id INTEGER PRIMARY KEY, semana_inicio TEXT NOT NULL UNIQUE, criado_em TEXT NOT NULL);
CREATE TABLE refeicoes (
  id INTEGER PRIMARY KEY, plano_id INTEGER NOT NULL REFERENCES planos (id), receita_id INTEGER REFERENCES receitas (id),
  nome TEXT NOT NULL, chave TEXT NOT NULL, tipo TEXT NOT NULL, porcoes REAL NOT NULL CHECK (porcoes > 0),
  data TEXT NOT NULL, cozida_em TEXT);
CREATE INDEX refeicao_data ON refeicoes (data);
CREATE TABLE propostas (
  id INTEGER PRIMARY KEY, estado TEXT NOT NULL, conteudo TEXT NOT NULL, plano_id INTEGER REFERENCES planos (id), criada_em TEXT NOT NULL);
CREATE TABLE listas (
  id INTEGER PRIMARY KEY, plano_id INTEGER NOT NULL REFERENCES planos (id), criada_em TEXT NOT NULL, avisos TEXT NOT NULL);
CREATE TABLE lista_itens (
  id INTEGER PRIMARY KEY, lista_id INTEGER NOT NULL REFERENCES listas (id), nome TEXT NOT NULL, chave TEXT NOT NULL,
  quantidade REAL CHECK (quantidade > 0), unidade TEXT, categoria TEXT NOT NULL, essencial INTEGER NOT NULL DEFAULT 0,
  comprado INTEGER NOT NULL DEFAULT 0, guardado_em TEXT, obs TEXT NOT NULL DEFAULT '');
CREATE TABLE precos (
  chave TEXT NOT NULL, dimensao TEXT NOT NULL, nome TEXT NOT NULL, centavos INTEGER NOT NULL CHECK (centavos >= 0),
  quantidade REAL NOT NULL CHECK (quantidade > 0), unidade TEXT NOT NULL, atualizado_em TEXT NOT NULL, PRIMARY KEY (chave, dimensao));
CREATE TABLE trabalhos (
  id INTEGER PRIMARY KEY, tipo TEXT NOT NULL, estado TEXT NOT NULL, progresso TEXT NOT NULL DEFAULT '',
  entrada TEXT NOT NULL, resultado TEXT, erro TEXT, criado_em TEXT NOT NULL, terminado_em TEXT);
CREATE TABLE pendencias (
  codigo TEXT PRIMARY KEY, operacao TEXT NOT NULL, dados TEXT NOT NULL, estado TEXT NOT NULL, criada_em TEXT NOT NULL, resultado TEXT);
CREATE TABLE atividade (
  id INTEGER PRIMARY KEY, quando TEXT NOT NULL, origem TEXT NOT NULL, acao TEXT NOT NULL, detalhe TEXT NOT NULL);
"""
# O que cada versão acrescenta aos dados da anterior. Um banco novo passa por todas.
MIGRACOES = {2: """
ALTER TABLE receitas ADD COLUMN rende_g REAL CHECK (rende_g > 0);
CREATE TABLE alimentos (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, marca TEXT NOT NULL DEFAULT '', chave TEXT NOT NULL,
  base REAL NOT NULL CHECK (base > 0), unidade TEXT NOT NULL CHECK (unidade IN ('g', 'ml', 'un')),
  kcal REAL, proteina REAL, gordura REAL, carboidrato REAL, fibra REAL,
  obs TEXT NOT NULL DEFAULT '', criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL, arquivado INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX alimento_unico ON alimentos (chave) WHERE arquivado = 0;
CREATE TABLE medidas (codigo TEXT NOT NULL, nome TEXT NOT NULL, quantidade REAL NOT NULL CHECK (quantidade > 0), PRIMARY KEY (codigo, nome));
CREATE TABLE favoritos (codigo TEXT PRIMARY KEY, desde TEXT NOT NULL);
CREATE TABLE apelidos (chave TEXT PRIMARY KEY, codigo TEXT NOT NULL, desde TEXT NOT NULL);
CREATE TABLE registros (
  id INTEGER PRIMARY KEY, data TEXT NOT NULL, refeicao TEXT NOT NULL, codigo TEXT NOT NULL, nome TEXT NOT NULL,
  quantidade REAL NOT NULL CHECK (quantidade > 0), medida TEXT NOT NULL, base REAL NOT NULL CHECK (base > 0), unidade TEXT NOT NULL,
  kcal REAL, proteina REAL, gordura REAL, carboidrato REAL, fibra REAL, minimos TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL, origem TEXT NOT NULL);
CREATE INDEX registro_data ON registros (data);
CREATE INDEX registro_codigo ON registros (codigo);
CREATE TABLE planos_alimentares (desde TEXT PRIMARY KEY, nome TEXT NOT NULL DEFAULT '', obs TEXT NOT NULL DEFAULT '', salvo_em TEXT NOT NULL);
CREATE TABLE metas (
  plano TEXT NOT NULL REFERENCES planos_alimentares (desde) ON DELETE CASCADE, refeicao TEXT NOT NULL, nutriente TEXT NOT NULL,
  minimo REAL CHECK (minimo >= 0), maximo REAL CHECK (maximo >= 0), PRIMARY KEY (plano, refeicao, nutriente),
  CHECK (minimo IS NOT NULL OR maximo IS NOT NULL));
""", 3: """
CREATE TABLE basicos (codigo TEXT PRIMARY KEY, desde TEXT NOT NULL);
""", 4: """
CREATE TABLE fotos (codigo TEXT PRIMARY KEY, imagem BLOB NOT NULL, tipo TEXT NOT NULL, mudou_em TEXT NOT NULL);
""", 5: """
CREATE TABLE interpretacoes (
  id INTEGER PRIMARY KEY, quando TEXT NOT NULL, origem TEXT NOT NULL, texto TEXT NOT NULL, data TEXT NOT NULL, refeicao TEXT,
  sistema TEXT NOT NULL, pergunta TEXT NOT NULL, codigos TEXT NOT NULL,
  modelo TEXT NOT NULL DEFAULT '', resposta TEXT NOT NULL DEFAULT '', erro TEXT NOT NULL DEFAULT '', ms INTEGER, respondido_em TEXT);
CREATE TABLE fichas (
  id INTEGER PRIMARY KEY, criada_em TEXT NOT NULL, data TEXT NOT NULL, refeicao TEXT NOT NULL, nome TEXT NOT NULL, itens TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'aguardando' CHECK (estado IN ('aguardando','aprovada','excluida')), aprovada_em TEXT,
  origem TEXT NOT NULL, texto TEXT NOT NULL, por TEXT NOT NULL, interpretacao INTEGER REFERENCES interpretacoes (id));
CREATE INDEX ficha_data ON fichas (data);
ALTER TABLE registros ADD COLUMN ficha INTEGER REFERENCES fichas (id);
""", 6: """
DROP TABLE propostas;
DROP TABLE trabalhos;
DELETE FROM pendencias WHERE operacao = 'proposta.confirmar';
""", 7: """
ALTER TABLE receitas ADD COLUMN categoria TEXT NOT NULL DEFAULT 'Prontos';
ALTER TABLE receitas ADD COLUMN rendimento TEXT NOT NULL DEFAULT '';
ALTER TABLE receitas ADD COLUMN tempo TEXT NOT NULL DEFAULT '';
ALTER TABLE receitas ADD COLUMN dicas TEXT NOT NULL DEFAULT '[]';
ALTER TABLE receitas ADD COLUMN foto_alt TEXT NOT NULL DEFAULT '';
UPDATE receitas SET rendimento = replace(printf('%g', porcoes), '.', ',') || CASE WHEN porcoes < 2 THEN ' porção' ELSE ' porções' END,
  tempo = CASE WHEN preparo_min IS NULL AND cozimento_min IS NULL THEN '' WHEN cozimento_min IS NULL THEN preparo_min || ' min'
    WHEN preparo_min IS NULL THEN cozimento_min || ' min de cozimento' ELSE preparo_min || ' min de preparo e ' || cozimento_min || ' min de cozimento' END;
ALTER TABLE receitas DROP COLUMN preparo_min;
ALTER TABLE receitas DROP COLUMN cozimento_min;
CREATE TABLE comentarios (id INTEGER PRIMARY KEY, receita_id INTEGER NOT NULL REFERENCES receitas (id), data TEXT NOT NULL, texto TEXT NOT NULL);
CREATE INDEX comentario_receita ON comentarios (receita_id);
""", 8: """
CREATE TABLE comidas (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, chave TEXT NOT NULL UNIQUE, criada_em TEXT NOT NULL);
CREATE TABLE compras (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, quantidade REAL CHECK (quantidade > 0), unidade TEXT, criado_em TEXT NOT NULL,
  comprado_em TEXT, despensa_id INTEGER, da_ficha INTEGER NOT NULL DEFAULT 0);
ALTER TABLE registros ADD COLUMN baixa TEXT;
"""}


def garantir_comidas(c, nomes) -> None:
    """Todo nome de ingrediente, da despensa ou das compras é um alimento da pessoa. Água não conta."""
    for nome in nomes:
        if (k := chave(nome)) and k not in AGUA:
            c.execute("INSERT OR IGNORE INTO comidas (nome, chave, criada_em) VALUES (?,?,?)", (limpar(nome), k, agora()))


class ErroRegra(Exception):
    """Erro que a pessoa pode entender e corrigir."""

    def __init__(self, mensagem: str, status: int = 422):
        super().__init__(mensagem)
        self.status = status


def agora() -> str:
    return datetime.now().isoformat(timespec="seconds")


class Banco:
    def __init__(self, pasta: Path):
        self.pasta = Path(pasta)
        self.backups = self.pasta / "backups"
        self.backups.mkdir(parents=True, exist_ok=True)
        os.chmod(self.pasta, 0o700)
        self.arquivo = self.pasta / "meal-planner.sqlite"
        self._trava = threading.RLock()
        self._local = threading.local()
        self._preparar()

    def _abrir(self) -> sqlite3.Connection:
        c = sqlite3.connect(self.arquivo, timeout=15, isolation_level=None)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys = ON")
        c.execute("PRAGMA synchronous = FULL")
        return c

    def _preparar(self) -> None:
        c = self._abrir()
        try:
            versao = c.execute("PRAGMA user_version").fetchone()[0]
            if versao > VERSAO:
                raise RuntimeError(f"Os dados são de uma versão mais nova do Meal Planner ({versao}).")
            if versao == 0:
                c.execute("PRAGMA journal_mode = WAL")
                c.executescript(f"BEGIN; {ESQUEMA} PRAGMA user_version = 1; COMMIT;")
        finally:
            c.close()
        os.chmod(self.arquivo, 0o600)
        if 0 < versao < VERSAO:
            self.fazer_backup(f"antes-da-versao-{VERSAO}")
        self._migrar()

    def _migrar(self) -> None:
        with contextlib.closing(self._abrir()) as c:
            for v in range(c.execute("PRAGMA user_version").fetchone()[0] + 1, VERSAO + 1):
                c.executescript(f"BEGIN; {MIGRACOES[v]} PRAGMA user_version = {v}; COMMIT;")
                if v == 8:  # os ingredientes e a despensa que já existiam viram alimentos
                    nomes = [i["nome"] for r in c.execute("SELECT ingredientes FROM receitas WHERE arquivada = 0 ORDER BY id") for i in json.loads(r[0])]
                    garantir_comidas(c, nomes + [r[0] for r in c.execute("SELECT nome FROM despensa")])

    @contextlib.contextmanager
    def leitura(self):
        atual = getattr(self._local, "conexao", None)
        if atual is not None:  # dentro de uma transação, enxerga o que ela já mudou
            yield atual
            return
        c = self._abrir()
        try:
            yield c
        finally:
            c.close()

    @contextlib.contextmanager
    def escrita(self, simular: bool = False):
        """Tudo ou nada. Com simular=True, desfaz no fim: serve para mostrar o efeito antes de confirmar."""
        atual = getattr(self._local, "conexao", None)
        if atual is not None:
            yield atual
            return
        with self._trava:
            c = self._abrir()
            self._local.conexao = c
            try:
                c.execute("BEGIN IMMEDIATE")
                yield c
                c.execute("ROLLBACK" if simular else "COMMIT")
            except BaseException:
                if c.in_transaction:
                    c.execute("ROLLBACK")
                raise
            finally:
                self._local.conexao = None
                c.close()

    # --- backups -----------------------------------------------------------
    def fazer_backup(self, motivo: str) -> Path:
        base = f"{datetime.now():%Y-%m-%d_%H%M%S}_{motivo}"
        destino, n = self.backups / f"{base}.sqlite", 1
        while destino.exists():
            n += 1
            destino = self.backups / f"{base}-{n}.sqlite"
        parcial = destino.with_suffix(".parcial")
        with self._trava, contextlib.closing(self._abrir()) as origem, contextlib.closing(sqlite3.connect(parcial)) as copia:
            origem.backup(copia)
            # O backup vira um arquivo único, sem depender de "-wal" ao lado.
            copia.execute("PRAGMA journal_mode = DELETE")
        self._conferir(parcial)
        os.chmod(parcial, 0o600)
        parcial.rename(destino)
        # Só os diários são rodados; os feitos antes de uma mudança grande ficam.
        for velho in sorted(self.backups.glob("*_diario.sqlite"))[:-30]:
            velho.unlink()
        return destino

    def backup_diario(self) -> Path | None:
        if any(self.backups.glob(f"{date.today().isoformat()}_*_diario.sqlite")):
            return None
        return self.fazer_backup("diario")

    @staticmethod
    def _conferir(arquivo: Path) -> None:
        try:
            with contextlib.closing(sqlite3.connect(f"file:{arquivo}?mode=ro", uri=True)) as c:
                ok = c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
                versao = c.execute("PRAGMA user_version").fetchone()[0]
        except sqlite3.DatabaseError:
            ok, versao = False, 0
        if not ok or not 1 <= versao <= VERSAO:
            raise ErroRegra("Esse arquivo não é um backup íntegro do Meal Planner. Nada foi alterado.")

    def listar_backups(self) -> list[dict]:
        return [{"nome": a.name, "tamanho": a.stat().st_size} for a in sorted(self.backups.glob("*.sqlite"), reverse=True)]

    def restaurar(self, nome: str) -> Path:
        """Volta a um backup. O estado atual é guardado antes, então dá para desfazer."""
        origem = self.backups / nome
        if Path(nome).name != nome or not nome.endswith(".sqlite") or not origem.is_file():
            raise ErroRegra("Backup não encontrado.", 404)
        self._conferir(origem)
        with self._trava:
            seguranca = self.fazer_backup("antes-de-restaurar")
            with contextlib.closing(sqlite3.connect(origem)) as de, contextlib.closing(self._abrir()) as para:
                de.backup(para)
                para.execute("PRAGMA journal_mode = WAL")
            self._migrar()  # a cópia pode ser de uma versão anterior
        return seguranca
