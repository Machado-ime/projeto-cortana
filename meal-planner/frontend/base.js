// O que todas as telas usam: elementos, pedidos ao servidor, textos, janela e navegação.
export const $ = (id) => document.getElementById(id);
const tela = $("tela"), janela = $("janela");
/** Aberta no centro da tela da Cortana, que já tem o nome e o botão de fechar. Por isso os endereços aqui nunca começam com "/". */
export const DENTRO = window !== parent;
document.documentElement.classList.toggle("dentro", DENTRO);

/** Cria elementos sem HTML em texto, então nenhum nome de receita vira código. */
export function h(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && !["list", "form", "type"].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...filhos.flat(9).filter((f) => f != null && f !== false));
  return e;
}

export async function api(metodo, rota, corpo) {
  const foto = corpo instanceof Blob;
  let r;
  try {
    r = await fetch("api/" + rota, { method: metodo, headers: corpo ? { "Content-Type": foto ? corpo.type : "application/json" } : {}, body: foto ? corpo : corpo && JSON.stringify(corpo) });
  } catch {
    throw new Error("O programa não respondeu. Veja se o serviço está ligado.");
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? "A sessão venceu. Recarregue a página." : d.erro || "Algo falhou."), { status: r.status });
  return d;
}
export const ler = (rota) => api("GET", rota);
export const talvez = (rota) => ler(rota).catch((e) => { if (e.status === 404) return null; throw e; });

let apagar;
/** desfazer: função que volta atrás; aparece como botão no próprio aviso. */
export function recado(texto, erro, desfazer) {
  const r = $("recado"), limpar = () => { r.replaceChildren(); r.hidePopover(); };
  if (r.matches(":popover-open")) r.hidePopover();
  r.showPopover(); // aberto de novo, fica por cima da janela
  r.replaceChildren(h("p", { className: erro ? "erro" : "" }, texto, desfazer && botao("Desfazer", async () => { limpar(); await desfazer(); }, "leve")));
  clearTimeout(apagar);
  apagar = setTimeout(limpar, erro || desfazer ? 9000 : 4000);
}
/** Roda uma ação de botão ou formulário: trava enquanto espera e mostra o erro, se houver. */
export const acao = (f) => async (ev) => {
  ev.preventDefault();
  const b = ev.submitter ?? (ev.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : null);
  if (b) b.disabled = true;
  try { await f(ev); } catch (e) { recado(e.message, true); } finally { if (b) b.disabled = false; }
};
export const botao = (texto, f, classe = "", extra = {}) => h("button", { type: "button", className: classe, onclick: acao(f), ...extra }, texto);

// --- textos
export const num = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
export const qtd = (i) => i.quantidade == null ? "a definir" : `${num(i.quantidade)} ${i.unidade}`;
export const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataDe = (iso) => new Date(iso.slice(0, 10) + "T12:00");
export const dia = (iso) => dataDe(iso).toLocaleDateString("pt-BR");
export const diaCurto = (iso, opcoes = { weekday: "short", day: "numeric", month: "numeric" }) => dataDe(iso).toLocaleDateString("pt-BR", opcoes);
export const somar = (iso, n) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
export const maiuscula = (t) => t[0].toUpperCase() + t.slice(1);
export const plural = (n, um, varios) => `${num(n)} ${n === 1 ? um : varios}`;
/** Lê "12,5" e "12.5". "2.200" são dois mil e duzentos, como a própria tela escreve. */
export const lerNum = (t) => { const s = String(t).trim(); return s === "" ? null : Number(s.includes(",") || /^[1-9]\d{0,2}(\.\d{3})+$/.test(s) ? s.replaceAll(".", "").replace(",", ".") : s); };

/** "2 a 3" vira { quantidade: 2, ate: 3 }; "2", só { quantidade: 2 }. */
export const lerFaixa = (t) => { const [de, ate] = String(t).split(/\s*(?:a|até|ou|-|–)\s*/).map(lerNum); return { quantidade: de, ...(ate != null && { ate }) }; };

/** HOJE é o do calendário, para o planejamento. DIA é o do registro, que só vira às 4h; o servidor confirma os dois. */
export let CAMPOS, HOJE = new Date().toLocaleDateString("sv-SE"), DIA = new Date(Date.now() - 4 * 3_600_000).toLocaleDateString("sv-SE");
export const opcoesDe = (lista, atual) => lista.map((x) => h("option", { value: x, selected: x === atual }, CAMPOS.unidades.includes(x) ? x : maiuscula(x)));
export const seletor = (nome, lista, atual, extra = {}) => h("select", { name: nome, ...extra }, opcoesDe(lista, atual));
export const campo = (rotulo, entrada, classe = "") => h("label", { className: classe }, rotulo, entrada);
export const entrada = (nome, valor = "", extra = {}) => h("input", { name: nome, value: valor ?? "", autocomplete: "off", ...extra });
export const marca = (rotulo, props) => h("label", { className: "marca" }, h("input", { type: "checkbox", ...props }), h("span", {}, rotulo));
export const cabeca = (titulo, ...lado) => h("div", { className: "cabeca" }, h("h2", {}, titulo), h("div", { className: "acoes" }, lado));

export function abrir(...conteudo) {
  janela.replaceChildren(...conteudo.flat(9).filter(Boolean));
  if (!janela.open) janela.showModal();
  janela.scrollTop = 0;
}
export const fechar = () => janela.close();
export const confirmar = (pergunta, texto, f) => abrir(h("h2", {}, pergunta), h("div", { className: "acoes" },
  botao(texto, async () => { await f(); fechar(); }, "principal"), botao("Cancelar", fechar)));

// --- navegação: cada tela entra em ABAS como [nome, função]; a primeira é a que abre
export const ABAS = {};
const abaAtual = () => ABAS[location.hash.slice(1)] ? location.hash.slice(1) : Object.keys(ABAS)[0];
/** Dentro da Cortana, trocar de aba não entra no histórico: lá, o Voltar do telefone fecha o painel. */
export const ir = (aba) => { if (DENTRO) location.replace("#" + aba); else location.hash = aba; };
if (DENTRO) addEventListener("click", (e) => { const a = e.target.closest("a[href^='#']"); if (a) { e.preventDefault(); ir(a.hash.slice(1)); } });

let pedidoAtual = 0, naTela, intactos; // a função da tela aberta e como os campos dela estavam ao aparecer
const campos = () => [...tela.querySelectorAll("input, select, textarea")].map((c) => c.type === "checkbox" ? c.checked : c.value).join("\n");
const trocar = (conteudo) => { tela.replaceChildren(...conteudo.flat(9).filter(Boolean)); intactos = campos(); };
/** Um pedaço da tela mudou por aqui mesmo: o que está nos campos passa a ser o normal. */
export const assentar = () => { intactos = campos(); };
/** ainda: a tela só é trocada se isto continuar valendo quando os dados chegarem. */
export async function mostrar(vista, ainda = () => true) {
  const meu = ++pedidoAtual;
  naTela = vista;
  const estado = ler("estado").then((e) => { HOJE = e.hoje; DIA = e.dia_do_registro; }).catch(() => {});
  try {
    CAMPOS ??= await ler("opcoes-de-campos");
    if (abaAtual() !== "registro") await estado;
    const conteudo = await vista();
    if (meu === pedidoAtual && ainda()) trocar(conteudo);
  } catch (e) {
    if (meu === pedidoAtual) trocar([h("div", { className: "vazio" }, h("p", { className: "erro" }, e.message), botao("Tentar de novo", () => mostrar(vista)))]);
  }
}
export const atualizar = () => mostrar(ABAS[abaAtual()][1]);
/** Lê de novo o que está na tela, menos no meio de uma frase ou com uma janela aberta. */
export async function rever() {
  const livre = () => !janela.open && campos() === intactos, foco = tela.contains(document.activeElement) && document.activeElement.name;
  if (!livre()) return;
  await mostrar(naTela, livre);
  if (foco) tela.querySelector(`[name="${foco}"]`)?.focus({ preventScroll: true });
}
addEventListener("message", (e) => {
  if (e.origin !== location.origin) return;
  if (e.data === "mudou") rever(); // a Cortana respondeu: pode ter anotado algo
  if (DENTRO && e.data?.medidas && !ABAS.medidas) { ABAS.medidas = ["Medidas", async () => []]; desenharAbas(); } // há exames: o conteúdo desta aba é ela quem desenha, embaixo das abas
});
/** A Cortana precisa saber quando mostrar as Medidas e quanto as abas ocupam. */
const contarAba = () => { if (DENTRO) parent.postMessage({ aba: abaAtual(), altura: Math.ceil(document.querySelector(".topo").getBoundingClientRect().height) }, location.origin); };
addEventListener("resize", contarAba);
function desenharAbas() {
  const atual = abaAtual();
  $("abas").replaceChildren(...Object.entries(ABAS).map(([id, [nome]]) => h("a", { href: "#" + id, "aria-current": id === atual ? "page" : null }, nome)));
  $("abas").querySelector("[aria-current]").scrollIntoView({ block: "nearest", inline: "center" }); // no celular a faixa corre com o dedo
}
export function navegar() {
  const atual = abaAtual();
  desenharAbas();
  tela.hidden = atual === "medidas";
  contarAba();
  document.title = `${ABAS[atual][0]} | Nutrição`;
  if (janela.open) fechar();
  scrollTo(0, 0); tela.scrollTop = 0; // dentro da Cortana, quem corre é a tela, e as abas ficam
  return mostrar(ABAS[atual][1]);
}
addEventListener("hashchange", async () => { await navegar(); tela.focus({ preventScroll: true }); });
