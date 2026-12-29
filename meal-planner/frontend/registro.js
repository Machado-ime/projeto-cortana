// Registro do que foi comido: a tela que abre primeiro.
import { CAMPOS, DIA, $, abrir, acao, api, botao, campo, dia, diaCurto, entrada, fechar, h, ir, ler, lerNum, maiuscula, mostrar, num, plural, recado, rever, seletor, somar } from "./base.js";
import { escolherAlimento, opcoesDeMedida, verAlimento } from "./alimentos.js";
import { criarFichas, ditado, fichaAprovada, fichasQueEsperam } from "./fichas.js";

let aberto = null, vistoEm = 0; // o dia na tela (null é hoje) e quando foi lido
/** A refeição desta hora, pelo relógio do aparelho: a página pode ficar aberta o dia inteiro. */
export const refeicaoAgora = () => { const hora = new Date().toTimeString().slice(0, 5); return CAMPOS.horarios.find(([ate]) => hora < ate)?.[1] ?? "ceia"; };
const irPara = (d) => { aberto = d === DIA ? null : d; return mostrar(registro); };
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

/** Depois de gravar: mostra o dia e deixa desfazer. */
export async function feito(r, ficar) { // ficar: não sai da aba em que a pessoa está
  const nomes = r.itens.map((i) => i.nome), quais = [...new Set(r.itens.map((i) => i.refeicao))];
  const onde = (quais.length === 1 ? ` ${na(quais[0])}` : "") + (r.data === DIA ? "" : `, em ${dia(r.data)}`);
  if (!ficar && !nestaAba()) ir("registro");
  if (!ficar || nestaAba()) await irPara(r.data);
  recado(`Anotei ${nomes.length > 3 ? plural(nomes.length, "item", "itens") : nomes.join(", ")}${onde}.`, false, async () => {
    for (const i of r.itens) await api("DELETE", `registro/${i.id}`);
    if (nestaAba()) await irPara(r.data);
    recado("Desfeito.");
  });
}

// --- escrever ou ditar o que comeu
let escrito = ""; // o que está no campo sobrevive quando a tela é refeita
const nestaAba = () => !location.hash || location.hash === "#registro";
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
    rapidos.replaceChildren(...(xs.length ? [h("p", { className: "fraco pequeno" }, "Um toque registra direto, sem ficha:"), h("ul", {}, xs.map((x) => h("li", {}, botao([h("span", {}, x.nome), h("span", { className: "fraco pequeno" }, x.texto)],
      async () => feito(await api("POST", "registro", { data: aberto, itens: [{ codigo: x.codigo, quantidade: x.quantidade, medida: x.medida, refeicao }] })), "toque"))))] : []));
  }
  costumes();
  const [ditar, desistir, ouvindo] = ditado((dito) => { const texto = [escrito.trim(), dito].filter(Boolean).join("\n"); escrito = ""; criar(texto).catch((e) => recado(e.message, true)); });
  return h("form", { className: "anotar", onsubmit: acao(async () => {
    const texto = frase.value.trim();
    if (!texto) { frase.focus(); throw new Error("Escreva o que você comeu, como: 2 ovos e 1 pão francês."); }
    escrito = "";
    await criar(texto);
  }) }, campo(d.data === d.hoje ? "O que você comeu?" : `O que você comeu em ${dia(d.data)}?`, frase, "frase"),
    h("div", { className: "acoes" }, h("label", { className: "lado-a-lado" }, h("span", {}, "Refeição"), onde), h("button", { className: "principal" }, "Criar ficha"), ditar, desistir,
      botao("Procurar alimento", () => escolherAlimento("Procurar alimento", "", (a) => verAlimento(a.codigo, d.data, onde.value)), "leve")), ouvindo, repeticoes(d), rapidos);
}

// --- que dia está na tela, e a semana em volta dele
function painel(d) {
  return h("div", { className: "quando" },
    h("div", { className: "navegar" }, h("h2", {}, d.data === d.hoje ? "Hoje" : d.data === somar(d.hoje, -1) ? "Ontem" : maiuscula(diaCurto(d.data))), h("input", { type: "date", value: d.data, max: d.hoje, ariaLabel: "Ir para o dia", className: "auto", onchange: (e) => e.target.value && irPara(e.target.value) })),
    h("div", { className: "semana" }, botao("‹", () => irPara(somar(d.data, -7)), "leve", { ariaLabel: "Semana anterior" }),
      h("ol", {}, d.semana.map((x) => h("li", {}, h("button", { type: "button", disabled: x.data > d.hoje, className: x.itens ? "tem" : "", "aria-current": x.data === d.data ? "date" : null, ariaLabel: `${dia(x.data)}, ${x.itens ? plural(x.itens, "item anotado", "itens anotados") : "nada anotado"}`, onclick: acao(() => irPara(x.data)) },
        h("span", {}, diaCurto(x.data, { weekday: "narrow" })), h("strong", {}, String(Number(x.data.slice(8)))))))),
      botao("›", () => irPara(somar(d.data, 7) > d.hoje ? d.hoje : somar(d.data, 7)), "leve", { ariaLabel: "Próxima semana", disabled: d.semana[0].data > somar(d.hoje, -7) })));
}

// --- o dia por refeição
const repetir = (d, r) => async () => feito(await api("POST", "registro/repetir", { de: r.anterior.data, refeicao: r.refeicao, para: d.data }));
const oAnterior = (r) => `${diaCurto(r.anterior.data, { day: "numeric", month: "numeric" })}: ${r.anterior.itens.join(", ")}`;

/** O último almoço e o último jantar, a um toque, enquanto os deste dia estão vazios. */
function repeticoes(d) {
  const quais = d.refeicoes.filter((r) => ["almoço", "jantar"].includes(r.refeicao) && r.anterior);
  return quais.length > 0 && h("ul", { className: "repetir" }, quais.map((r) => h("li", {}, botao([h("span", {}, `Repetir ${r.refeicao}`), h("span", { className: "fraco pequeno" }, oAnterior(r))], repetir(d, r), "toque", { title: r.anterior.itens.join(", ") }))));
}

function refeicoes(d) {
  /** O que veio solto primeiro; depois, cada ficha aprovada com os alimentos dela. */
  const porFicha = (itens) => [...Map.groupBy(itens, (i) => i.ficha ?? 0)].sort(([a], [b]) => a - b).map(([id, xs]) => ({ ficha: d.fichas.find((f) => f.id === id), itens: xs }));
  return h("section", { className: "dia-inteiro", ariaLabel: `O que você comeu em ${dia(d.data)}` }, d.refeicoes.map((r) => h("section", { className: r.itens.length ? "" : "vazia" },
    h("header", {}, h("h3", {}, maiuscula(r.refeicao)), !r.itens.length && (r.anterior ? [h("span", { className: "anterior pequeno" }, oAnterior(r)), botao("Repetir", repetir(d, r), "leve", { ariaLabel: `Repetir ${r.refeicao} de ${dia(r.anterior.data)}: ${r.anterior.itens.join(", ")}` })] : h("span", { className: "pequeno" }, "nada anotado"))),
    porFicha(r.itens).map(({ ficha, itens }) => [ficha && fichaAprovada(ficha, () => irPara(d.data)), h("ul", {}, itens.map((i) => h("li", {}, h("button", { type: "button", className: "nome", onclick: acao(() => editar(i)) }, i.nome), h("span", { className: "fraco pequeno" }, i.texto))))]))));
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

