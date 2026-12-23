"""Gera as gravações sintéticas de treino da palavra de ativação.

"Cortana" em muitas vozes e sotaques (r paulista, caipira, carioca) e palavras
parecidas. "frases" põe algo antes, como em "Ei, Cortana". Uso: python3 gerar.py piper|kokoro|frases PASTA
"""
import random
import sys
from pathlib import Path

motor, pasta = sys.argv[1], Path(sys.argv[2])
sys.path.insert(0, str(pasta.parent / "fala/python"))
import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402

_Sessao = ort.InferenceSession


def sessao(modelo, sess_options=None, **k):
    """Poucas linhas de processamento cada um, para os dois poderem rodar juntos."""
    o = ort.SessionOptions()
    o.intra_op_num_threads, o.inter_op_num_threads, o.log_severity_level = (3 if motor == "piper" else 6), 1, 3
    o.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return _Sessao(modelo, sess_options=o, **k)


ort.InferenceSession = sessao

PARECIDAS = """cortina;cortinas;cortando;cortada;cortar;cortava;cortaram;corta;curta;corta a;corta na;corta nada;corta Ana;quarta;quarta-feira;
quarta na;na quarta não;porta na;porta;portando;contando;contato;contanto;gostando;Montana;Santana;Fontana;Tatiana;Adriana;Joana;Mariana;
Copacabana;semana;banana;bacana;caravana;cabana;montanha;cortesia;cartão;cotação;corrente;coroa;coordena;cor da Ana;corredor;contar;
com a Ana;outra Ana;hortelã;importa nada;conta nada;quanto tá;toda semana;por semana;tirana;soberana;cigana;Cortázar;Corinthians;
ótima;organiza;Catarina;fortuna;cotonete;Roberta Ana;acorda Ana;acorda, mana;corta mana;ele corta;ela cortou;tá na""".replace("\n", "").split(";")
SOTAQUES = ["koɾtˈɐ̃nɐ", "koɹtˈɐ̃nɐ", "koxtˈɐ̃nɐ", "kohtˈɐ̃nɐ", "koɾtˈænæ", "kɔɾtˈɐ̃nɐ", "koɾtˈanɐ", "koɹtˈanɐ", "kuɾtˈɐ̃nɐ"]
INGLESES = ["kɔːɹtˈænə", "kɔːɹtˈɑːnə", "koʊɹtˈɑːnə", "kɔːtˈɑːnə", "koʊɾtˈænə", "kɔːɾtˈɑːnə"]  # para vozes que só conhecem o inglês
FINAIS = ["", ".", "!", "?", ","]
ANTES = ["Ei, ", "Ei ", "Ei, ", "Oi, ", "Ô ", "Olá, ", "E aí, ", "Escuta, ", "Por favor, ", "Bom dia, ", "Então, ", "Tá, "]
sorte = random.Random({"piper": 7, "kokoro": 11, "frases": 13}[motor])


def para16k(som, taxa):
    """Troca a taxa para 16 kHz e apara o silêncio das pontas."""
    som = som.astype(np.float32)
    n = round(len(som) * 16000 / taxa)
    espectro = np.fft.rfft(som)[: n // 2 + 1]
    som = np.fft.irfft(espectro, n) * (n / len(som))
    som /= max(1e-6, np.abs(som).max())
    forte = np.flatnonzero(np.abs(som) > 0.03)
    return (som[max(0, forte[0] - 960): forte[-1] + 960] * 28000).astype(np.int16)


def piper(quantos):
    from piper_tts import PiperVoice, SynthesisConfig
    vozes = {}
    for f in sorted((pasta / "piper").glob("*.onnx")):
        v = vozes[f.stem] = PiperVoice.load(f)
        v.config.espeak_voice = "pt-br"
    brasileiras = [n for n in vozes if n.startswith("pt_")]
    muitas = [n for n in vozes if vozes[n].config.num_speakers > 20]
    outras = [n for n in vozes if n not in brasileiras + muitas]
    for i in range(quantos):
        nome = sorte.choice(sorte.choices([brasileiras, muitas, outras], [2, 4, 4])[0])
        v = vozes[nome]
        pessoa = sorte.randrange(v.config.num_speakers) if v.config.num_speakers > 1 else None
        positivo = i % 5 < 3
        config = SynthesisConfig(speaker_id=pessoa, length_scale=sorte.uniform(0.8, 1.45), noise_scale=sorte.uniform(0.4, 0.95), noise_w_scale=sorte.uniform(0.5, 1.0))
        if positivo:
            fonemas = list(sorte.choice(INGLESES if nome.startswith("en_") else SOTAQUES) + sorte.choice(FINAIS))
            som = v.phoneme_ids_to_audio(v.phonemes_to_ids(fonemas), config)
            som = som[0] if isinstance(som, tuple) else som
        else:
            som = np.concatenate([p.audio_float_array for p in v.synthesize(sorte.choice(PARECIDAS) + sorte.choice(FINAIS), config)])
        teste = nome in ("pt_BR-cadu-medium", "es_MX-claude-high") or (nome.startswith("en_") and pessoa >= (90 if "vctk" in nome else 800))
        yield som, v.config.sample_rate, positivo, teste, nome


def frases(quantos):
    return kokoro(quantos, True)


def kokoro(quantos, antes=False):
    from kokoro_onnx import Kokoro
    k = Kokoro(str(pasta.parent / "fala/kokoro-v1.0.fp16.onnx"), str(pasta.parent / "fala/voices-v1.0.bin"))
    so_teste = ["pf_dora", "pm_santa"]
    treino = [v for v in k.get_voices() if v not in so_teste]
    for i in range(quantos):
        positivo, teste = i % 5 < 3, i % 10 in (0, 4)
        if teste:
            nome = sorte.choice(so_teste)
            estilo = k.get_voice_style(nome)
        else:  # mistura duas vozes, para inventar pessoas novas
            a, b = sorte.choice(["pm_alex", *treino]), sorte.choice(treino)
            peso, nome = sorte.random(), f"{a}+{b}"
            estilo = k.get_voice_style(a) * peso + k.get_voice_style(b) * (1 - peso)
        texto = sorte.choice(SOTAQUES if positivo else PARECIDAS) + sorte.choice(FINAIS)
        if antes and sorte.random() < 0.8:
            inicio = sorte.choice(ANTES)
            texto = (k.tokenizer.phonemize(inicio, lang="pt-br").strip() + (", " if "," in inicio else " ") if positivo else inicio) + texto
        som, taxa = k.create(texto, voice=estilo.astype(np.float32), speed=sorte.uniform(0.75, 1.25), lang="pt-br", is_phonemes=positivo)
        yield som, taxa, positivo, teste, nome


dados = {}
quantos = {"piper": 6000, "kokoro": 2000, "frases": 1800}[motor]
partes = {(p, t): [] for p in (True, False) for t in (True, False)}
for i, (som, taxa, positivo, teste, nome) in enumerate(globals()[motor](quantos)):
    if len(som) > 1000 and np.abs(som).max() > 0.01:
        partes[positivo, teste].append((para16k(som, taxa), nome))
    if i % 250 == 0:
        print(i, flush=True)
for (positivo, teste), itens in partes.items():
    nome = f"{motor}_{'cortana' if positivo else 'parecidas'}_{'teste' if teste else 'treino'}"
    np.savez(pasta / "dados" / nome, som=np.concatenate([s for s, _ in itens]), fim=np.cumsum([len(s) for s, _ in itens]), voz=[n for _, n in itens])
    print(nome, len(itens), "duração média", round(np.mean([len(s) for s, _ in itens]) / 16000, 2))
