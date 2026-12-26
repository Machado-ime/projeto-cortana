// A TELA DA NUTRIÇÃO DENTRO DA CORTANA. A página é a do próprio programa (meal-planner/frontend), com os dados e
// as regras dele: aqui o pedido só passa adiante, sem IA. Assim ela abre no mesmo endereço da Cortana, também no
// telefone autorizado. A chave entra neste computador e nunca vai para o navegador.

import type { IncomingMessage, ServerResponse } from "node:http";
import { chaveDaNutricao, enderecoDaNutricao } from "./refeicoes.ts";

const MAXIMO = 8_000_000; // letras; o maior pedido é importar um arquivo, em Preferências
const IDA = ["content-type", "if-none-match", "if-modified-since"], VOLTA = ["content-type", "content-disposition", "cache-control", "etag", "last-modified"];
const SEGURANCA = {
  "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
};

/** "/nutricao/api/registro" vira "/api/registro" na Nutrição. De onde veio o pedido já foi conferido em servidor.ts;
 *  aqui falta exigir que uma mudança diga a origem, o que outro site não consegue esconder. */
export async function mostrarNutricao(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const falhar = (codigo: number, erro: string) => void res.writeHead(codigo, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ erro }));
  const rota = req.url!.slice("/nutricao".length), leitura = req.method === "GET";
  if (!rota.startsWith("/")) return void res.writeHead(308, { location: "/nutricao/" }).end();
  if (!leitura && !(["POST", "PUT", "PATCH", "DELETE"].includes(req.method!) && req.headers.origin)) return falhar(403, "Pedido recusado.");
  const partes: Buffer[] = [];
  let tamanho = 0;
  for await (const parte of req) {
    if ((tamanho += parte.length) > MAXIMO) return falhar(413, "O arquivo é grande demais.");
    partes.push(parte);
  }
  const copiar = (nomes: string[], ler: (nome: string) => string | null | undefined) => Object.fromEntries(nomes.flatMap((n) => ler(n) ? [[n, ler(n)!]] : []));
  try {
    // O endereço é fixo, e a rota só entra depois dele.
    const r = await fetch(`${enderecoDaNutricao()}${rota}`, {
      method: req.method, headers: { ...copiar(IDA, (n) => req.headers[n] as string | undefined), cookie: `meal_planner=${await chaveDaNutricao("navegador")}` },
      ...(tamanho && { body: Buffer.concat(partes) }), redirect: "manual", signal: AbortSignal.timeout(30_000),
    });
    const corpo = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, { ...copiar(VOLTA, (n) => r.headers.get(n)), ...SEGURANCA }).end(corpo);
  } catch (erro) {
    console.warn(`Nutrição: ${(erro as Error).message}`);
    falhar(502, "A Nutrição está desligada ou não respondeu.");
  }
}
