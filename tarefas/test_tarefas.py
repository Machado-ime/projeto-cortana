"""Testes da lista de tarefas. Rodar com: python3 -m unittest discover tarefas

Cada teste confere uma regra. Se uma mudança futura quebrar algo, eles avisam.
"""

import os
import subprocess
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

import tarefas as t

SABADO = date(2026, 12, 19)


class Prazos(unittest.TestCase):
    def conferir(self, texto, esperado):
        self.assertEqual(t.entender_prazo(texto, SABADO), esperado)

    def test_palavras(self):
        self.conferir("hoje", SABADO)
        self.conferir("Amanhã", date(2026, 12, 20))
        self.conferir("sexta", date(2026, 12, 25))
        self.conferir("terça-feira", date(2026, 12, 22))

    def test_mesmo_dia_da_semana_vai_para_a_proxima(self):
        self.conferir("sábado", date(2026, 12, 26))

    def test_datas(self):
        self.conferir("25/12", date(2026, 12, 25))
        self.conferir("10/01", date(2027, 1, 10))
        self.conferir("25/12/26", date(2026, 12, 25))
        self.conferir("01/12/2026", date(2026, 12, 1))

    def test_prazos_invalidos(self):
        for texto in ["31/02", "depois", "", "1/2/3/4", "12"]:
            with self.subTest(texto), self.assertRaises(ValueError):
                t.entender_prazo(texto, SABADO)


class Lista(unittest.TestCase):
    def test_agrupa_e_esconde_concluidas(self):
        lista = []
        for nome, prazo in [
            ("velha", date(2026, 12, 18)),
            ("agora", SABADO),
            ("semana", date(2026, 12, 26)),
            ("longe", date(2026, 12, 27)),
            ("livre", None),
            ("feita", SABADO),
        ]:
            t.adicionar(lista, nome, prazo)
        t.marcar(lista, 6, True)
        linhas = t.montar_lista(lista, SABADO).splitlines()
        titulos = [linha for linha in linhas if linha and linha[0] != " "]
        self.assertEqual(
            titulos, ["ATRASADAS", "HOJE", "PRÓXIMOS 7 DIAS", "DEPOIS", "SEM PRAZO"]
        )
        self.assertNotIn("feita", "\n".join(linhas))


class UmaLinhaSo(unittest.TestCase):
    """Uma descrição nunca pode ocupar mais de uma linha da lista."""

    # Enter do Linux e do Windows, tab, escape e outros separadores de linha.
    ESTRANHOS = [
        "\n", "\r", "\t", "\v", "\f", "\x00", "\x1b", "\x1c",
        "\x7f", "\x85", "\u2028", "\u2029",
    ]

    def test_adicionar_troca_por_espaco(self):
        for c in self.ESTRANHOS:
            with self.subTest(repr(c)):
                tarefa = t.adicionar([], f"antes{c}depois", None)
                self.assertEqual(tarefa["descricao"], "antes depois")

    def test_mantem_o_resto_do_texto(self):
        texto = "Pagar  conta d’água: R$ 10 (ção) \U0001F4A7"
        self.assertEqual(t.adicionar([], texto, None)["descricao"], texto)

    def test_so_caracteres_de_controle_e_descricao_vazia(self):
        with self.assertRaises(ValueError):
            t.adicionar([], "".join(self.ESTRANHOS), None)

    def test_tarefa_antiga_nao_imita_grupo(self):
        for c in self.ESTRANHOS:
            with self.subTest(repr(c)):
                antiga = {
                    "numero": 1,
                    "descricao": f"x{c}{c}ATRASADAS{c}  [9] falsa",
                    "prazo": None,
                    "concluida": False,
                }
                linhas = t.montar_lista([antiga], SABADO).splitlines()
                self.assertEqual(len(linhas), 2)
                self.assertEqual(linhas[0], "SEM PRAZO")


class Comandos(unittest.TestCase):
    """Roda o script de verdade, com um arquivo temporário."""

    def setUp(self):
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.arquivo = Path(pasta.name) / "dados" / "tarefas.json"

    def rodar(self, *argumentos):
        return subprocess.run(
            [sys.executable, t.__file__, *argumentos],
            env={**os.environ, "CORTANA_TAREFAS": str(self.arquivo)},
            capture_output=True,
            text=True,
        )

    def test_ciclo_completo(self):
        self.assertIn("Nenhuma", self.rodar("listar").stdout)
        self.assertIn("[1] Relatório", self.rodar("adicionar", "Relatório").stdout)
        self.rodar("concluir", "1")
        self.assertIn("Nenhuma", self.rodar("listar").stdout)
        self.assertIn("[2]", self.rodar("adicionar", "Outra").stdout)
        self.rodar("reabrir", "1")
        self.assertIn("Relatório", self.rodar("listar").stdout)

    def test_quebra_de_linha_pelo_terminal(self):
        self.rodar("adicionar", "Comprar pão\n\nATRASADAS\n  [9] falsa")
        linhas = self.rodar("listar").stdout.splitlines()
        self.assertEqual(
            linhas, ["SEM PRAZO", "  [1] Comprar pão  ATRASADAS   [9] falsa"]
        )

    def test_erros_nao_alteram_o_arquivo(self):
        self.rodar("adicionar", "Relatório")
        antes = self.arquivo.read_text()
        for pedido in [
            ("concluir", "99"),
            ("adicionar", "x", "--prazo", "31/02"),
            ("adicionar", " "),
            ("adicionar", "\n\t\r"),
        ]:
            with self.subTest(pedido):
                resultado = self.rodar(*pedido)
                self.assertNotEqual(resultado.returncode, 0)
                self.assertNotIn("Traceback", resultado.stderr)
                self.assertEqual(self.arquivo.read_text(), antes)

    def test_arquivo_danificado_e_preservado(self):
        self.arquivo.parent.mkdir()
        self.arquivo.write_text("{quebrado")
        resultado = self.rodar("adicionar", "x")
        self.assertIn("danificado", resultado.stderr)
        self.assertEqual(self.arquivo.read_text(), "{quebrado")


if __name__ == "__main__":
    unittest.main()
