"""Testes da agenda, com compromissos inventados.

Rodar com: python3 -m unittest discover agenda
"""

import os
import stat
import tempfile
import unittest
from datetime import date
from pathlib import Path
from zoneinfo import ZoneInfo

import agenda as a

BRASIL = ZoneInfo("America/Sao_Paulo")
SABADO = date(2026, 12, 19)


def calendario(*eventos):
    blocos = "".join(f"BEGIN:VEVENT\r\n{e.strip()}\r\nEND:VEVENT\r\n" for e in eventos)
    return f"BEGIN:VCALENDAR\r\n{blocos}END:VCALENDAR\r\n"


def ler(*eventos, dias=7):
    return a.compromissos(calendario(*eventos), SABADO, dias, BRASIL)


def resumo(achados):
    return [(x[0].day, x[1], x[3]) for x in achados]


class Leitura(unittest.TestCase):
    def test_horario_em_utc_vira_horario_local(self):
        e = "UID:1\nDTSTART:20261219T130000Z\nDTEND:20261219T140000Z\nSUMMARY:Reunião\\, sala 2"
        self.assertEqual(ler(e), [(SABADO, "10:00", "11:00", "Reunião, sala 2", "")])

    def test_dia_inteiro_de_dois_dias(self):
        e = "UID:1\nDTSTART;VALUE=DATE:20261220\nDTEND;VALUE=DATE:20261222\nSUMMARY:Viagem"
        self.assertEqual(resumo(ler(e)), [(20, None, "Viagem"), (21, None, "Viagem")])

    def test_linha_quebrada_alarme_e_controle(self):
        e = ("UID:1\nDTSTART:20261219T130000Z\nSUMMARY:Entre\r\n ga \x1b[31mfinal\n"
             "BEGIN:VALARM\nSUMMARY:alarme\nEND:VALARM")
        self.assertEqual(resumo(ler(e)), [(19, "10:00", "Entrega [31mfinal")])

    def test_cancelado_nao_aparece(self):
        self.assertEqual(ler("UID:1\nDTSTART:20261219T130000Z\nSTATUS:CANCELLED"), [])


class Repeticao(unittest.TestCase):
    SEMANAL = ("UID:r\nDTSTART;TZID=America/Sao_Paulo:20261102T090000\n"
               "DTEND;TZID=America/Sao_Paulo:20261102T100000\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE\nSUMMARY:Aula")

    def test_aparece_nos_dias_certos(self):
        self.assertEqual(resumo(ler(self.SEMANAL)), [(21, "09:00", "Aula"), (23, "09:00", "Aula")])

    def test_dia_excluido_e_remarcado(self):
        base = self.SEMANAL + "\nEXDATE;TZID=America/Sao_Paulo:20261221T090000"
        troca = ("UID:r\nRECURRENCE-ID:20261223T120000Z\nDTSTART:20261224T170000Z\n"
                 "DTEND:20261224T180000Z\nSUMMARY:Aula remarcada")
        self.assertEqual(resumo(ler(base, troca)), [(24, "14:00", "Aula remarcada")])

    def test_regra_que_ja_terminou(self):
        e = self.SEMANAL.replace("BYDAY=MO,WE", "BYDAY=MO,WE;UNTIL=20261221T120000Z")
        self.assertEqual(resumo(ler(e)), [(21, "09:00", "Aula")])

    def test_aniversario_anual_de_dia_inteiro(self):
        e = "UID:n\nDTSTART;VALUE=DATE:20001222\nRRULE:FREQ=YEARLY;UNTIL=20301231\nSUMMARY:Aniversário"
        self.assertEqual(resumo(ler(e)), [(22, None, "Aniversário")])


class Segredo(unittest.TestCase):
    def test_so_aceita_o_endereco_da_google_agenda(self):
        self.assertTrue(a.endereco_valido("https://calendar.google.com/calendar/ical/x/private-y/basic.ics"))
        for ruim in ["http://calendar.google.com/calendar/ical/x.ics", "https://exemplo.com/a.ics",
                     "file:///etc/passwd",
                     "https://calendar.google.com/calendar/ical/x/public/basic.ics"]:
            self.assertFalse(a.endereco_valido(ruim))

    def test_arquivo_so_do_dono(self):
        with tempfile.TemporaryDirectory() as pasta:
            antigo, a.ARQUIVO = a.ARQUIVO, Path(pasta) / "cortana" / "agenda.url"
            try:
                a.guardar(["https://exemplo"])
                self.assertEqual(stat.S_IMODE(os.stat(a.ARQUIVO).st_mode), 0o600)
            finally:
                a.ARQUIVO = antigo


if __name__ == "__main__":
    unittest.main()
