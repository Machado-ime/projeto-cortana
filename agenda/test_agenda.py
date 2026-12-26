"""Testes da agenda, com compromissos inventados.

Rodar com: python3 -m unittest discover agenda
"""

import contextlib
import io
import json
import os
import stat
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock
from zoneinfo import ZoneInfo

os.environ["CORTANA_AGENDA_GOOGLE"] = "/nao-existe"  # nunca a permissão de verdade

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
        self.assertEqual(ler(e), [(SABADO, "10:00", "11:00", "Reunião, sala 2", "", False)])

    def test_dia_inteiro_de_dois_dias(self):
        e = "UID:1\nDTSTART;VALUE=DATE:20261220\nDTEND;VALUE=DATE:20261222\nSUMMARY:Viagem"
        self.assertEqual(resumo(ler(e)), [(20, None, "Viagem"), (21, None, "Viagem")])

    def test_linha_quebrada_alarme_e_controle(self):
        e = ("UID:1\nDTSTART:20261219T130000Z\nSUMMARY:Entre\r\n ga \x1b[31mfinal\n"
             "BEGIN:VALARM\nSUMMARY:alarme\nEND:VALARM")
        self.assertEqual(resumo(ler(e)), [(19, "10:00", "Entrega [31mfinal")])

    def test_cancelado_nao_aparece(self):
        self.assertEqual(ler("UID:1\nDTSTART:20261219T130000Z\nSTATUS:CANCELLED"), [])

    def horarios(self, inicio, fim):
        achados = ler(f"UID:1\nDTSTART;TZID=America/Sao_Paulo:{inicio}\nDTEND;TZID=America/Sao_Paulo:{fim}")
        return [(x[0].day, x[1], x[2]) for x in achados]

    def test_terminar_a_meia_noite_e_24h_do_mesmo_dia(self):
        self.assertEqual(self.horarios("20261219T200000", "20261220T000000"), [(19, "20:00", "24:00")])
        self.assertEqual(self.horarios("20261219T000000", "20261220T000000"), [(19, "00:00", "24:00")])
        self.assertEqual(self.horarios("20261219T220000", "20261221T000000"),
                         [(19, "22:00", "24:00"), (20, "00:00", "24:00")])
        self.assertEqual(self.horarios("20261219T000000", "20261219T000000"), [(19, "00:00", "00:00")])


class LivreOuRecusado(unittest.TestCase):
    EU, OUTRO = "eu@exemplo.com", "outro@exemplo.com"

    def convite(self, *respostas, extra=""):
        """Um convite com a resposta de cada pessoa, como o Google escreve."""
        return ("UID:c\nDTSTART:20261219T130000Z\nDTEND:20261219T140000Z\nSUMMARY:Convite" + extra
                + "".join(f'\nATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT={r};CN="Fulano: X";X-NUM-GUESTS=0:mailto:{q}'
                          for q, r in respostas))

    def ver(self, *eventos, de_quem=EU):
        return resumo(a.compromissos(calendario(*eventos), SABADO, 7, BRASIL, de_quem))

    def test_so_some_o_que_o_dono_da_agenda_recusou(self):
        sumiu = self.convite((self.OUTRO, "ACCEPTED"), (self.EU.title(), "DECLINED"))
        self.assertEqual(self.ver(sumiu), [])
        for fica in (self.convite((self.EU, "ACCEPTED"), (self.OUTRO, "DECLINED")),
                     self.convite((self.EU, "NEEDS-ACTION")), self.convite((self.EU, "TENTATIVE")),
                     self.convite((self.EU, "ACCEPTED"), extra="\\nPARTSTAT=DECLINED")):
            with self.subTest(fica):
                self.assertEqual(len(self.ver(fica)), 1)

    def test_recusar_um_dia_so_tira_esse_dia(self):
        dia = ("UID:r\nRECURRENCE-ID:20261221T120000Z\nDTSTART:20261221T120000Z\nDTEND:20261221T130000Z\n"
               f"SUMMARY:Aula\nATTENDEE;PARTSTAT=DECLINED:mailto:{self.EU}")
        self.assertEqual(self.ver(Repeticao.SEMANAL, dia), [(23, "09:00", "Aula")])

    def test_o_dono_vem_do_endereco(self):
        url = "https://calendar.google.com/calendar/ical/Eu%40exemplo.com/private-y/basic.ics"
        self.assertEqual(a.dono(url), self.EU)

    def test_marca_so_o_que_foge_do_comum(self):
        com_hora = "UID:{0}\nDTSTART:20261219T130000Z\nDTEND:20261219T140000Z\nSUMMARY:{0}\nLOCATION:Sala\nTRANSP:{1}"
        inteiro = "UID:{0}\nDTSTART;VALUE=DATE:20261219\nSUMMARY:{0}\nTRANSP:{1}"
        achados = ler(com_hora.format("A", "TRANSPARENT"), com_hora.format("B", "OPAQUE"),
                      inteiro.format("C", "TRANSPARENT"), inteiro.format("D", "OPAQUE"))
        self.assertEqual({x[3]: x[5] for x in achados}, {"A": True, "B": False, "C": True, "D": False})
        self.assertEqual(a.montar_texto(achados, SABADO, 1, SABADO).splitlines()[1:], [
            "  dia todo     C", "  dia todo     D  (ocupado)",
            "  10:00-11:00  A  [Sala]  (livre)", "  10:00-11:00  B  [Sala]"])

    def test_o_mesmo_convite_em_duas_agendas_aparece_uma_vez_e_ocupado(self):
        livre, ocupado = (SABADO, "10:00", "11:00", "A", "", True), (SABADO, "10:00", "11:00", "A", "", False)
        for juntos in ([livre, ocupado], [ocupado, livre]):
            self.assertEqual(a.juntar(juntos), [ocupado])
        self.assertEqual(a.juntar([livre, livre]), [livre])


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

    def rodar(self, *argumentos):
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
                    mock.patch("sys.argv", ["agenda.py", *argumentos]), contextlib.redirect_stdout(saida):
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

    def test_json_para_o_motor(self):
        self.assertEqual(json.loads(self.rodar("semana", "--json"))[:2], [
            {"dia": "2026-12-20", "inicio": None, "fim": None, "titulo": "Domingo", "lugar": "", "livre": True},
            {"dia": "2026-12-21", "inicio": "09:00", "fim": "10:00", "titulo": "Aula", "lugar": "", "livre": False}])
        self.assertEqual(self.rodar("hoje", "--json"), "[]\n")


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
