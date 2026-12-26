"""Testes da escrita na agenda, com compromissos inventados e um Google de mentira."""

import contextlib
import io
import json
import os
import tempfile
import unittest
import urllib.error
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest import mock
from zoneinfo import ZoneInfo

os.environ["CORTANA_AGENDA_GOOGLE"] = os.environ["CORTANA_GMAIL"] = "/nao-existe"

import agenda as a
import agenda_google as g

BRASIL = ZoneInfo("America/Sao_Paulo")


def evento(codigo="evento1", de="2027-03-01T14:00:00-03:00", ate="2027-03-01T15:00:00-03:00", **mais):
    chave = "date" if len(de) == 10 else "dateTime"
    return {"id": codigo, "etag": f'"{codigo}"', "summary": "Reunião", "start": {chave: de}, "end": {chave: ate}, "organizer": {"self": True}, **mais}


AULA = evento("aulas", "2027-02-01T08:00:00-03:00", "2027-02-01T10:00:00-03:00", summary="Aula", recurrence=["EXDATE;TZID=X:20270208T080000", "RRULE:FREQ=WEEKLY;COUNT=20;BYDAY=MO"])
UMA = evento("aulas_20270301T110000Z", "2027-03-01T08:00:00-03:00", "2027-03-01T10:00:00-03:00", summary="Aula", recurringEventId="aulas", originalStartTime={"dateTime": "2027-03-01T08:00:00-03:00"})


class Escrita(unittest.TestCase):
    def setUp(self):
        self.eventos, self.pedidos = [], []

        def pedir(metodo, caminho, corpo=None, versao=None, ficha=None):
            self.pedidos.append((metodo, caminho, corpo, versao))
            if metodo != "GET":
                return {}
            if "/events?" in caminho:
                return {"items": self.eventos}
            return next(e for e in [*self.eventos, AULA] if caminho.endswith("/" + e["id"]))

        for nome, valor in (("pedir", pedir), ("ficha_nova", lambda: "f")):
            p = mock.patch.object(g, nome, valor)
            p.start()
            self.addCleanup(p.stop)

    def conferir(self, **m):
        saida = io.StringIO()
        with contextlib.redirect_stdout(saida):
            g.conferir(json.dumps(m), BRASIL)
        self.assertTrue(all(p[0] == "GET" for p in self.pedidos))  # conferir nunca grava
        return json.loads(saida.getvalue())

    def test_criar_com_conflito_repeticao_e_local(self):
        self.eventos = [evento(), evento("livre", transparency="transparent")]
        p = self.conferir(acao="criar", titulo="Treino\n", inicio="01/03/2027 14:30", fim="01/03/2027 15:30", local="Ginásio", repete={"cada": "semana", "dias": ["qua", "seg"], "ate": "31/03/2027"})
        self.assertEqual(p["texto"].split("\n"), ["Treino", "seg 01/03/2027, das 14:30 às 15:30", "Local: Ginásio", "Repete toda semana: seg, qua, até 31/03/2027",
                                                 "Conflito: Reunião (seg 01/03/2027, das 14:00 às 15:00)"])
        self.assertEqual(p["corpo"]["recurrence"], ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270401T025959Z"])
        self.assertEqual((p["corpo"]["start"]["dateTime"], p["corpo"]["start"]["timeZone"]), ("2027-03-01T14:30:00", "America/Sao_Paulo"))
        self.assertRegex(p["corpo"]["id"], "^[0-9a-f]{32}$")

    def test_criar_dia_inteiro_e_datas_ruins(self):
        p = self.conferir(acao="criar", titulo="Viagem", inicio="01/03/2027", fim="03/03/2027")
        self.assertEqual((p["corpo"]["start"]["date"], p["corpo"]["end"]["date"]), ("2027-03-01", "2027-03-04"))
        self.assertIn("já passou", self.conferir(acao="criar", titulo="x", inicio="01/03/2020 10:00", fim="01/03/2020 11:00")["texto"])
        for ruim in ({"inicio": "31/02/2027 10:00", "fim": "31/02/2027 11:00"}, {"inicio": "01/03/2027 10:00", "fim": "01/03/2027"}, {"inicio": "01/03/2027 10:00", "fim": "01/03/2027 10:00"},
                     {"inicio": "01/03/2027 10:00"}, {"inicio": "02/03/2027", "fim": "02/03/2027", "repete": {"cada": "semana", "dias": ["seg"]}}):
            with self.assertRaises(ValueError):
                self.conferir(acao="criar", titulo="x", **ruim)

    def test_mudar_mantem_a_duracao_e_leva_a_versao(self):
        self.eventos = [evento()]
        p = self.conferir(acao="mudar", codigo="evento1", inicio="02/03/2027 09:00")
        self.assertIn("Hoje está: seg 01/03/2027, das 14:00 às 15:00\nPassa para: ter 02/03/2027, das 09:00 às 10:00", p["texto"])
        self.assertNotIn("Conflito", p["texto"])  # não conflita com ele mesmo
        self.assertEqual((p["metodo"], p["versao"], p["caminho"]), ("PATCH", '"evento1"', "primary/events/evento1?sendUpdates=none"))
        self.assertEqual(p["corpo"]["end"], {"dateTime": "2027-03-02T10:00:00", "timeZone": "America/Sao_Paulo", "date": None})
        with self.assertRaisesRegex(ValueError, "já está assim"):
            self.conferir(acao="mudar", codigo="evento1", titulo="Reunião")

    def test_convidados_sao_avisados_e_o_dos_outros_nao_muda(self):
        self.eventos = [evento(attendees=[{"self": True}, {"email": "a@exemplo.com"}])]
        p = self.conferir(acao="excluir", codigo="evento1")
        self.assertIn("avisa por e-mail 1 convidado", p["texto"])
        self.assertTrue(p["caminho"].endswith("sendUpdates=all"))
        self.eventos = [evento(organizer={"email": "b@exemplo.com"})]
        with self.assertRaisesRegex(ValueError, "outra pessoa"):
            self.conferir(acao="mudar", codigo="evento1", titulo="x")
        self.assertIn("só da sua agenda", self.conferir(acao="excluir", codigo="evento1")["texto"])

    def test_repetidos(self):
        self.eventos = [UMA]
        with self.assertRaisesRegex(ValueError, "se repete"):
            self.conferir(acao="excluir", codigo=UMA["id"])
        self.assertIn(UMA["id"], self.conferir(acao="excluir", codigo=UMA["id"], alcance="esta")["caminho"])
        seguintes = self.conferir(acao="excluir", codigo=UMA["id"], alcance="seguintes")
        self.assertEqual((seguintes["metodo"], seguintes["corpo"]["recurrence"]), ("PATCH", ["EXDATE;TZID=X:20270208T080000", "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20270301T105959Z"]))
        todas = self.conferir(acao="excluir", codigo=UMA["id"], alcance="todas")
        self.assertEqual((todas["metodo"], todas["versao"]), ("DELETE", '"aulas"'))
        self.assertIn("também as que já passaram", todas["texto"])
        hora = self.conferir(acao="mudar", codigo=UMA["id"], alcance="todas", inicio="01/03/2027 09:00")
        self.assertEqual((hora["corpo"]["start"]["dateTime"], hora["corpo"]["end"]["dateTime"]), ("2027-02-01T09:00:00", "2027-02-01T11:00:00"))
        for ruim in ({"alcance": "todas", "inicio": "02/03/2027 09:00"}, {"alcance": "seguintes", "titulo": "x"}):
            with self.assertRaises(ValueError):
                self.conferir(acao="mudar", codigo=UMA["id"], **ruim)

    def test_fazer_manda_so_o_que_foi_mostrado(self):
        with contextlib.redirect_stdout(io.StringIO()) as saida:
            g.fazer(json.dumps({"texto": "Reunião\nseg", "metodo": "DELETE", "caminho": "primary/events/x1234?sendUpdates=none", "versao": '"v"'}))
        self.assertEqual((self.pedidos, saida.getvalue()), ([("DELETE", "primary/events/x1234?sendUpdates=none", None, '"v"')], "EXCLUÍDO na Google Agenda: Reunião; seg\n"))
        with self.assertRaises(ValueError):
            g.fazer(json.dumps({"metodo": "DELETE", "caminho": "outra@exemplo.com/events/x"}))
        with self.assertRaises(ValueError):
            self.conferir(acao="excluir", codigo="../../x")

    def test_procurar_e_leitura_na_hora(self):
        self.eventos = [UMA, evento("não", attendees=[{"self": True, "responseStatus": "declined"}]), evento("dia12", "2027-03-02", "2027-03-03", transparency="transparent")]
        with contextlib.redirect_stdout(io.StringIO()) as saida:
            g.procurar("01/03/2027", "05/03/2027", "", BRASIL)
        self.assertEqual(saida.getvalue().splitlines(), ["[aulas_20270301T110000Z] seg 01/03/2027, das 08:00 às 10:00: Aula  (se repete)", "[dia12] ter 02/03/2027, dia inteiro: Reunião"])
        self.assertIsNone(a.ler_na_hora("eu@exemplo.com", date(2027, 3, 1), 7, BRASIL))  # sem permissão
        with tempfile.NamedTemporaryFile() as arquivo, mock.patch.object(g, "ARQUIVO", Path(arquivo.name)):
            self.assertEqual(a.ler_na_hora("eu@exemplo.com", date(2027, 3, 1), 7, BRASIL),
                             [(date(2027, 3, 1), "08:00", "10:00", "Aula", "", False), (date(2027, 3, 2), None, None, "Reunião", "", True)])
            with mock.patch.object(g, "pedir", side_effect=ValueError("fora do ar")):
                self.assertIsNone(a.ler_na_hora("eu@exemplo.com", date(2027, 3, 1), 7, BRASIL))


class Google(unittest.TestCase):
    def test_erros_claros_e_repeticao_do_criar(self):
        def cair(codigo, texto=""):
            return mock.patch("urllib.request.urlopen", side_effect=urllib.error.HTTPError("u", codigo, "", {}, io.BytesIO(texto.encode())))
        for codigo, texto, motivo in ((412, "", "mudou depois"), (404, "", "não existe"), (403, "accessNotConfigured", "não está ativada"), (403, "", "administrador")):
            with cair(codigo, texto), self.assertRaisesRegex(ValueError, motivo):
                g.pedir("PATCH", "primary/events/x", {}, ficha="f")
        with cair(409):
            self.assertEqual(g.pedir("POST", "primary/events", {}, ficha="f"), {})
        with mock.patch("urllib.request.urlopen", side_effect=TimeoutError), self.assertRaisesRegex(ValueError, "confira antes de repetir"):
            g.pedir("DELETE", "primary/events/x", ficha="f")

    def test_entrar_guarda_so_o_que_foi_dado(self):
        with tempfile.TemporaryDirectory() as pasta:
            agenda, gmail = Path(pasta) / "a.json", Path(pasta) / "g.json"
            with mock.patch.object(g, "ARQUIVO", agenda), mock.patch.object(g.correio, "ARQUIVO", gmail), contextlib.redirect_stdout(io.StringIO()) as saida, \
                    mock.patch.object(g.correio, "autorizar", return_value=({"refresh_token": "r"}, {g.PERMISSAO})):
                g.entrar("x", ["agenda", "gmail"])
            self.assertEqual((agenda.exists(), gmail.exists(), agenda.stat().st_mode & 0o777), (True, False, 0o600))
            self.assertIn("ficou de fora", saida.getvalue())


if __name__ == "__main__":
    unittest.main()
