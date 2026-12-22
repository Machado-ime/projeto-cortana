"""Testes da agenda, com compromissos inventados.

Rodar com: python3 -m unittest discover agenda
"""

import contextlib
import io
import os
import stat
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock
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


class TrintaEUmDias(unittest.TestCase):
    """De 19/12/2026 a 18/01/2027: passa por uma virada de mês e de ano."""

    def datas(self, *eventos):
        return [x[0] for x in ler(*eventos, dias=31)]

    def test_semanal_atravessa_o_ano(self):
        self.assertEqual(self.datas(Repeticao.SEMANAL), [
            date(2026, 12, 21), date(2026, 12, 23), date(2026, 12, 28), date(2026, 12, 30),
            date(2027, 1, 4), date(2027, 1, 6), date(2027, 1, 11), date(2027, 1, 13), date(2027, 1, 18)])

    def test_primeiro_e_ultimo_dia_entram_e_os_vizinhos_nao(self):
        eventos = [f"UID:{d}\nDTSTART;VALUE=DATE:{d}\nSUMMARY:X" for d in
                   ("20261218", "20261219", "20270118", "20270119")]
        self.assertEqual(self.datas(*eventos), [SABADO, date(2027, 1, 18)])

    def test_mensal_no_dia_31_pula_os_meses_sem_esse_dia(self):
        e = "UID:m\nDTSTART;VALUE=DATE:20260831\nRRULE:FREQ=MONTHLY\nSUMMARY:Fechamento"
        self.assertEqual(self.datas(e), [date(2026, 12, 31)])

    def test_viagem_na_virada_do_ano(self):
        e = "UID:v\nDTSTART;VALUE=DATE:20261230\nDTEND;VALUE=DATE:20270103\nSUMMARY:Viagem"
        self.assertEqual(self.datas(e), [date(2026, 12, 30), date(2026, 12, 31), date(2027, 1, 1), date(2027, 1, 2)])

    def test_festa_que_passa_da_meia_noite_do_ano_novo(self):
        e = "UID:f\nDTSTART:20270101T010000Z\nDTEND:20270101T050000Z\nSUMMARY:Festa"
        self.assertEqual([x[:3] for x in ler(e, dias=31)],
                         [(date(2026, 12, 31), "22:00", "24:00"), (date(2027, 1, 1), "00:00", "02:00")])

    def test_remarcado_de_dezembro_para_janeiro(self):
        base = Repeticao.SEMANAL.replace("WEEKLY;BYDAY=MO,WE", "WEEKLY;BYDAY=MO;UNTIL=20261229T000000Z")
        troca = "UID:r\nRECURRENCE-ID:20261228T120000Z\nDTSTART:20270105T120000Z\nSUMMARY:Aula"
        self.assertEqual(self.datas(base, troca), [date(2026, 12, 21), date(2027, 1, 5)])


class Comandos(unittest.TestCase):
    """O motor depende do texto de hoje, amanha e semana: ele não pode mudar."""

    def rodar(self, comando):
        class Sabado(date):
            @classmethod
            def today(cls):
                return SABADO
        texto = calendario(Repeticao.SEMANAL, "UID:d\nDTSTART;VALUE=DATE:20261220\nSUMMARY:Domingo")
        saida = io.StringIO()
        with tempfile.TemporaryDirectory() as pasta:
            arquivo = Path(pasta) / "agenda.url"
            arquivo.write_text("https://calendar.google.com/calendar/ical/x/private-y/basic.ics\n")
            with mock.patch.object(a, "ARQUIVO", arquivo), mock.patch.object(a, "date", Sabado), \
                    mock.patch.object(a, "baixar", return_value=texto), \
                    mock.patch.dict(os.environ, {"TZ": "America/Sao_Paulo"}), \
                    mock.patch("sys.argv", ["agenda.py", comando]), contextlib.redirect_stdout(saida):
                a.main()
        return saida.getvalue()

    def test_os_antigos_continuam_iguais(self):
        self.assertEqual(self.rodar("hoje"), "Nenhum compromisso nesse período.\n")
        self.assertEqual(self.rodar("amanha"), "DOM 20/12 (amanhã)\n  dia todo     Domingo\n")
        self.assertEqual(self.rodar("semana"),
                         "DOM 20/12 (amanhã)\n  dia todo     Domingo\n\n"
                         "SEG 21/12\n  09:00-10:00  Aula\n\nQUA 23/12\n  09:00-10:00  Aula\n")

    def test_mes_mostra_o_periodo_com_o_ano(self):
        texto = self.rodar("mes")
        self.assertTrue(texto.startswith("Período: 19/12/2026 a 18/01/2027\n\nDOM 20/12 (amanhã)\n"))
        self.assertTrue(texto.endswith("SEG 18/01\n  09:00-10:00  Aula\n"))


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
