// Ajustes que não são segredo. Nunca coloque chave ou senha aqui: tudo o que
// está nesta pasta vai para o navegador.

/** Aberta em outro aparelho, pela rede privada. Lá, "localhost" seria o próprio aparelho. */
export const DE_FORA = !["localhost", "127.0.0.1"].includes(globalThis.location?.hostname ?? "localhost");

/** A Nutrição é outro programa, com página e dados próprios. O motor a entrega neste endereço, para abrir aqui dentro. */
export const NUTRICAO = "/nutricao/";

/** O OpenProject também é outra aplicação. Só ocupa memória enquanto está ligado. */
export const OPENPROJECT = "http://localhost:5200";

/** Abre na conta do Google que estiver em uso no navegador. */
export const GOOGLE_AGENDA = "https://calendar.google.com/calendar/";
