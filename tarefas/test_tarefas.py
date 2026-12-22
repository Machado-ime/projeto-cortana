"""Testes da lista de tarefas. Rodar com: python3 -m unittest discover tarefas

Cada teste confere uma regra. Se uma mudança futura quebrar algo, eles avisam.
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta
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


AGORA = datetime(2026, 12, 19, 10, 0)  # o mesmo sábado, às 10h


class Lembretes(unittest.TestCase):
    def setUp(self):
        self.lista = []
        t.adicionar(self.lista, "Ligar", None)

    def vencidos(self, agora):
        return [a["lembrete"] for a in t.lembretes_vencidos(self.lista, agora)]

    def test_momentos(self):
        for texto, esperado in [
            ("hoje 14:30", datetime(2026, 12, 19, 14, 30)),
            ("Amanhã às 9h", datetime(2026, 12, 20, 9)),
            ("sexta-feira 9h05", datetime(2026, 12, 25, 9, 5)),
            ("10/01 08:00", datetime(2027, 1, 10, 8)),
            ("25/12/2026 00:00", datetime(2026, 12, 25)),
        ]:
            with self.subTest(texto):
                self.assertEqual(t.entender_momento(texto, AGORA), esperado)

    def test_momentos_recusados(self):
        for texto in [
            "hoje", "14:30", "hoje 9", "hoje 24:00", "hoje 14:60", "hoje 9h",
            "hoje 10:00", "31/02 10:00", "01/12/2026 10:00", "", "hoje 14:3",
        ]:
            with self.subTest(texto), self.assertRaises(ValueError):
                t.entender_momento(texto, AGORA)

    def test_avisa_uma_vez_e_volta_a_valer_quando_adiado(self):
        t.lembrar(self.lista, 1, datetime(2026, 12, 19, 14, 0))
        self.assertEqual(self.vencidos(datetime(2026, 12, 19, 13, 59)), [])
        depois = datetime(2026, 12, 19, 14, 0, 50)
        self.assertEqual(self.vencidos(depois), ["2026-12-19T14:00"])
        # Sem registrar, continua pendente: uma queda no meio não perde o aviso.
        self.assertEqual(self.vencidos(depois), ["2026-12-19T14:00"])
        self.assertTrue(t.marcar_avisado(self.lista, 1, "2026-12-19T14:00"))
        self.assertEqual(self.vencidos(AGORA + timedelta(days=9)), [])
        t.adiar(self.lista, 1, 1, depois)
        self.assertEqual(self.vencidos(depois), [])
        self.assertEqual(self.vencidos(datetime(2026, 12, 19, 14, 1)), ["2026-12-19T14:01"])

    def test_registro_atrasado_nao_apaga_o_adiamento(self):
        t.lembrar(self.lista, 1, datetime(2026, 12, 19, 14, 0))
        t.adiar(self.lista, 1, 10, datetime(2026, 12, 19, 14, 2))
        self.assertFalse(t.marcar_avisado(self.lista, 1, "2026-12-19T14:00"))
        self.assertEqual(self.vencidos(datetime(2026, 12, 19, 14, 12)), ["2026-12-19T14:12"])

    def test_adiar_antes_da_hora_soma_ao_lembrete(self):
        t.lembrar(self.lista, 1, datetime(2026, 12, 19, 14, 0))
        t.adiar(self.lista, 1, 60, AGORA)
        self.assertEqual(self.lista[0]["lembrete"], "2026-12-19T15:00")

    def test_concluida_nao_avisa_nem_depois_de_reaberta(self):
        t.lembrar(self.lista, 1, datetime(2026, 12, 19, 14, 0))
        t.marcar(self.lista, 1, True, AGORA)
        depois = AGORA + timedelta(days=1)
        self.assertEqual(self.vencidos(depois), [])
        with self.assertRaises(ValueError):
            t.lembrar(self.lista, 1, depois)
        t.marcar(self.lista, 1, False, depois)
        self.assertEqual(self.vencidos(depois), [])

    def test_sem_lembrete(self):
        for minutos in (10, 0, -5):
            with self.subTest(minutos), self.assertRaises(ValueError):
                t.adiar(self.lista, 1, minutos, AGORA)
        t.lembrar(self.lista, 1, AGORA)
        t.tirar_lembrete(self.lista, 1)
        self.assertEqual(self.vencidos(AGORA), [])

    def test_o_lembrete_nao_muda_a_saida_de_listar(self):
        antes = t.montar_lista(self.lista, SABADO)
        t.lembrar(self.lista, 1, AGORA)
        self.assertEqual(t.montar_lista(self.lista, SABADO), antes)


class DataDeConclusao(unittest.TestCase):
    def test_guarda_ao_concluir_e_apaga_ao_reabrir(self):
        lista = []
        t.adicionar(lista, "x", None)
        t.marcar(lista, 1, True, AGORA)
        t.marcar(lista, 1, True, AGORA + timedelta(days=3))  # repetir não muda
        self.assertEqual(lista[0]["concluida_em"], "2026-12-19")
        t.marcar(lista, 1, False, AGORA)
        self.assertNotIn("concluida_em", lista[0])

    def test_ultimos_dias_e_concluida_antiga_sem_data(self):
        lista = []
        for nome, dias in [("hoje", 0), ("limite", 6), ("fora", 7)]:
            n = t.adicionar(lista, nome, None)["numero"]
            t.marcar(lista, n, True, AGORA - timedelta(days=dias))
        lista.append({"numero": 9, "descricao": "antiga", "prazo": None, "concluida": True})
        texto = t.montar_concluidas(lista, 7, SABADO)
        self.assertEqual(
            texto,
            "dom 13/12/2026  [2] limite\nsab 19/12/2026  [1] hoje\n\n"
            "Sem data de conclusão, fora da conta: 1.",
        )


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

    def test_lembrete_pelo_terminal_com_lista_antiga(self):
        self.arquivo.parent.mkdir()
        antiga = {"numero": 4, "descricao": "Antiga", "prazo": None, "concluida": False}
        self.arquivo.write_text(json.dumps([antiga]))
        self.assertEqual(self.rodar("listar").stdout, "SEM PRAZO\n  [4] Antiga\n")
        self.assertEqual(self.rodar("vencidos").stdout, "[]\n")
        saida = self.rodar("lembrar", "4", "25/12/2099 14:30").stdout
        self.assertEqual(saida, "Lembrete: sex 25/12/2099 14:30  [4] Antiga\n")
        self.assertIn("15:30", self.rodar("adiar", "4", "60").stdout)
        self.assertIn("15:30", self.rodar("lembretes").stdout)
        self.assertIn("mudou", self.rodar("avisado", "4", "2099-12-25T14:30").stdout)
        self.assertIn("registrado", self.rodar("avisado", "4", "2099-12-25T15:30").stdout)
        self.assertIn("Sem lembrete", self.rodar("tirar-lembrete", "4").stdout)
        self.assertEqual(json.loads(self.arquivo.read_text()), [antiga])

    def test_adicionar_com_lembrete_grava_tudo_ou_nada(self):
        ruim = self.rodar("adicionar", "x", "--lembrete", "01/01/2020 10:00")
        self.assertIn("já passou", ruim.stderr)
        self.assertFalse(self.arquivo.exists())
        saida = self.rodar("adicionar", "Ligar", "--lembrete", "25/12/2099 9h").stdout
        self.assertEqual(saida, "Adicionada: [1] Ligar\nLembrete: sex 25/12/2099 09:00\n")

    def test_mudancas_ao_mesmo_tempo_nao_se_perdem(self):
        ambiente = {**os.environ, "CORTANA_TAREFAS": str(self.arquivo)}
        juntos = [
            subprocess.Popen(
                [sys.executable, t.__file__, "adicionar", f"t{i}"],
                env=ambiente, stdout=subprocess.DEVNULL,
            )
            for i in range(12)
        ]
        for processo in juntos:
            self.assertEqual(processo.wait(), 0)
        numeros = [x["numero"] for x in json.loads(self.arquivo.read_text())]
        self.assertEqual(numeros, list(range(1, 13)))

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
