#!/usr/bin/env bash
# Instala a transcrição (whisper.cpp) e a fala (Piper e Kokoro) fora do repositório.
# Pode rodar de novo sem problema. Não precisa de sudo. Precisa de git, cmake, g++, curl e python3 com pip.
set -euo pipefail
VERSAO=v1.9.6
PASTA="${CORTANA_VOZ:-$HOME/.local/share/cortana-voz}"
HF=https://huggingface.co
mkdir -p "$PASTA/modelos"

if [ ! -x "$PASTA/whisper.cpp/build/bin/whisper-server" ]; then
  [ -d "$PASTA/whisper.cpp" ] || git clone -q --depth 1 --branch "$VERSAO" https://github.com/ggml-org/whisper.cpp "$PASTA/whisper.cpp"
  cmake -S "$PASTA/whisper.cpp" -B "$PASTA/whisper.cpp/build" -DCMAKE_BUILD_TYPE=Release -DWHISPER_BUILD_TESTS=OFF
  cmake --build "$PASTA/whisper.cpp/build" -j 6
fi

baixar() { # arquivo, endereço, sha256 (opcional)
  [ -s "$PASTA/$1" ] && return
  curl -fL --retry 3 -o "$PASTA/$1.parcial" "$2"
  [ -z "${3:-}" ] || echo "$3  $PASTA/$1.parcial" | sha256sum -c --quiet
  mv "$PASTA/$1.parcial" "$PASTA/$1"
}
baixar modelos/ggml-small-q8_0.bin  "$HF/ggerganov/whisper.cpp/resolve/main/ggml-small-q8_0.bin"
baixar modelos/ggml-silero-v6.2.0.bin "$HF/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin"

# A fala: as duas vozes, cerca de 470 MB.
mkdir -p "$PASTA/fala"
if [ ! -d "$PASTA/fala/python/piper_tts" ] || [ ! -d "$PASTA/fala/python/kokoro_onnx" ]; then
  # O pip pode avisar de conflito com o scipy do sistema; não afeta nada, porque as bibliotecas ficam só nesta pasta.
  python3 -m pip install -q --upgrade --target "$PASTA/fala/python" piper-tts==1.9.2 kokoro-onnx==0.6.1
fi
FABER="$HF/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx"
KOKORO=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1
baixar fala/pt_BR-faber-medium.onnx "$FABER" 75e913eb463db0b6ac7ddf68d3e4c9ac19ace36dc3b710a81039b448352b8ffc
baixar fala/pt_BR-faber-medium.onnx.json "$FABER.json"
baixar fala/kokoro-v1.0.fp16.onnx "$KOKORO/kokoro-v1.0.fp16.onnx" f3a290d384fbb27966d462905c71a46cef9e5fd00516b40df32a0b4afe77ac96
baixar fala/voices-v1.0.bin "$KOKORO/voices-v1.0.bin" bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d

# A ativação por "Cortana": os modelos de base do openWakeWord. O da palavra está em voz/ativacao/cortana.onnx.
mkdir -p "$PASTA/ativacao/modelos"
OWW=https://github.com/dscripka/openWakeWord/releases/download/v0.5.1
for m in \
  melspectrogram.onnx:ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f \
  embedding_model.onnx:70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f \
  silero_vad.onnx:a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28; do
  baixar "ativacao/modelos/${m%%:*}" "$OWW/${m%%:*}" "${m##*:}"
done
echo "Pronto em $PASTA"
