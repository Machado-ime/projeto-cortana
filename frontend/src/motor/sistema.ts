// Os números do computador, do jeito que se lê. Regras puras, sem tela e sem rede.

type Parte = { total: number; livre: number };
export type Leitura = {
  sistema: string; processador: string; cpu: number; memoria: Parte; ligadoHa: number;
  discos: ({ letra: string } & Parte)[]; atividadeDoDisco: number; rede: { desce: number; sobe: number };
  bateria: { carga: number; tomada: boolean } | null; programas: { nome: string; memoria: number }[]; ubuntu?: Parte;
};

/** Uma das coisas que a Cortana usa: a agenda, o Gmail, a Nutrição... */
export type Ligacao = { nome: string; situacao: string; atencao?: true };

/** "claude-nome-4-2" vira "Claude Nome 4.2". */
export function nomeDoModelo(modelo: string): string {
  const [, nome, a, b] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?=$|-|\[)/.exec(modelo) ?? [];
  return nome ? `Claude ${nome[0].toUpperCase()}${nome.slice(1)} ${b ? `${a}.${b}` : a}` : modelo;
}

const numero = (n: number, casas: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas });
/** 1 GB = 1024 MB, como o Windows mostra. */
export function tamanho(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${numero(gb, gb < 100 ? 1 : 0)} GB`;
  return `${numero(bytes / 1024 ** 2, 0)} MB`;
}
export function velocidade(porSegundo: number): string {
  const kb = porSegundo / 1024;
  return kb >= 1024 ? `${numero(kb / 1024, 1)} MB/s` : `${numero(kb, 0)} KB/s`;
}
export function duracao(segundos: number): string {
  const minutos = Math.floor(segundos / 60), horas = Math.floor(minutos / 60), dias = Math.floor(horas / 24);
  if (dias) return `${dias} ${dias === 1 ? "dia" : "dias"} e ${horas % 24} h`;
  return horas ? `${horas} h ${minutos % 60} min` : `${minutos} min`;
}
export const uso = ({ total, livre }: Parte) => (total ? Math.round((1 - livre / total) * 100) : 0);

const NOMES: Record<string, string> = {
  "Memory Compression": "Comprimida, de vários programas", vmmemWSL: "Ubuntu, com a Cortana", vmmem: "Máquina virtual",
  chrome: "Chrome", msedge: "Edge", msedgewebview2: "Páginas dentro de outros programas", svchost: "Serviços do Windows",
  explorer: "Explorador de Arquivos", Code: "VS Code", MsMpEng: "Antivírus do Windows", claude: "Claude",
};
export const nomeDoPrograma = (nome: string) => NOMES[nome] ?? nome;
