"""Testes dos vencimentos. Rodar com: python3 -m unittest discover vencimentos"""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

import vencimentos as v

HOJE = date(2026, 12, 22)


def novo(data, repete="nao", hoje=HOJE):
    dados = {"proximo": 1, "itens": []}
    return dados, v.adicionar(dados, "Seguro", data, repete, hoje)


def simular(dados, inicio, dias, desligado=()):
    """Passa os dias um a um, dando os avisos, e devolve (dia, chave)."""
    dados_no_arquivo = json.dumps(dados)
    saidos = []
    for n in range(dias):
        dia = inicio + timedelta(days=n)
        if dia in desligado:
            continue
        dados = json.loads(dados_no_arquivo)  # como se reiniciasse todo dia
        for item in dados["itens"]:
            for aviso in v.avisos_pendentes(item, dia):
                saidos.append((dia.isoformat(), aviso["chave"], aviso["faltam"]))
                v.marcar_avisado(dados, item["numero"], aviso["chave"])
            assert v.avisos_pendentes(item, dia) == []  # no mesmo dia não repete
        dados_no_arquivo = json.dumps(dados)
    return saidos


class Datas(unittest.TestCase):
    def proximas(self, data, repete, vezes):
        _, item = novo(data, repete)
        return [v.ocorrencia(item, n).strftime("%d/%m/%Y") for n in range(vezes)]

    def test_dia_31_volta_a_ser_31(self):
        self.assertEqual(
            self.proximas("31/12/2026", "mensal", 5),
            ["31/12/2026", "31/01/2027", "28/02/2027", "31/03/2027", "30/04/2027"],
        )

    def test_29_de_fevereiro(self):
        self.assertEqual(
            self.proximas("29/02/2024", "anual", 5),
            ["29/02/2024", "28/02/2025", "28/02/2026", "28/02/2027", "29/02/2028"],
        )

    def test_ultima_e_proxima_batem_com_a_conta_simples(self):
        for data, repete in [("31/01/2024", "mensal"), ("29/02/2024", "anual"),
                             ("30/11/2025", "mensal"), ("01/01/2026", "anual")]:
            _, item = novo(data, repete)
            todas = [v.ocorrencia(item, n) for n in range(80)]
            for n in range(800):
                dia = date(2026, 1, 1) + timedelta(days=n)
                esperado = (
                    max((d for d in todas if d < dia), default=None),
                    min(d for d in todas if d >= dia),
                )
                self.assertEqual(v.ultima_e_proxima(item, dia), esperado, (data, dia))


class Avisos(unittest.TestCase):
    def test_unico_avisa_30_e_2_dias_antes(self):
        dados, _ = novo("14/03/2027")
        self.assertEqual(simular(dados, HOJE, 200), [
            ("2027-02-12", "2027-03-14/30", 30),
            ("2027-03-12", "2027-03-14/2", 2),
        ])

    def test_mensal_no_fim_do_mes(self):
        dados, _ = novo("31/12/2026", "mensal")
        self.assertEqual(simular(dados, HOJE, 100), [
            ("2026-12-29", "2026-12-31/2", 2),
            ("2027-01-29", "2027-01-31/2", 2),
            ("2027-02-26", "2027-02-28/2", 2),
            ("2027-03-29", "2027-03-31/2", 2),
        ])

    def test_anual_em_29_de_fevereiro(self):
        dados, _ = novo("29/02/2024", "anual")
        self.assertEqual(simular(dados, HOJE, 700), [
            ("2027-02-26", "2027-02-28/2", 2),
            ("2028-02-27", "2028-02-29/2", 2),
        ])

    def test_desligado_avisa_na_volta(self):
        def fora(inicio, dias):
            return {inicio + timedelta(days=n) for n in range(dias)}

        dados, _ = novo("14/03/2027")
        # Volta faltando 1 dia: um aviso só, e não os de 30 e 2 juntos.
        self.assertEqual(simular(dados, HOJE, 200, fora(date(2027, 2, 1), 40)),
                         [("2027-03-13", "2027-03-14/2", 1)])
        # Volta depois de vencido.
        self.assertEqual(simular(dados, HOJE, 200, fora(date(2027, 3, 1), 18))[1:],
                         [("2027-03-19", "2027-03-14/2", -5)])
        # Mensal: perdeu um e já está perto do outro. Saem os dois.
        dados, _ = novo("10/01/2027", "mensal")
        self.assertEqual(simular(dados, HOJE, 60, fora(date(2027, 1, 7), 33)), [
            ("2027-02-09", "2027-01-10/2", -30),
            ("2027-02-09", "2027-02-10/2", 1),
        ])

    def test_cadastrado_em_cima_da_hora(self):
        dados, _ = novo("01/01/2027")  # faltam 10 dias: só o aviso de 2
        self.assertEqual(simular(dados, HOJE, 60), [("2026-12-30", "2027-01-01/2", 2)])
        dados, _ = novo("23/12/2026")
        self.assertEqual(simular(dados, HOJE, 60), [("2026-12-22", "2026-12-23/2", 1)])

    def test_repetido_com_inicio_antigo_nao_avisa_o_passado(self):
        dados, _ = novo("20/01/2020", "mensal")
        self.assertEqual(simular(dados, HOJE, 30), [("2027-01-18", "2027-01-20/2", 2)])

    def test_registro_antigo_nao_reabre_aviso(self):
        dados, item = novo("14/03/2027")
        v.marcar_avisado(dados, 1, "2027-03-14/2")
        v.marcar_avisado(dados, 1, "2027-03-14/30")
        self.assertEqual(item["avisado"], "2027-03-14/2")
        for ruim in ["", "x/2", "2027-03-14"]:
            with self.subTest(ruim), self.assertRaises(ValueError):
                v.marcar_avisado(dados, 1, ruim)


class Lista(unittest.TestCase):
    def test_recusados(self):
        for nome, data, repete in [
            ("", "14/03", "nao"), ("x", "01/12/2026", "nao"), ("x", "31/02", "nao"),
            ("x", "29/02", "anual"), ("RG 12.345.678-9", "14/03", "nao"),
            ("Cartão 1234 5678", "14/03", "mensal"),
        ]:
            with self.subTest((nome, data)), self.assertRaises(ValueError):
                v.adicionar({"proximo": 1, "itens": []}, nome, data, repete, HOJE)

    def test_nome_com_ano_e_aceito(self):
        v.adicionar({"proximo": 1, "itens": []}, "IPVA 2027", "10/01", "nao", HOJE)

    def test_proximos_e_textos(self):
        dados = {"proximo": 1, "itens": []}
        for nome, data, repete in [("Longe", "14/03", "nao"), ("Conta", "05/01", "mensal"),
                                   ("Hoje", "22/12", "anual"), ("Fora", "06/01", "nao")]:
            v.adicionar(dados, nome, data, repete, HOJE)
        self.assertEqual(v.montar(v.proximos(dados, 14, HOJE), HOJE, "").splitlines(), [
            "[3] Hoje (ter 22/12/2026, anual): vence hoje",
            "[2] Conta (ter 05/01/2027, mensal): faltam 14 dias",
        ])
        depois = date(2027, 3, 15)
        self.assertIn("[1] Longe (dom 14/03/2027): venceu há 1 dia",
                      v.montar(v.proximos(dados, 14, depois), depois, ""))


class Comandos(unittest.TestCase):
    def test_ciclo_pelo_terminal(self):
        with tempfile.TemporaryDirectory() as pasta:
            arquivo = Path(pasta) / "dados" / "v.json"

            def rodar(*argumentos):
                return subprocess.run(
                    [sys.executable, v.__file__, *argumentos],
                    env={**os.environ, "CORTANA_VENCIMENTOS": str(arquivo)},
                    capture_output=True, text=True,
                )

            self.assertIn("Nenhum", rodar("listar").stdout)
            self.assertFalse(arquivo.exists())
            self.assertIn("[1] Seguro", rodar("adicionar", "Seguro", "14/03/2099").stdout)
            self.assertIn("Removido: [1]", rodar("remover", "1").stdout)
            # O número de um item removido não volta.
            self.assertIn("[2]", rodar("adicionar", "Conta", "hoje", "--repete", "mensal").stdout)
            aviso = json.loads(rodar("avisos").stdout)[0]
            self.assertIn("vence hoje", aviso["texto"])
            rodar("avisado", "2", aviso["chave"])
            self.assertEqual(rodar("avisos").stdout, "[]\n")
            antes = arquivo.read_text()
            for pedido in [("remover", "9"), ("adicionar", "x", "31/02"), ("avisado", "2", "x")]:
                resultado = rodar(*pedido)
                self.assertNotEqual(resultado.returncode, 0)
                self.assertNotIn("Traceback", resultado.stderr)
            self.assertEqual(arquivo.read_text(), antes)
            arquivo.write_text("{quebrado")
            self.assertIn("danificado", rodar("listar").stderr)


if __name__ == "__main__":
    unittest.main()
