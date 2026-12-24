// O ARQUIVO ANTES DE SAIR: recusa cedo o que não serve e regrava as imagens. O
// motor confere tudo de novo, e pelo conteúdo.

const ACEITOS = /\.(pdf|txt|md)$/i;
const MAXIMO = 10 * 1024 * 1024;
const LADO = 2000; // pixels: mais que isto o Claude reduz do lado dele

type Arquivo = { name: string; size: number; type: string };
const ehImagem = ({ type }: Arquivo) => type.startsWith("image/");

/** O motivo para não aceitar o arquivo, ou undefined se ele serve. A foto grande é reduzida antes de sair. */
export function motivoDaRecusa(arquivo: Arquivo): string | undefined {
  const { name, size } = arquivo;
  if (!ehImagem(arquivo) && !ACEITOS.test(name)) return "Só dá para anexar imagem, PDF, TXT e MD.";
  if (size > MAXIMO * (ehImagem(arquivo) ? 5 : 1)) return `O arquivo passa de ${ehImagem(arquivo) ? 50 : 10} MB.`;
  return size ? undefined : "O arquivo está vazio.";
}

/** Foto de celular é bem maior que o necessário. A imagem é sempre regravada, mesmo
 *  a pequena, porque isso tira a localização e os outros dados escondidos nela. */
async function regravar(arquivo: File): Promise<Blob> {
  const imagem = await createImageBitmap(arquivo).catch(() => { throw new Error("Não consegui abrir essa imagem."); });
  const escala = Math.min(1, LADO / Math.max(imagem.width, imagem.height));
  const tela = new OffscreenCanvas(Math.round(imagem.width * escala), Math.round(imagem.height * escala));
  const pincel = tela.getContext("2d")!;
  // Uma captura de tela pequena continua PNG, que não borra as letras.
  const png = escala === 1 && arquivo.size < 3 * 1024 * 1024 && arquivo.type === "image/png";
  if (!png) { pincel.fillStyle = "#fff"; pincel.fillRect(0, 0, tela.width, tela.height); } // o JPG não tem transparência
  pincel.drawImage(imagem, 0, 0, tela.width, tela.height);
  return tela.convertToBlob(png ? { type: "image/png" } : { type: "image/jpeg", quality: 0.9 });
}

export async function prepararAnexo(arquivo: File): Promise<{ nome: string; dados: string }> {
  const motivo = motivoDaRecusa(arquivo);
  if (motivo) throw new Error(motivo);
  const conteudo = ehImagem(arquivo) ? await regravar(arquivo) : arquivo;
  const url = await new Promise<string>((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(leitor.result as string);
    leitor.onerror = () => falha(new Error("Não consegui ler o arquivo."));
    leitor.readAsDataURL(conteudo);
  });
  return { nome: arquivo.name, dados: url.slice(url.indexOf(",") + 1) };
}
