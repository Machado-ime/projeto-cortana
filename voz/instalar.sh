#!/usr/bin/env bash
# Instala o whisper.cpp e os modelos de voz fora do repositório. Pode rodar de novo sem problema.
# Não precisa de sudo. Precisa de git, cmake, g++ e curl.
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

baixar() { # nome, endereço
  [ -s "$PASTA/modelos/$1" ] && return
  curl -fL --retry 3 -o "$PASTA/modelos/$1.parcial" "$2"
  mv "$PASTA/modelos/$1.parcial" "$PASTA/modelos/$1"
}
baixar ggml-small-q8_0.bin  "$HF/ggerganov/whisper.cpp/resolve/main/ggml-small-q8_0.bin"
baixar ggml-silero-v6.2.0.bin "$HF/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin"
echo "Pronto em $PASTA"
