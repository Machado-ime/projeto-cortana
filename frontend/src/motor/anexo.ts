// O ARQUIVO ANTES DE SAIR: recusa cedo o que não serve e reduz foto grande. O
// motor confere tudo de novo, e pelo conteúdo.

const ACEITOS = /\.(pdf|png|jpe?g|txt|md)$/i;
const MAXIMO = 10 * 1024 * 1024;
const LADO = 2000; // pixels: mais que isto o Claude reduz do lado dele

/** O motivo para não aceitar o arquivo, ou undefined se ele serve. */
export function motivoDaRecusa({ name, size }: { name: string; size: number }): string | undefined {
  if (!ACEITOS.test(name)) return "Só dá para anexar PDF, PNG, JPG, TXT e MD.";
  if (size > MAXIMO) return "O arquivo passa de 10 MB.";
  return size ? undefined : "O arquivo está vazio.";
}

/** Foto de celular é bem maior que o necessário. Reduzir também tira a localização guardada nela. */
async function reduzir(arquivo: File): Promise<Blob> {
  const imagem = await createImageBitmap(arquivo).catch(() => { throw new Error("Não consegui abrir essa imagem."); });
  const escala = LADO / Math.max(imagem.width, imagem.height);
  if (escala >= 1 && arquivo.size < 3 * 1024 * 1024) return arquivo;
  const tela = new OffscreenCanvas(Math.round(imagem.width * Math.min(1, escala)), Math.round(imagem.height * Math.min(1, escala)));
  const pincel = tela.getContext("2d")!;
  pincel.fillStyle = "#fff"; // o JPG não tem transparência
  pincel.fillRect(0, 0, tela.width, tela.height);
  pincel.drawImage(imagem, 0, 0, tela.width, tela.height);
  return tela.convertToBlob({ type: "image/jpeg", quality: 0.9 });
}

export async function prepararAnexo(arquivo: File): Promise<{ nome: string; dados: string }> {
  const motivo = motivoDaRecusa(arquivo);
  if (motivo) throw new Error(motivo);
  const conteudo = /\.(png|jpe?g)$/i.test(arquivo.name) ? await reduzir(arquivo) : arquivo;
  const url = await new Promise<string>((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(leitor.result as string);
    leitor.onerror = () => falha(new Error("Não consegui ler o arquivo."));
    leitor.readAsDataURL(conteudo);
  });
  return { nome: arquivo.name, dados: url.slice(url.indexOf(",") + 1) };
}
