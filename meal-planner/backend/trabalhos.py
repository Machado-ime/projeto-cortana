"""Fila de tarefas demoradas da IA. Uma por vez, com progresso, cancelamento e resultado gravado."""
import json
import logging
import queue
import threading

from .banco import Banco, ErroRegra, agora

LIMITE_FILA = 3


class Cancelado(Exception):
    pass


class Trabalhos:
    def __init__(self, banco: Banco, funcoes: dict):
        self.db, self.funcoes = banco, funcoes
        self.fila: queue.Queue[int | None] = queue.Queue()
        self.cancelar_ids: set[int] = set()
        with banco.escrita() as c:  # o que estava rodando quando o serviço parou não volta sozinho
            c.execute("UPDATE trabalhos SET estado = 'erro', erro = 'O Meal Planner foi reiniciado no meio. Peça de novo.', terminado_em = ? "
                      "WHERE estado IN ('na fila', 'rodando')", (agora(),))
        self.linha = threading.Thread(target=self._rodar, daemon=True, name="ia")
        self.linha.start()

    def criar(self, tipo: str, entrada: dict) -> dict:
        with self.db.escrita() as c:
            if c.execute("SELECT COUNT(*) FROM trabalhos WHERE estado IN ('na fila', 'rodando')").fetchone()[0] >= LIMITE_FILA:
                raise ErroRegra("A IA local já está ocupada com outros pedidos. Espere terminar ou cancele um deles.", 429)
            tid = c.execute("INSERT INTO trabalhos (tipo, estado, entrada, criado_em) VALUES (?, 'na fila', ?, ?)",
                            (tipo, json.dumps(entrada, ensure_ascii=False), agora())).lastrowid
        self.fila.put(tid)
        return self.ver(tid)

    def ver(self, tid: int) -> dict:
        with self.db.leitura() as c:
            r = c.execute("SELECT * FROM trabalhos WHERE id = ?", (tid,)).fetchone()
        if not r:
            raise ErroRegra("Trabalho não encontrado.", 404)
        d = dict(r)
        d["entrada"], d["resultado"] = json.loads(d["entrada"]), json.loads(d["resultado"]) if d["resultado"] else None
        return d

    def ativos(self) -> list[dict]:
        with self.db.leitura() as c:
            return [dict(r) for r in c.execute("SELECT id, tipo, estado, progresso, criado_em FROM trabalhos WHERE estado IN ('na fila', 'rodando') ORDER BY id")]

    def cancelar(self, tid: int) -> dict:
        t = self.ver(tid)
        if t["estado"] in ("na fila", "rodando"):
            self.cancelar_ids.add(tid)
            if t["estado"] == "na fila":
                self._gravar(tid, estado="cancelado", terminado_em=agora())
            else:
                self._gravar(tid, progresso="Cancelando ao fim da etapa atual")
        return self.ver(tid)

    def _gravar(self, tid: int, **campos) -> None:
        with self.db.escrita() as c:
            c.execute(f"UPDATE trabalhos SET {','.join(k + '=?' for k in campos)} WHERE id = ?", (*campos.values(), tid))

    def _rodar(self) -> None:
        while (tid := self.fila.get()) is not None:
            t = self.ver(tid)
            if t["estado"] != "na fila":
                continue

            def avisar(texto: str) -> None:
                if tid in self.cancelar_ids:
                    raise Cancelado
                self._gravar(tid, progresso=texto)

            try:
                self._gravar(tid, estado="rodando")
                resultado = self.funcoes[t["tipo"]](avisar=avisar, **t["entrada"])
                self._gravar(tid, estado="pronto", progresso="", resultado=json.dumps(resultado, ensure_ascii=False), terminado_em=agora())
            except Cancelado:
                self._gravar(tid, estado="cancelado", progresso="", terminado_em=agora())
            except ErroRegra as e:
                self._gravar(tid, estado="erro", erro=str(e), terminado_em=agora())
            except Exception:
                logging.exception("trabalho %s falhou", tid)
                self._gravar(tid, estado="erro", erro="Algo inesperado falhou. O detalhe está no registro do serviço.", terminado_em=agora())
            finally:
                self.cancelar_ids.discard(tid)

    def parar(self) -> None:
        self.fila.put(None)
