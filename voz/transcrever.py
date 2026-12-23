"""A transcrição da Cortana: recebe um áudio e devolve o texto, tudo neste computador.

Quem chama é o motor (motor/ouvir.ts), que já conferiu o formato.
Entrada: 4 bytes com o tamanho e depois o WAV (mono, 16 kHz, 16 bits).
Saída: 4 bytes com o tamanho e depois o texto em UTF-8. A primeira resposta é "pronta".
Uso: python3 -I transcrever.py PASTA
"""
import os
import struct
import sys

pasta = sys.argv[1]
sys.path.insert(0, os.path.join(pasta, "python"))
# A saída é só de respostas: qualquer aviso das bibliotecas vai para o registro de erros.
saida = os.fdopen(os.dup(1), "wb")
os.dup2(2, 1)

import numpy as np  # noqa: E402
import sherpa_onnx  # noqa: E402

partes = {nome: os.path.join(pasta, f"{nome}.int8.onnx") for nome in ("encoder", "decoder", "joiner")}
modelo = sherpa_onnx.OfflineRecognizer.from_transducer(
    **partes, tokens=os.path.join(pasta, "tokens.txt"), num_threads=6, model_type="nemo_transducer")


def pedacos(som):
    """Corta no ponto mais quieto a cada 20 a 28 s: de uma vez só, 2 minutos ocupariam 2 GB."""
    while len(som) > 28 * 16000:
        trecho = som[20 * 16000:28 * 16000]
        corte = 20 * 16000 + 1600 * (int((trecho.reshape(-1, 1600) ** 2).mean(1).argmin())) + 800
        yield som[:corte]
        som = som[corte:]
    yield som


def transcrever(som):
    fluxo = modelo.create_stream()
    fluxo.accept_waveform(16000, som)
    modelo.decode_stream(fluxo)
    return fluxo.result.text.strip()


def responder(texto):
    dados = texto.encode()
    saida.write(struct.pack(">I", len(dados)) + dados)
    saida.flush()


responder("pronta")
while len(tamanho := sys.stdin.buffer.read(4)) == 4:
    som = np.frombuffer(sys.stdin.buffer.read(struct.unpack(">I", tamanho)[0])[44:], "<i2").astype(np.float32) / 32768
    responder(" ".join(filter(None, map(transcrever, pedacos(som)))))
