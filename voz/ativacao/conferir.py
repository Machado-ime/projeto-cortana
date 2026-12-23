"""Marca quais gravações de "Cortana" soam mesmo como "Cortana", na opinião do Whisper.

As vozes sintéticas erram com frequência uma palavra solta; as ruins atrapalham o treino.
Uso: python3 conferir.py PASTA piper|kokoro|frases
"""
import json
import re
import subprocess
import sys
import tempfile
import unicodedata
import wave
from pathlib import Path

pasta, motor = Path(sys.argv[1]), sys.argv[2]
sys.path.insert(0, str(pasta.parent / "fala/python"))
import numpy as np  # noqa: E402

WHISPER = pasta.parent / "whisper.cpp/build/bin/whisper-cli"
MODELO = pasta.parent / "modelos/ggml-small-q8_0.bin"


def distancia(a, b="cortana"):
    linha = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        nova = [i]
        for j, y in enumerate(b, 1):
            nova.append(min(linha[j] + 1, nova[-1] + 1, linha[j - 1] + (x != y)))
        linha = nova
    return linha[-1]


for parte in ("teste", "treino"):
    d = np.load(pasta / f"dados/{motor}_cortana_{parte}.npz")
    sons, bons = np.split(d["som"], d["fim"][:-1]), []
    with tempfile.TemporaryDirectory() as t:
        for lote in range(0, len(sons), 100):
            nomes = []
            for i, s in enumerate(sons[lote:lote + 100]):
                nomes.append(f"{t}/{i:03}")
                with wave.open(nomes[-1] + ".wav", "wb") as w:
                    w.setparams((1, 2, 16000, 0, "NONE", ""))
                    w.writeframes(np.r_[np.zeros(6000, np.int16), s[:32000], np.zeros(10000, np.int16)].tobytes())
            subprocess.run([WHISPER, "-m", MODELO, "-l", "pt", "-t", "8", "-ac", "384", "-nf", "-bs", "1", "-bo", "1", "-nt", "-np", "-oj", *sum([["-f", n + ".wav"] for n in nomes], [])], capture_output=True, check=True)
            for n in nomes:
                texto = "".join(x["text"] for x in json.loads(Path(n + ".wav.json").read_text())["transcription"])
                letras = re.sub("[^a-z]", "", unicodedata.normalize("NFD", texto).lower())
                finais = [letras[-n:] for n in range(5, 10)] if motor == "frases" else [letras]
                bons.append(min(map(distancia, finais)) <= 2)
            print(parte, lote + len(nomes), "boas:", sum(bons), flush=True)
    np.save(pasta / f"dados/{motor}_cortana_{parte}_boas.npy", np.array(bons))
    vozes = d["voz"]
    if len(set(vozes)) < 40:
        for v in sorted(set(vozes)):
            print("  ", v, f"{np.array(bons)[vozes == v].mean():.0%} de {(vozes == v).sum()}")
