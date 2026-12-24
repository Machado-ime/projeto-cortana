"""Testes do resumo, com dados inventados e sem internet.

Rodar com: python3 -m unittest discover resumo
"""

import json
import os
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


    def test_a_manha_com_os_scripts_de_verdade_e_dados_inventados(self):
        hoje, agora = date.today().isoformat(), datetime.now()
        with tempfile.TemporaryDirectory() as pasta:
            tarefa = {"numero": 1, "descricao": "Ligar para a oficina", "prazo": None, "concluida": False,
                      "lembrete": f"{hoje}T14:30"}
            conta = {"numero": 1, "nome": "Conta de luz", "data": hoje, "repete": "mensal",
                     "criado": hoje, "avisado": None}
            (Path(pasta) / "t.json").write_text(json.dumps([tarefa]))
            (Path(pasta) / "v.json").write_text(json.dumps({"proximo": 2, "itens": [conta]}))
            falsos = {"CORTANA_TAREFAS": f"{pasta}/t.json", "CORTANA_AGENDA": f"{pasta}/nao-existe",
                      "CORTANA_VENCIMENTOS": f"{pasta}/v.json"}
            with mock.patch.dict(os.environ, falsos), mock.patch.object(r, "clima", lambda hoje: "Cidade X: chuva"):
                texto = r.manha(agora)
        titulos = [linha for linha in texto.splitlines() if linha.startswith("==")]
        self.assertEqual(titulos, ["== AGENDA DE HOJE (FALHOU) ==", "== TAREFAS ABERTAS (lida) ==",
                                   "== LEMBRETES DE HOJE (lida) ==", "== VENCIMENTOS EM 7 DIAS (lida) ==",
                                   "== CLIMA DE HOJE (lida) =="])
        for trecho in ("14:30  [1] Ligar para a oficina", "[1] Conta de luz", "vence hoje", "Cidade X: chuva"):
            self.assertIn(trecho, texto)


DOMINGO = datetime(2026, 12, 27, 19, 0)

LISTA = """ATRASADAS
  [1] Velha (prazo: sex 25/12/2026)

PRÓXIMOS 7 DIAS
  [2] Prova (prazo: dom 03/01/2027)

DEPOIS
  [3] Longe (prazo: seg 04/01/2027)

SEM PRAZO
  [4] Livre"""

MES = """Período: 27/12/2026 a 25/01/2027

DOM 27/12 (hoje)
  20:00-21:00  Jantar

DOM 03/01
  dia todo     Viagem  [Rio]

SEG 04/01
  08:00-09:00  Fora do período"""


class Semana(unittest.TestCase):
    def montar(self, **mudancas):
        """Respostas inventadas no lugar dos scripts. Uma exceção vira falha."""
        saidas = {"concluidas": "sab 26/12/2026  [5] Feita", "listar": LISTA,
                  "mes": MES, "proximos": "Nada vence em 14 dias.", **mudancas}

        def rodar(_script, comando, *_resto):
            if isinstance(saidas[comando], Exception):
                raise saidas[comando]
            return saidas[comando]

        with mock.patch.object(r, "rodar", rodar):
            return r.semana(DOMINGO)

    def test_completo_com_virada_de_ano(self):
        self.assertEqual(self.montar(), """RESUMO DA SEMANA: domingo, 27/12/2026

== CONCLUÍDAS NOS ÚLTIMOS 7 DIAS ==
sab 26/12/2026  [5] Feita

== TAREFAS ABERTAS ==
ATRASADAS
  [1] Velha (prazo: sex 25/12/2026)
PRÓXIMOS 7 DIAS
  [2] Prova (prazo: dom 03/01/2027)
Outras abertas, para depois ou sem prazo: 2.

== AGENDA: HOJE E PRÓXIMOS 7 DIAS ==
DOM 27/12 (hoje)
  20:00-21:00  Jantar
DOM 03/01
  dia todo     Viagem  [Rio]

== VENCIMENTOS EM 14 DIAS ==
Nada vence em 14 dias.""")

    def test_cada_falha_aparece_e_nao_derruba_o_resto(self):
        for comando in ("concluidas", "listar", "mes", "proximos"):
            with self.subTest(comando):
                texto = self.montar(**{comando: r.Falha("sem internet")})
                self.assertEqual(texto.count("FALHOU, não foi lida: sem internet"), 1)
                self.assertEqual(texto.count("== "), 4)

    def test_vazio_e_diferente_de_formato_inesperado(self):
        vazio = "Período: x\n\nNenhum compromisso nesse período."
        self.assertIn("PRÓXIMOS 7 DIAS ==\nNenhum compromisso.", self.montar(mes=vazio))
        self.assertIn("ABERTAS ==\nNenhuma tarefa aberta.", self.montar(listar="Nenhuma tarefa aberta."))
        self.assertIn("Nenhuma atrasada", self.montar(listar="SEM PRAZO\n  [4] Livre"))
        for ruim in ({"mes": "outra coisa"}, {"mes": ""}, {"listar": "GRUPO NOVO\n  [1] x"}):
            with self.subTest(ruim):
                self.assertIn("formato inesperado", self.montar(**ruim))

    def test_aviso_da_agenda_nao_some(self):
        aviso = "Aviso: pulei um compromisso que não consegui entender."
        self.assertIn(aviso, self.montar(mes=MES + "\n" + aviso))
        texto = self.montar(mes="Período: x\n\nNenhum compromisso nesse período.\n" + aviso)
        self.assertIn("Nenhum compromisso.\n" + aviso, texto)

    def test_com_os_scripts_de_verdade_e_dados_inventados(self):
        with tempfile.TemporaryDirectory() as pasta:
            hoje = date.today().isoformat()
            tarefas = [
                {"numero": 1, "descricao": "Feita", "prazo": None, "concluida": True, "concluida_em": hoje},
                {"numero": 2, "descricao": "Para hoje", "prazo": hoje, "concluida": False},
            ]
            (Path(pasta) / "t.json").write_text(json.dumps(tarefas))
            falsos = {"CORTANA_TAREFAS": f"{pasta}/t.json", "CORTANA_AGENDA": f"{pasta}/nao-existe",
                      "CORTANA_VENCIMENTOS": f"{pasta}/v.json"}
            with mock.patch.dict(os.environ, falsos):
                texto = r.semana(datetime.now())
        for trecho in ("[1] Feita", "HOJE\n  [2] Para hoje", "Nada vence em 14 dias.",
                       "FALHOU, não foi lida: A agenda ainda não foi configurada"):
            self.assertIn(trecho, texto)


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
