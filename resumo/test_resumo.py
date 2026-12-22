"""Testes do resumo, com dados inventados e sem internet.

Rodar com: python3 -m unittest discover resumo
"""

import json
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path
from unittest import mock

import resumo as r

HOJE = date(2026, 12, 22)
AGORA = datetime(2026, 12, 22, 7, 5)


def previsao(**mudancas):
    dia = {"time": ["2026-12-22"], "weather_code": [61], "temperature_2m_max": [30.4],
           "temperature_2m_min": [20.6], "precipitation_probability_max": [80]}
    return {"daily": {**dia, **mudancas}}


class Juntar(unittest.TestCase):
    def test_uma_fonte_que_falha_aparece_e_nao_derruba_as_outras(self):
        def quebrada():
            raise r.Falha("sem internet")
        texto = r.montar(AGORA, [("AGENDA", quebrada), ("TAREFAS", lambda: "Nenhuma tarefa aberta.")])
        self.assertIn("AGORA: terça, 22/12/2026 07:05", texto)
        self.assertIn("== AGENDA (FALHOU) ==\nNão foi lida: sem internet", texto)
        self.assertIn("== TAREFAS (lida) ==\nNenhuma tarefa aberta.", texto)

    def test_script_que_termina_com_erro_vira_falha(self):
        with tempfile.TemporaryDirectory() as pasta:
            (Path(pasta) / "x.py").write_text("import sys; sys.exit('Não deu para ler a agenda')")
            with mock.patch.object(r, "PROJETO", Path(pasta)):
                with self.assertRaisesRegex(r.Falha, "Não deu para ler a agenda"):
                    r.rodar("x.py", "hoje")


class Clima(unittest.TestCase):
    def ler(self, resposta):
        with tempfile.TemporaryDirectory() as pasta:
            arquivo = Path(pasta) / "cidade.json"
            arquivo.write_text(json.dumps({"nome": "Cidade X", "latitude": 1, "longitude": 2}))
            with mock.patch.object(r, "CIDADE", arquivo), mock.patch.object(r, "buscar", return_value=resposta):
                return r.clima(HOJE)

    def test_previsao_vira_frase(self):
        self.assertEqual(self.ler(previsao()),
                         "Cidade X: chuva fraca, mínima 21 °C, máxima 30 °C, chance de chuva 80%")

    def test_previsao_de_outro_dia_ou_quebrada_e_falha(self):
        for ruim in (previsao(time=["2026-12-21"]), previsao(temperature_2m_max=[None]), {}, {"daily": {}}):
            with self.assertRaises(r.Falha):
                self.ler(ruim)

    def test_sem_cidade_configurada(self):
        with mock.patch.object(r, "CIDADE", Path("/nao/existe")), self.assertRaisesRegex(r.Falha, "cidade"):
            r.clima(HOJE)


class Cidade(unittest.TestCase):
    DUAS = [{"name": "X", "admin1": "Goiás"}, {"name": "X", "admin1": "Paraná"}]

    def test_nome_repetido_exige_o_estado(self):
        with self.assertRaisesRegex(r.Falha, "Goiás, Paraná"):
            r.escolher(self.DUAS, "")
        self.assertEqual(r.escolher(self.DUAS, "paraná")["admin1"], "Paraná")
        with self.assertRaises(r.Falha):
            r.escolher(self.DUAS, "Bahia")


if __name__ == "__main__":
    unittest.main()
