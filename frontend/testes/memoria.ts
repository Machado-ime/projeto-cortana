import type { Gaveta } from "../src/gateway/cofre";

/** Gaveta de teste: guarda tudo na memória em vez do navegador. */
export function gavetaDeMemoria(): Gaveta & { dados: Map<string, unknown> } {
  const dados = new Map<string, unknown>();
  return {
    dados,
    ler: async <T,>(nome: string) => dados.get(nome) as T | undefined,
    gravar: async (nome, valor) => { if (valor === undefined) dados.delete(nome); else dados.set(nome, valor); },
    limpar: async () => dados.clear(),
  };
}
