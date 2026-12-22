"""A voz da Cortana: lê frases e devolve áudio, tudo neste computador.

Quem chama é o motor (motor/fala.ts). Entrada: uma frase por linha, em JSON.
Saída: 4 bytes com o tamanho e depois o WAV; tamanho 0 quer dizer que a frase falhou.
Uso: python3 -I falar.py faber|dora PASTA
"""
import io
import json
import os
import struct
import sys
import wave

voz, pasta = sys.argv[1], sys.argv[2]
sys.path.insert(0, os.path.join(pasta, "python"))
# A saída é só de áudio: qualquer aviso das bibliotecas vai para o registro de erros.
saida = os.fdopen(os.dup(1), "wb")
os.dup2(2, 1)

import numpy as np  # noqa: E402

if voz == "dora":
    from kokoro_onnx import Kokoro
    modelo = Kokoro(os.path.join(pasta, "kokoro-v1.0.fp16.onnx"), os.path.join(pasta, "voices-v1.0.bin"))

    def falar(texto):
        som, taxa = modelo.create(texto, voice="pf_dora", lang="pt-br")
        return (np.clip(som, -1, 1) * 32767).astype(np.int16), taxa
else:
    from piper_tts import PiperVoice
    modelo = PiperVoice.load(os.path.join(pasta, "pt_BR-faber-medium.onnx"))

    def falar(texto):
        partes = list(modelo.synthesize(texto))
        return np.concatenate([p.audio_int16_array for p in partes]), partes[0].sample_rate


def responder(dados):
    saida.write(struct.pack(">I", len(dados)) + dados)
    saida.flush()


responder(b"pronta")
for linha in sys.stdin:
    try:
        som, taxa = falar(json.loads(linha))
        arquivo = io.BytesIO()
        with wave.open(arquivo, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(taxa)
            w.writeframes(som.tobytes())
        responder(arquivo.getvalue())
    except Exception as erro:  # uma frase ruim não derruba a voz
        print(f"fala: {type(erro).__name__}", file=sys.stderr)
        responder(b"")
