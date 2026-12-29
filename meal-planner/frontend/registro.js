// Registro do que foi comido: a tela que abre primeiro.
import { ABAS, CAMPOS, DIA, $, abrir, acao, api, botao, campo, dia, diaCurto, entrada, fechar, h, ir, ler, lerNum, maiuscula, mostrar, num, plural, recado, rever, seletor, somar } from "./base.js";
import { opcoesDeMedida, verAlimento } from "./alimentos.js";
import { miniatura } from "./fotos.js";
import { criarFichas, ditado, fichaAprovada, fichasQueEsperam } from "./fichas.js";

let aberto = null, vistoEm = 0; // o dia na tela (null é hoje) e quando foi lido
/** A refeição desta hora, pelo relógio do aparelho: a página pode ficar aberta o dia inteiro. */
export const refeicaoAgora = () => { const hora = new Date().toTimeString().slice(0, 5); return CAMPOS.horarios.find(([ate]) => hora < ate)?.[1] ?? "ceia"; };
const irPara = (d) => { aberto = d === DIA ? null : d; return mostrar(registro); };
/** De outra aba: abre o Registro em um dia. */
export const verNoRegistro = (d) => { aberto = d === DIA ? null : d; ir("registro"); };
const na = (r) => (["café da manhã", "almoço", "lanche", "jantar"].includes(r) ? "no " : "na ") + r;

export async function registro() {
  const d = await ler("registro" + (aberto ? `?data=${aberto}` : ""));
  if (d.data === d.hoje) aberto = null;
  vistoEm = Date.now();
  return [h("div", { className: "registro" }, painel(d), anotar(d), fichasQueEsperam(d, irPara, () => irPara(d.data)), refeicoes(d))];
}

// De volta à janela depois de um tempo: o dia ou a refeição podem ter mudado, e a Cortana pode ter anotado algo.
const voltar = () => setTimeout(() => { if ($("tela").querySelector(".registro") && document.visibilityState === "visible" && Date.now() - vistoEm >= 30_000) rever(); }, 400);
addEventListener("focus", voltar);
document.addEventListener("visibilitychange", voltar);

async function mostrarDia(data, ficar) { // ficar: não sai da aba em que a pessoa está
  if (!ficar && !nestaAba()) ir("registro");
  if (!ficar || nestaAba()) await irPara(data);
}

/** Depois de adicionar uma receita ou um alimento a um dia: a ficha fica no Registro até ser confirmada. */
export async function adicionada(f, ficar) {
  await mostrarDia(f.data, ficar);
  recado(`Adicionei ${f.nome} ${na(f.refeicao)}${f.data === DIA ? "" : `, em ${dia(f.data)}`}. Falta você confirmar no Registro.`, false, async () => {
    await api("DELETE", `fichas/${f.id}`);
    if (nestaAba()) await irPara(f.data);
    recado("Desfeito.");
  });
}

// --- escrever ou ditar o que comeu
let escrito = ""; // o que está no campo sobrevive quando a tela é refeita
const nestaAba = () => location.hash === "#registro" || !ABAS[location.hash.slice(1)]; // endereço de uma aba que saiu abre aqui
const refazer = () => nestaAba() && mostrar(registro);

function anotar(d) {
  const rapidos = h("div", { className: "rapidos" }), onde = seletor("refeicao", CAMPOS.tipos, d.agora, { onchange: () => costumes() });
  const frase = h("textarea", { name: "frase", rows: 1, maxLength: 2000, enterKeyHint: "send", placeholder: "2 ovos e 1 pão francês", autocomplete: "off", value: escrito,
    oninput: () => { escrito = frase.value; },
    onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.target.form.requestSubmit(); } } });
  /** O campo fica livre na hora; se a leitura falhar, o texto volta. */
  async function criar(texto) {
    const refeicao = onde.value;
    try {
      const r = await criarFichas(texto, aberto, refeicao, refazer);
      if (r.data !== (aberto ?? DIA) && nestaAba()) await irPara(r.data); else await refazer(); // "ontem no jantar": mostra o dia certo
    } catch (e) {
      escrito = [texto, escrito].filter(Boolean).join("\n");
      await refazer();
      throw e;
    }
  }
  async function costumes() {
    const refeicao = onde.value, xs = await ler("registro/rapidos?" + new URLSearchParams({ refeicao })).catch(() => []);
    if (refeicao !== onde.value) return;
    rapidos.replaceChildren(...(xs.length ? [h("p", { className: "fraco pequeno" }, "Um toque cria a ficha:"), h("ul", {}, xs.map((x) => h("li", {}, botao([h("span", {}, x.nome), h("span", { className: "fraco pequeno" }, x.texto)],
      async () => adicionada(await api("POST", "fichas/adicionar", { data: aberto, codigo: x.codigo, quantidade: x.quantidade, medida: x.medida, refeicao })), "toque"))))] : []));
  }
  costumes();
  const [ditar, desistir, ouvindo] = ditado((dito) => { const texto = [escrito.trim(), dito].filter(Boolean).join("\n"); escrito = ""; criar(texto).catch((e) => recado(e.message, true)); });
  return h("form", { className: "anotar", onsubmit: acao(async () => {
    const texto = frase.value.trim();
    if (!texto) { frase.focus(); throw new Error("Escreva o que você comeu, como: 2 ovos e 1 pão francês."); }
    escrito = "";
    await criar(texto);
  }) }, campo(d.data === d.hoje ? "O que você comeu?" : d.data > d.hoje ? `O que você vai comer em ${dia(d.data)}?` : `O que você comeu em ${dia(d.data)}?`, frase, "frase"),
    h("div", { className: "acoes" }, h("label", { className: "lado-a-lado" }, h("span", {}, "Refeição"), onde), h("button", { className: "principal" }, "Criar ficha"), ditar, desistir), ouvindo, repeticoes(d), rapidos);
}

// --- que dia está na tela, e a semana em volta dele
function painel(d) {
  // o ponto de cada dia: a cor do que espera a confirmação ou, sem nada esperando, se há algo anotado
  const espera = new Set([...d.esperando.map((x) => x.data), ...(d.fichas.some((f) => f.estado === "aguardando") ? [d.data] : [])]);
  const cor = (x) => espera.has(x.data) ? (x.data < d.hoje ? "laranja" : "amarela") : x.itens ? "tem" : "";
  return h("div", { className: "quando" },
    h("div", { className: "navegar" }, h("h2", {}, d.data === d.hoje ? "Hoje" : d.data === somar(d.hoje, -1) ? "Ontem" : d.data === somar(d.hoje, 1) ? "Amanhã" : maiuscula(diaCurto(d.data))), h("input", { type: "date", value: d.data, ariaLabel: "Ir para o dia", className: "auto", onchange: (e) => e.target.value && irPara(e.target.value) })),
    h("div", { className: "semana" }, botao("‹", () => irPara(somar(d.data, -7)), "leve", { ariaLabel: "Semana anterior" }),
      h("ol", {}, d.semana.map((x) => h("li", {}, h("button", { type: "button", className: cor(x), "aria-current": x.data === d.data ? "date" : null, ariaLabel: `${dia(x.data)}, ${x.itens ? plural(x.itens, "item anotado", "itens anotados") : "nada anotado"}${espera.has(x.data) ? ", falta confirmar" : ""}`, onclick: acao(() => irPara(x.data)) },
        h("span", {}, diaCurto(x.data, { weekday: "narrow" })), h("strong", {}, String(Number(x.data.slice(8)))))))),
      botao("›", () => irPara(somar(d.data, 7)), "leve", { ariaLabel: "Próxima semana" })));
}

// --- o dia por refeição
const esperando = (d, refeicao) => d.fichas.filter((f) => f.estado === "aguardando" && f.refeicao === refeicao);
const copiar = (corpo) => async () => adicionada(await api("POST", "registro/repetir", corpo));
const repetir = (d, r) => copiar({ de: r.anterior.data, refeicao: r.refeicao, para: d.data });
const oAnterior = (r) => `${diaCurto(r.anterior.data, { day: "numeric", month: "numeric" })}: ${r.anterior.itens.join(", ")}`;
/** No jantar ainda vazio: o que há no almoço do mesmo dia, confirmado ou não. */
function almocoNoJantar(d, r) {
  const almoco = d.refeicoes.find((x) => x.refeicao === "almoço");
  const nomes = r.refeicao === "jantar" ? [...almoco.itens.map((i) => i.nome), ...esperando(d, "almoço").map((f) => f.nome)] : [];
  return nomes.length > 0 && { nomes: nomes.join(", "), copiar: copiar({ de: d.data, refeicao: "almoço", para: d.data, para_refeicao: "jantar" }) };
}

/** A um toque, enquanto o almoço e o jantar deste dia estão vazios: o almoço de hoje no jantar ou, sem ele, o último de cada um. */
function repeticoes(d) {
  const linha = (titulo, texto, f) => h("li", {}, botao([h("span", {}, titulo), h("span", { className: "fraco pequeno" }, texto)], f, "toque", { title: texto }));
  const linhas = d.refeicoes.filter((r) => ["almoço", "jantar"].includes(r.refeicao) && !r.itens.length && !esperando(d, r.refeicao).length).map((r) => {
    const doAlmoco = almocoNoJantar(d, r);
    return doAlmoco ? linha("Repetir o almoço no jantar", doAlmoco.nomes, doAlmoco.copiar) : r.anterior && linha(`Repetir ${r.refeicao}`, oAnterior(r), repetir(d, r));
  }).filter(Boolean);
  return linhas.length > 0 && h("ul", { className: "repetir" }, linhas);
}

function refeicoes(d) {
  /** O que está vazio diz por quê e oferece o que dá para repetir. */
  const vazia = (r) => {
    if (esperando(d, r.refeicao).length) return h("span", { className: "pequeno" }, "falta confirmar, acima");
    const doAlmoco = almocoNoJantar(d, r);
    return [r.anterior ? h("span", { className: "anterior pequeno" }, oAnterior(r)) : h("span", { className: "pequeno" }, "nada anotado"),
      r.anterior && botao("Repetir", repetir(d, r), "leve", { ariaLabel: `Repetir ${r.refeicao} de ${dia(r.anterior.data)}: ${r.anterior.itens.join(", ")}` }),
      doAlmoco && botao("Repetir o almoço", doAlmoco.copiar, "leve", { title: doAlmoco.nomes })];
  };
  /** O que veio sem ficha primeiro; depois, cada ficha confirmada com os alimentos dela. */
  const porFicha = (itens) => [...Map.groupBy(itens, (i) => i.ficha ?? 0)].sort(([a], [b]) => a - b).map(([id, xs]) => ({ ficha: d.fichas.find((f) => f.id === id) ?? { nome: id ? "Veio de outro dia" : "Registro direto", solta: id ? null : { data: d.data, refeicao: xs[0].refeicao } }, itens: xs }));
  return h("section", { className: "dia-inteiro", ariaLabel: `O que está anotado em ${dia(d.data)}` }, d.refeicoes.map((r) => h("section", { className: r.itens.length ? "" : "vazia" },
    h("header", {}, h("h3", {}, maiuscula(r.refeicao)), !r.itens.length && vazia(r)),
    porFicha(r.itens).map(({ ficha, itens }) => [fichaAprovada(ficha, () => irPara(d.data)), h("ul", {}, itens.map((i) => h("li", {}, miniatura(i), h("button", { type: "button", className: "nome", onclick: acao(() => editar(i)) }, i.nome), h("span", { className: "fraco pequeno" }, i.texto))))]))));
}

async function editar(i) {
  const a = await ler("alimentos/" + encodeURIComponent(i.codigo)).catch(() => null);
  const medidas = a?.medidas.some((m) => m.nome === i.medida) ? opcoesDeMedida(a, i.medida) : [h("option", { value: i.medida }, i.medida), ...(a ? opcoesDeMedida(a) : [])];
  abrir(h("h2", {}, i.nome), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, q = lerNum(f.quantidade.value);
    if (!(q > 0)) throw new Error("Informe a quantidade em números.");
    await api("PATCH", `registro/${i.id}`, { quantidade: q, medida: f.medida.value, refeicao: f.refeicao.value, data: f.data.value });
    fechar(); await mostrar(registro);
  }) }, h("div", { className: "campos" }, campo("Quantidade", entrada("quantidade", num(i.quantidade), { required: true, inputMode: "decimal" })), campo("Medida", h("select", { name: "medida" }, medidas)),
    campo("Refeição", seletor("refeicao", CAMPOS.tipos, i.refeicao)), campo("Dia", entrada("data", i.data, { type: "date", required: true, max: DIA }))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"),
      botao("Tirar do registro", async () => {
        await api("DELETE", `registro/${i.id}`); fechar(); await mostrar(registro);
        recado(`Tirei ${i.nome}.`, false, a && a.medidas.some((m) => m.nome === i.medida) ? async () => { await api("POST", "registro", { data: i.data, itens: [{ codigo: i.codigo, quantidade: i.quantidade, medida: i.medida, refeicao: i.refeicao }] }); await mostrar(registro); } : null);
      }), a && botao("Ver alimento", () => verAlimento(i.codigo)), botao("Cancelar", fechar))));
}

