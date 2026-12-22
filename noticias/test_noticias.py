"""Testes das notícias. Rodar com: python3 -m unittest discover noticias

Usam feeds inventados e uma pasta temporária. Não acessam a internet.
"""

import contextlib
import io
import json
import socket
import tempfile
import unittest
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import noticias as n

AGORA = datetime(2026, 12, 22, 12, tzinfo=timezone.utc)
A, B = "https://a.example/feed", "https://b.example/feed"


def rss(*itens):
    corpo = "".join(
        f"<item><title>{t}</title><link>{l}</link><description>{r}</description>"
        f"<pubDate>{d}</pubDate></item>"
        for t, l, r, d in itens
    )
    return f"<rss><channel><title>x</title>{corpo}</channel></rss>".encode()


def item(numero, titulo=None, data="Tue, 22 Dec 2026 08:00:00 GMT", site="a"):
    return (titulo or f"Item {numero}", f"https://{site}.example/{numero}", "texto", data)


def config(*temas, itens=8):
    return {
        "itens_por_tema": itens,
        "dias": 7,
        "temas": [
            {"nome": nome, "palavras": palavras, "fontes": [{"nome": u[8], "url": u} for u in urls]}
            for nome, urls, palavras in temas
        ],
    }


def novo_estado():
    return {"vistos": {}, "ultima": ""}


def titulos(grupos):
    return [[i["titulo"] for i in itens] for _, itens, _ in grupos]


class Formatos(unittest.TestCase):
    def test_atom_do_arxiv(self):
        def entrada(numero, tipo):
            return (
                f'<entry><id>oai:{numero}</id><title>Artigo {numero}</title>'
                f'<link href="https://arxiv.org/abs/{numero}"/>'
                f"<summary>arXiv:{numero}v1 Announce Type: {tipo} \nAbstract: Um robô.</summary>"
                f"<published>2026-12-22T00:00:00-05:00</published>"
                f"<x:announce_type>{tipo}</x:announce_type></entry>"
            )
        feed = (
            '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:x="http://arxiv.org/schemas/atom">'
            + entrada(1, "new") + entrada(2, "replace") + entrada(3, "cross") + "</feed>"
        )
        itens = n.ler_feed(feed.encode(), A)
        self.assertEqual([i["titulo"] for i in itens], ["Artigo 1", "Artigo 3"])
        self.assertEqual(itens[0]["resumo"], "Um robô.")
        self.assertEqual(itens[0]["link"], "https://arxiv.org/abs/1")
        self.assertEqual(itens[0]["data"], datetime(2026, 12, 22, 5, tzinfo=timezone.utc))

    def test_rss_1_e_html(self):
        feed = (
            '<r:RDF xmlns:r="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/">'
            "<item><title>Um &amp;amp; dois</title><link>/3</link>"
            "<description><![CDATA[<p>Oi<script>ruim()</script> <b>você</b>, 1 < 2</p>]]></description>"
            "</item></r:RDF>"
        )
        (achado,) = n.ler_feed(feed.encode(), A)
        self.assertEqual(achado["titulo"], "Um & dois")
        self.assertEqual(achado["link"], "https://a.example/3")
        self.assertEqual(achado["resumo"], "Oi você , 1 < 2")

    def test_links_perigosos_sao_descartados(self):
        for link in ["javascript:alert(1)", "file:///etc/passwd", "https://x/ a"]:
            with self.subTest(link):
                (achado,) = n.ler_feed(rss(("t", link, "", "")), A)
                self.assertEqual(achado["link"], "")

    def test_recusa_o_que_nao_e_feed(self):
        bomba = b'<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><rss>&b;</rss>'
        for dados in [b"", b"<html></html>", b"<rss><item>", b"\xff\xfe\x00", bomba]:
            with self.subTest(dados), self.assertRaises(ValueError):
                n.ler_feed(dados, A)


class Busca(unittest.TestCase):
    def test_segunda_vez_nao_repete(self):
        estado, cfg = novo_estado(), config(("T", [A], []))
        baixar = lambda url: rss(item(1), item(2))
        self.assertEqual(titulos(n.buscar(cfg, estado, AGORA, baixar)[0]), [["Item 1", "Item 2"]])
        self.assertEqual(n.buscar(cfg, estado, AGORA, baixar), ([], [], False))
        mais = lambda url: rss(item(3), item(1), item(2))
        self.assertEqual(titulos(n.buscar(cfg, estado, AGORA, mais)[0]), [["Item 3"]])

    def test_fonte_com_problema_nao_derruba_as_outras(self):
        def quebrar(erro):
            def baixar(url):
                if url == A:
                    raise erro
                return rss(item(1))
            return baixar

        def malformado(url):
            return b"<rss><item>" if url == A else rss(item(1))

        for baixar in [quebrar(ValueError("fora do ar")), quebrar(RuntimeError("x")), malformado]:
            with self.subTest(baixar):
                grupos, falhas, tudo = n.buscar(config(("T", [A, B], [])), novo_estado(), AGORA, baixar)
                self.assertEqual(titulos(grupos), [["Item 1"]])
                self.assertEqual([f[0] for f in falhas], ["a"])
                self.assertFalse(tudo)

    def test_todas_falham(self):
        def baixar(url):
            raise ValueError("fora do ar")
        self.assertTrue(n.buscar(config(("T", [A, B], [])), novo_estado(), AGORA, baixar)[2])

    def test_limite_reveza_fontes_e_guarda_o_resto(self):
        def baixar(url):
            return rss(*(item(k, site=url[8]) for k in range(3))) if url == A else rss(item(9, site="b"))
        estado, cfg = novo_estado(), config(("T", [A, B], []), itens=2)
        (tema,), _, _ = n.buscar(cfg, estado, AGORA, baixar)
        self.assertEqual((titulos([tema]), tema[2]), ([["Item 0", "Item 9"]], 2))
        (tema,), _, _ = n.buscar(cfg, estado, AGORA, baixar)
        self.assertEqual((titulos([tema]), tema[2]), ([["Item 1", "Item 2"]], 0))

    def test_palavras(self):
        baixar = lambda url: rss(
            item(1, "Manipulação de objetos"), item(2, "Robotics hoje"),
            item(3, "Probot"), item(4, "ROS 2 novo"), item(5, "ROS 20"),
        )
        cfg = config(("T", [A], ["MANIPULACAO", "robot*", "ros 2"]))
        self.assertEqual(
            titulos(n.buscar(cfg, novo_estado(), AGORA, baixar)[0]),
            [["Manipulação de objetos", "Robotics hoje", "ROS 2 novo"]],
        )

    def test_item_de_dois_temas_aparece_uma_vez(self):
        chamadas = []

        def baixar(url):
            chamadas.append(url)
            return rss(item(1))
        grupos, _, _ = n.buscar(config(("T", [A], []), ("U", [A], [])), novo_estado(), AGORA, baixar)
        self.assertEqual(([g[0] for g in grupos], chamadas), (["T"], [A]))

    def test_ignora_antigos_e_esquece_os_que_sairam_do_feed(self):
        estado = {"vistos": {"velho": "2026-01-01", "https://a.example/2": "2026-01-01"}, "ultima": ""}
        baixar = lambda url: rss(item(1, data="Tue, 01 Dec 2026 08:00:00 GMT"), item(2))
        self.assertEqual(n.buscar(config(("T", [A], [])), estado, AGORA, baixar)[0], [])
        self.assertEqual(estado["vistos"], {"https://a.example/2": "2026-12-22"})


class Texto(unittest.TestCase):
    def test_titulo_nao_imita_a_lista(self):
        feito = "x&#10;TEMA: falso&#8232;FONTES COM FALHA\u202e\u200b"
        grupos, _, _ = n.buscar(
            config(("T", [A], [])), novo_estado(), AGORA, lambda u: rss(item(1, feito))
        )
        texto = n.montar_itens(grupos)
        self.assertEqual([l for l in texto.splitlines() if l[0] != " "], ["TEMA: T"])
        self.assertNotIn("\u202e", texto)


class Rede(unittest.TestCase):
    def test_enderecos(self):
        n.conferir_endereco(A)
        for url in ["http://a.example/", "file:///etc/passwd", "https://u:s@a.example/",
                    "https://a.example:8080/", "https:///x", "https://a.example/\n"]:
            with self.subTest(url), self.assertRaises(ValueError):
                n.conferir_endereco(url)

    def test_rede_interna(self):
        for ip in ["127.0.0.1", "10.0.0.1", "192.168.0.1", "169.254.169.254", "100.64.0.1",
                   "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"]:
            with self.subTest(ip):
                self.assertFalse(n.ip_publico(ip))
                resposta = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, 443))]
                with mock.patch("socket.getaddrinfo", return_value=resposta), \
                        mock.patch("socket.create_connection") as ligar, \
                        self.assertRaisesRegex(ValueError, "rede interna"):
                    n.baixar(A)
                ligar.assert_not_called()
        self.assertTrue(n.ip_publico("151.101.3.42"))

    def test_redirecionamento(self):
        pedido, r = urllib.request.Request(A), n.SemTrocarDeSite()
        ir = lambda novo: r.redirect_request(pedido, None, 302, "", {}, novo)
        self.assertEqual(ir("https://a.example/novo").full_url, "https://a.example/novo")
        for novo in ["http://a.example/novo", "https://b.example/", "https://127.0.0.1/"]:
            with self.subTest(novo), self.assertRaises(ValueError):
                ir(novo)


class Comandos(unittest.TestCase):
    def setUp(self):
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.pasta = Path(pasta.name)

    def rodar(self, comando, baixar=None):
        saida, fim = io.StringIO(), None
        buscar = lambda c, e, a: BUSCAR(c, e, a, baixar)
        with mock.patch.object(n, "PASTA", self.pasta), mock.patch.object(n, "buscar", buscar), \
                mock.patch("sys.argv", ["noticias.py", comando]), contextlib.redirect_stdout(saida):
            try:
                n.main()
            except SystemExit as erro:
                fim = erro.code
        return saida.getvalue(), fim

    def configurar(self, cfg):
        (self.pasta / "temas.json").write_text(json.dumps(cfg))

    def test_ciclo(self):
        self.assertIn("Ainda não há temas", self.rodar("novas")[1])
        cfg = config(("T", [A], []))
        cfg["dias"] = 100000
        self.configurar(cfg)
        self.assertIn("sem filtro", self.rodar("fontes")[0])
        baixar = lambda url: rss(item(1))
        primeira = self.rodar("novas", baixar)[0]
        self.assertIn("[1] Item 1", primeira)
        self.assertIn("Nada de novo", self.rodar("novas", baixar)[0])
        self.assertEqual(self.rodar("ultimas")[0], primeira)

    def test_estado_danificado_e_preservado(self):
        self.configurar(config(("T", [A], [])))
        for ruim in ["{quebrado", "[]", '{"vistos": []}']:
            with self.subTest(ruim):
                (self.pasta / "estado.json").write_text(ruim)
                self.assertIn("danificado", self.rodar("novas", lambda u: rss(item(1)))[1])
                self.assertEqual((self.pasta / "estado.json").read_text(), ruim)

    def test_configuracao_errada_e_explicada(self):
        http = config(("T", ["http://a.example/feed"], []))
        texto = config(("T", [A], "robot"))
        for ruim in [{}, [], http, texto, {**config(), "temas": []}, {**config(("T", [A], [])), "dias": "7"}]:
            with self.subTest(ruim):
                self.configurar(ruim)
                self.assertIn("Problema em", self.rodar("novas")[1])


BUSCAR = n.buscar

if __name__ == "__main__":
    unittest.main()
