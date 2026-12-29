// OS EXAMES DELE, para a aba Medidas da Nutrição: lê exames.json, na pasta de dados. Os papéis originais ficam em exames/, ao lado.
// Nenhuma ferramenta da Cortana lê isto, e nada daqui entra no projeto.

import { existsSync, readFileSync } from "node:fs";
import { MEDIDAS_DE_EXAME, type Exames } from "../frontend/src/motor/exames.ts";

/** Vai nas regras dela quando há exames guardados. */
export const AVISO_DOS_EXAMES = "Na aba Medidas da Nutrição ficam os resultados de exames do usuário, como peso e gordura corporal. São reais, e você não os vê: diga que estão lá e não invente número. Se ele contar um resultado, converse normalmente, sem dar diagnóstico.\n\n";

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (x: unknown) => typeof x === "string" && !!x;

/** null: não há exames. Um arquivo com erro lança, sem repetir o conteúdo: a tela mostra a falha, e não um pedaço. */
export function lerExames(arquivo: string): Exames | null {
  if (!existsSync(arquivo)) return null;
  let e: Exames;
  try { e = JSON.parse(readFileSync(arquivo, "utf-8")); } catch { throw new Error("exames.json não abre"); }
  const certo = Array.isArray(e?.medicoes) && Array.isArray(e.laudos)
    && e.medicoes.every((m) => DATA.test(m?.data) && m.valores && Object.entries(m.valores).every(([k, v]) => Object.hasOwn(MEDIDAS_DE_EXAME, k) && Number.isFinite(v)))
    && e.laudos.every((l) => DATA.test(l?.data) && texto(l.nome) && Array.isArray(l.itens) && l.itens.every((i) => texto(i?.nome) && texto(i.valor)));
  if (!certo) throw new Error("exames.json fora do formato");
  const emOrdem = <T extends { data: string }>(x: T[]) => x.toSorted((a, b) => a.data.localeCompare(b.data));
  return { ...e, medicoes: emOrdem(e.medicoes), laudos: emOrdem(e.laudos) };
}
