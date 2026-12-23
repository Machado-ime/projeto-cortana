"""Treina e mede o detector de "Cortana" sobre os modelos de base do openWakeWord.

Uso: python3 treinar.py preparar|frases|treinar PASTA
Positivos: vozes sintéticas de gerar.py, com ruído, eco e fala antes da palavra.
Negativos: fala brasileira real (FLEURS), palavras parecidas, palavra pela metade e ruído.
As vozes e gravações de teste nunca entram no treino.

Em PASTA/dados ficam, além do que gerar.py e conferir.py produzem:
  train/ e test/   áudios do FLEURS pt_br (huggingface.co/datasets/google/fleurs)
  esc50.zip        barulhos reais, só para medir (github.com/karolpiczak/ESC-50)
  acav.parte       os primeiros 3 GB de openwakeword_features_ACAV100M_2000_hrs_16bit.npy
  validacao.npy    validation_set_features.npy
  (os dois últimos em huggingface.co/datasets/davidscripka/openwakeword_features)
"""
import csv
import sys
import wave
import zipfile
import io
import struct
from pathlib import Path

etapa, pasta = sys.argv[1], Path(sys.argv[2])
sys.path[:0] = [str(pasta / "py"), str(pasta.parent / "fala/python")]
import numpy as np  # noqa: E402

DADOS = pasta / "dados"
CLIPE = 32000  # 2 s: dá as 16 janelas que o detector olha
sorte = np.random.default_rng(3)


# ---------- som ----------
def ler_wav(b):
    """WAV mono de 16 bits ou ponto flutuante, devolvido em -1..1."""
    p, formato = 12, None
    while p < len(b):
        nome, tam = b[p:p + 4], struct.unpack("<I", b[p + 4:p + 8])[0]
        if nome == b"fmt ":
            formato, _, taxa = struct.unpack("<HHI", b[p + 8:p + 16])
        if nome == b"data":
            d = b[p + 8:p + 8 + tam]
            return (np.frombuffer(d, "<f4") if formato == 3 else np.frombuffer(d, "<i2") / 32768).astype(np.float32), taxa
        p += 8 + tam + tam % 2


def abrir(nome):
    d = np.load(DADOS / f"{nome}.npz")
    sons = [s.astype(np.float32) / 32768 for s in np.split(d["som"], d["fim"][:-1])]
    boas = np.load(DADOS / f"{nome}_boas.npy") if "_cortana_" in nome else np.ones(len(sons), bool)  # conferir.py
    minimo, maximo = (0.35, 1.8 if nome.startswith("frases") else 1.3) if "_cortana_" in nome else (0.2, 1.9)  # fora disso, a voz sintética se perdeu
    sons = [s for s, boa in zip(sons, boas) if boa and minimo < len(s) / 16000 < maximo]
    print(nome, len(sons), "usadas de", len(boas))
    return sons


def ruido(n):
    """Chiado, ventilador, zumbido ou estalos, inventados na hora."""
    tipo = sorte.integers(4)
    f = np.fft.rfftfreq(n, 1 / 16000)
    branco = np.fft.rfft(sorte.standard_normal(n))
    s = np.fft.irfft(branco / np.maximum(f, 40) ** sorte.uniform(0, 1.3), n)
    if tipo == 1:
        s += s.std() * np.sin(2 * np.pi * sorte.uniform(50, 400) * np.arange(n) / 16000)
    if tipo == 2:
        s *= 1 + np.sin(2 * np.pi * sorte.uniform(0.5, 8) * np.arange(n) / 16000)
    if tipo == 3:
        s[sorte.integers(0, n, 6)] += s.std() * 30
    return (s / (np.abs(s).max() + 1e-9)).astype(np.float32)


def eco(s):
    n = int(16000 * sorte.uniform(0.08, 0.5))
    r = sorte.standard_normal(n) * np.exp(-6.9 * np.arange(n) / n) * sorte.uniform(0.05, 0.4)
    r[0] = 1
    m = len(s) + n
    return np.fft.irfft(np.fft.rfft(s, m) * np.fft.rfft(r, m), m)[: len(s)].astype(np.float32)


def rms(s):
    return float(np.sqrt(np.mean(s**2)) + 1e-9)


def estragar(s, fundo_fala=None, facil=False):
    """Eco, ruído, timbre de microfone e volume variados."""
    if sorte.random() < 0.5:
        s = eco(s)
    if sorte.random() < 0.4:  # timbre: agudos ou graves cortados
        f = np.fft.rfftfreq(len(s), 1 / 16000)
        curva = 1 / (1 + (f / sorte.uniform(2500, 8000)) ** 4) * (1 / (1 + (sorte.uniform(20, 300) / np.maximum(f, 1)) ** 4))
        s = np.fft.irfft(np.fft.rfft(s) * curva, len(s)).astype(np.float32)
    r = fundo_fala if fundo_fala is not None and sorte.random() < 0.25 else ruido(len(s))
    snr = sorte.uniform(20, 40) if facil else sorte.uniform(2, 35)
    s = s + r * (rms(s[-16000:]) / rms(r)) * 10 ** (-snr / 20)
    return s / (np.abs(s).max() + 1e-9) * 10 ** (-sorte.uniform(0, 30) / 20)


def montar(palavra, fala, corte=1.0):
    """2 s que terminam logo depois da palavra, com silêncio ou fala real antes."""
    palavra = palavra[: int(len(palavra) * corte)]
    n = len(palavra)
    taxa = sorte.uniform(0.92, 1.08)  # muda um pouco o tom e a velocidade
    palavra = np.interp(np.arange(0, n - 1, taxa), np.arange(n), palavra).astype(np.float32)
    s = np.zeros(CLIPE, np.float32)
    fim = CLIPE - (sorte.integers(0, 4000) if corte == 1 else sorte.integers(0, 800))
    inicio = max(0, fim - len(palavra))
    s[inicio:fim] = palavra[-(fim - inicio):]
    def trecho(k):
        f = fala[sorte.integers(len(fala))]
        i = sorte.integers(0, max(1, len(f) - k))
        t = f[i:i + k]
        return t * (rms(palavra) / rms(t)) * sorte.uniform(0.5, 1.2)
    if sorte.random() < 0.4 and inicio > 3000:
        t = trecho(inicio - sorte.integers(0, 2500))
        s[: len(t)] = t
    if corte == 1 and fim < CLIPE and sorte.random() < 0.4:  # a pergunta emendada
        t = trecho(CLIPE - fim)
        s[fim: fim + len(t)] = t
    return estragar(s, trecho(CLIPE)[:CLIPE] if len(trecho(CLIPE)) == CLIPE else None)


# ---------- características ----------
class Base:
    def __init__(self):
        import onnxruntime as ort
        o = ort.SessionOptions()
        o.intra_op_num_threads, o.log_severity_level = 6, 3
        self.mel = ort.InferenceSession(str(pasta / "modelos/melspectrogram.onnx"), o)
        self.emb = ort.InferenceSession(str(pasta / "modelos/embedding_model.onnx"), o)

    def __call__(self, som):
        """Uma linha de 96 números a cada 80 ms de som. Por partes, para caber na memória."""
        passo = 16000 * 60
        if len(som) > passo + 32000:
            return np.concatenate([self(som[i:i + passo]) for i in range(0, len(som) - 32000, passo)])
        m = self.mel.run(None, {"input": (som * 32767)[None].astype(np.float32)})[0].reshape(-1, 32) / 10 + 2
        j = np.lib.stride_tricks.sliding_window_view(m, 76, axis=0)[::8].transpose(0, 2, 1)[..., None]
        return np.concatenate([self.emb.run(None, {"input_1": j[i:i + 256]})[0].reshape(-1, 96) for i in range(0, len(j), 256)])


def fleurs(parte):
    for a in sorted((DADOS / parte).glob("*.wav")):
        s = ler_wav(a.read_bytes())[0]
        yield s / (np.abs(s).max() + 1e-9)


def frases():
    """Só o lote "frases", para não refazer os outros."""
    clipes(Base(), list(fleurs("train"))[::3], list(fleurs("test")), ("frases",))


def salvar(nome, x):
    np.save(DADOS / f"c_{nome}", x.astype(np.float16))
    print(nome, x.shape, flush=True)


def preparar():
    base = Base()
    fala = list(fleurs("train"))
    teste = list(fleurs("test"))
    salvar("fala_teste", base(np.concatenate(teste)))
    salvar("fala_treino", np.concatenate([base(np.concatenate(fala[i:i + 100])) for i in range(0, len(fala), 100)]))
    salvar("fala_treino2", np.concatenate([base(np.concatenate([estragar(f, facil=True) for f in fala[i:i + 100]])) for i in range(0, len(fala), 100)]))
    salvar("ruido_treino", np.concatenate([base(ruido(16000 * 10) * 10 ** (-sorte.uniform(0, 50) / 20)) for _ in range(500)]))
    reais = []
    with zipfile.ZipFile(DADOS / "esc50.zip") as z:  # barulhos reais: só para teste
        for n in z.namelist():
            if n.endswith(".wav"):
                s, _ = ler_wav(z.read(n))
                k = round(len(s) * 16000 / 44100)
                reais.append(np.fft.irfft(np.fft.rfft(s)[: k // 2 + 1], k).astype(np.float32) * (k / len(s)))
    salvar("ruido_teste", np.concatenate([base(np.concatenate(reais[i:i + 100])) for i in range(0, len(reais), 100)]))
    clipes(base, fala, teste, ("piper", "kokoro", "frases"))


def clipes(base, fala, teste, motores):
    for parte, copias in (("teste", 2), ("treino", 8)):
        f = fala if parte == "treino" else teste
        for tipo in ("cortana", "parecidas"):
            for motor in motores:
                sons = abrir(f"{motor}_{tipo}_{parte}")
                salvar(f"{motor}_{tipo}_{parte}", np.stack([base(montar(s, f))[-16:] for s in sons for _ in range(copias)]))
                if tipo == "cortana" and parte == "treino":
                    salvar(f"{motor}_metade_{parte}", np.stack([base(montar(s, f, sorte.uniform(0.3, 0.62)))[-16:] for s in sons]))


# ---------- treino e medida ----------
def treinar():
    import torch
    from torch import nn
    torch.manual_seed(1)
    torch.set_num_threads(8)
    ler = lambda n: torch.from_numpy(np.load(DADOS / f"c_{n}.npy").astype(np.float32))  # noqa: E731
    pos = torch.cat([ler(f"{m}_cortana_treino") for m in ("piper", "kokoro", "frases")])
    clipes = torch.cat([ler(f"{m}_{t}_treino") for m in ("piper", "kokoro", "frases") for t in ("parecidas", "metade")])
    corridas = torch.cat([ler(n) for n in ("fala_treino", "fala_treino2", "ruido_treino")])
    print("positivos", len(pos), "| negativos curtos", len(clipes), "| horas corridas", round(len(corridas) * 0.08 / 3600, 1))
    # Sons de vídeos variados, já convertidos pelo openWakeWord: 2 s por linha.
    variados = np.memmap(DADOS / "acav.parte", np.float16, "r", offset=128)
    variados = torch.from_numpy(variados[: len(variados) // 1536 * 1536].reshape(-1, 16, 96))
    print("sons variados:", len(variados), "trechos de 2 s")
    janela = torch.arange(16)
    rede = nn.Sequential(nn.Flatten(), nn.LayerNorm(1536), nn.Linear(1536, 96), nn.LayerNorm(96), nn.ReLU(), nn.Dropout(0.3), nn.Linear(96, 48), nn.LayerNorm(48), nn.ReLU(), nn.Linear(48, 1), nn.Sigmoid())
    passos = 12000
    otimo = torch.optim.AdamW(rede.parameters(), 1e-3, weight_decay=1e-2)
    agenda = torch.optim.lr_scheduler.OneCycleLR(otimo, 1e-3, passos)
    dificeis = torch.zeros(0, dtype=torch.long)
    dificeis_v = torch.randint(len(variados), (20000,))
    for passo in range(passos):
        if passo and passo % 2000 == 0:  # procura os trechos de fala que mais confundem
            n = notas(rede, corridas)
            dificeis = torch.argsort(n, descending=True)[:20000]
            with torch.no_grad():
                v = torch.cat([rede(variados[i:i + 8192].float())[:, 0] for i in range(0, len(variados), 8192)])
            dificeis_v = torch.argsort(v, descending=True)[:20000]
            print(passo, "acima de 0,5: fala", int((n > 0.5).sum()), "| sons variados", int((v > 0.5).sum()), flush=True)
        i = torch.randint(len(corridas) - 16, (768,))
        if len(dificeis):
            i[:256] = dificeis[torch.randint(len(dificeis), (256,))]
        x = torch.cat([pos[torch.randint(len(pos), (256,))], clipes[torch.randint(len(clipes), (384,))], corridas[i[:, None] + janela],
                       variados[torch.randint(len(variados), (768,))].float(), variados[dificeis_v[torch.randint(len(dificeis_v), (256,))]].float()])
        x = x + torch.randn_like(x) * 0.3
        y = torch.zeros(len(x))
        y[:256] = 1
        peso = torch.where(y == 1, 1.0, 1.0 + 2.0 * passo / passos)
        rede.train()
        perda = nn.functional.binary_cross_entropy(rede(x)[:, 0], y, weight=peso)
        otimo.zero_grad()
        perda.backward()
        otimo.step()
        agenda.step()
    rede.eval()
    torch.onnx.export(rede, torch.zeros(1, 16, 96), str(pasta / "modelos/cortana.onnx"), input_names=["x"], output_names=["nota"], dynamo=False)
    medir(rede, ler)


def notas(rede, corrida):
    import torch
    rede.eval()
    j = corrida.unfold(0, 16, 1).transpose(1, 2)
    with torch.no_grad():
        return torch.cat([rede(j[i:i + 8192])[:, 0] for i in range(0, len(j), 8192)])


def ativacoes(n, limite, seguidas=2, folga=25):
    """Quantas vezes dispararia: notas altas seguidas, com 2 s de descanso."""
    conta = vez = 0
    livre = 0
    for i, alto in enumerate((n > limite).tolist()):
        vez = vez + 1 if alto else 0
        if vez >= seguidas and i >= livre:
            conta, livre = conta + 1, i + folga
    return conta


def medir(rede, ler):
    import torch
    corridas = {"fala brasileira real": ler("fala_teste"), "barulhos reais": ler("ruido_teste"), "conversa e TV (openWakeWord)": torch.from_numpy(np.load(DADOS / "validacao.npy").astype(np.float32)).reshape(-1, 96)}
    n = {k: notas(rede, v) for k, v in corridas.items()}
    with torch.no_grad():
        c = {f"{m}_{t}": rede(ler(f"{m}_{t}_teste"))[:, 0] for m in ("piper", "kokoro", "frases") for t in ("cortana", "parecidas")}
    for limite in (0.3, 0.5, 0.7, 0.8, 0.9, 0.95, 0.98):
        print(f"limite {limite}:", " | ".join(f"{k} {float((v > limite).float().mean()):.1%}" for k, v in c.items()),
              "||", " | ".join(f"{k}: {ativacoes(v, limite)} em {len(v) * 0.08 / 3600:.1f} h" for k, v in n.items()))


globals()[etapa]()
