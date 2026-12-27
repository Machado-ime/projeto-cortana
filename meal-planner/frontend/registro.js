// Registro do que foi comido: a tela que abre primeiro.
import { CAMPOS, DIA, $, abrir, acao, api, botao, campo, dia, diaCurto, entrada, fechar, h, ir, ler, lerNum, maiuscula, mostrar, num, plural, recado, rever, seletor, somar } from "./base.js";
import { NUTRIENTES, comUnidade, curto, escolherAlimento, opcoesDeMedida, verAlimento } from "./alimentos.js";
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
  return [h("div", { className: "registro" }, anotar(d), fichasQueEsperam(d, irPara, () => irPara(d.data)), painel(d), refeicoes(d))];
}

// De volta à janela depois de um tempo: o dia ou a refeição podem ter mudado, e a Cortana pode ter anotado algo.
const voltar = () => setTimeout(() => { if ($("tela").querySelector(".registro") && document.visibilityState === "visible" && Date.now() - vistoEm >= 30_000) rever(); }, 400);
addEventListener("focus", voltar);
document.addEventListener("visibilitychange", voltar);

/** Depois de gravar: mostra o dia, conta o total e deixa desfazer. */
export async function feito(r, ficar) { // ficar: não sai da aba em que a pessoa está
  const nomes = r.itens.map((i) => i.nome), t = r.total_do_dia, onde = r.data === DIA ? "Hoje" : `Em ${dia(r.data)}`;
  if (!ficar && !nestaAba()) ir("registro");
  if (!ficar || nestaAba()) await irPara(r.data);
  recado(`Anotei ${nomes.length > 3 ? plural(nomes.length, "item", "itens") : nomes.join(", ")}. ${onde}: ${t.faltam.kcal || t.faltam.proteina ? "pelo menos " : ""}${curto(t.kcal, "kcal")} kcal e ${curto(t.proteina)} g de proteína.`, false, async () => {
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
      botao("Procurar alimento", () => escolherAlimento("Procurar alimento", "", (a) => verAlimento(a.codigo, d.data, onde.value)), "leve")), ouvindo, rapidos);
}

// --- totais, metas e semana
function painel(d) {
  const metas = Object.fromEntries(d.metas.map((m) => [m.nutriente, m]));
  const total = (n, grande) => {
    const m = metas[n];
    return h("div", { className: grande ? "total grande" : "total" }, h("dt", {}, NUTRIENTES[n][0] + (d.total.faltam[n] ? ", pelo menos" : "")), h("dd", {}, h("span", { className: "numero" }, curto(d.total[n], n)), ` ${NUTRIENTES[n][1]}`,
      m && h("progress", { max: m.maximo ?? m.minimo, value: Math.min(m.valor, m.maximo ?? m.minimo), className: m.situacao, ariaLabel: `${NUTRIENTES[n][0]}: ${m.texto}` }),
      m && h("p", { className: "meta pequeno" }, h("span", { className: m.situacao === "passou" ? "aviso" : "" }, m.texto), " ", h("span", { className: "fraco" }, alvo(m, n)))));
  };
  const seguinte = d.semana[0].data > somar(d.hoje, -7);
  const semKcal = (x) => x.sem_kcal > 0 ? "mais de " : "";
  return h("aside", { className: "lado", ariaLabel: "Resumo do dia" },
    h("div", { className: "navegar" }, h("h2", {}, d.data === d.hoje ? "Hoje" : d.data === somar(d.hoje, -1) ? "Ontem" : maiuscula(diaCurto(d.data))), h("input", { type: "date", value: d.data, max: d.hoje, ariaLabel: "Ir para o dia", className: "auto", onchange: (e) => e.target.value && irPara(e.target.value) })),
    h("div", { className: "semana" }, botao("‹", () => irPara(somar(d.data, -7)), "leve", { ariaLabel: "Semana anterior" }),
      h("ol", {}, d.semana.map((x) => h("li", {}, h("button", { type: "button", disabled: x.data > d.hoje, "aria-current": x.data === d.data ? "date" : null, ariaLabel: `${dia(x.data)}, ${x.itens ? `${semKcal(x)}${curto(x.kcal ?? 0, "kcal")} kcal` : "nada anotado"}`, onclick: acao(() => irPara(x.data)) },
        h("span", {}, diaCurto(x.data, { weekday: "narrow" })), h("strong", {}, String(Number(x.data.slice(8)))), h("span", { className: "kcal" }, x.itens ? curto(x.kcal ?? 0, "kcal") : " "))))),
      botao("›", () => irPara(somar(d.data, 7) > d.hoje ? d.hoje : somar(d.data, 7)), "leve", { ariaLabel: "Próxima semana", disabled: seguinte })),
    h("dl", { className: "totais" }, ["kcal", "proteina", "gordura"].map((n) => total(n, true)), ["carboidrato", "fibra"].map((n) => total(n))),
    h("div", { className: "acoes" }, botao(d.plano.desde ? "Mudar metas" : "Definir metas", formMetas), d.plano.nome && h("span", { className: "fraco pequeno" }, d.plano.nome)));
}
const alvo = (m, n) => (m.minimo != null && m.maximo != null ? `${curto(m.minimo, n)} a ${curto(m.maximo, n)}` : m.minimo != null ? `mínimo ${curto(m.minimo, n)}` : `máximo ${curto(m.maximo, n)}`) + ` ${NUTRIENTES[n][1]}`;

// --- o dia por refeição
function refeicoes(d) {
  const colunas = ["kcal", "proteina", "gordura"];
  const celula = (v, n, falta) => h("td", { title: v == null ? "O cadastro não tem esse valor" : null }, v == null ? "?" : (falta ? "≥\u202f" : "") + curto(v, n));
  const semValor = Object.keys(d.total.faltam).length > 0;
  /** O que veio solto primeiro; depois, cada ficha aprovada com os alimentos dela. */
  const porFicha = (itens) => [...Map.groupBy(itens, (i) => i.ficha ?? 0)].sort(([a], [b]) => a - b).map(([id, xs]) => ({ ficha: d.fichas.find((f) => f.id === id), itens: xs }));
  return h("section", { className: "dia-inteiro" }, h("table", { className: "tabela" }, h("caption", { className: "oculto" }, `O que você comeu em ${dia(d.data)}`),
    h("thead", {}, h("tr", {}, h("th", {}, "Refeição"), h("th", {}, "kcal"), h("th", {}, "Proteína"), h("th", {}, "Gordura"))),
    d.refeicoes.map((r) => h("tbody", {}, h("tr", { className: r.itens.length ? "titulo" : "titulo vazia" }, h("th", { scope: "rowgroup" }, maiuscula(r.refeicao), !r.itens.length && r.anterior && h("span", { className: "anterior pequeno" }, `Em ${dia(r.anterior.data).slice(0, 5)}: ${r.anterior.itens.join(", ")}`), r.metas.map((m) => h("span", { className: "pequeno " + (m.situacao === "passou" ? "aviso" : "fraco") }, ` ${NUTRIENTES[m.nutriente][0].toLowerCase()}: ${m.texto}`))),
      r.itens.length ? colunas.map((n) => celula(r.total[n], n, r.total.faltam[n])) : h("td", { colSpan: 3 }, !r.anterior ? h("span", { className: "pequeno" }, "nada anotado") : botao("Repetir", async () => feito(await api("POST", "registro/repetir", { de: r.anterior.data, refeicao: r.refeicao, para: d.data })), "leve",
        { title: r.anterior.itens.join(", "), ariaLabel: `Repetir ${r.refeicao} de ${dia(r.anterior.data)}: ${r.anterior.itens.join(", ")}` }))),
      porFicha(r.itens).map(({ ficha, itens }) => [ficha && fichaAprovada(ficha, () => irPara(d.data)), itens.map((i) => h("tr", {}, h("td", {}, h("button", { type: "button", className: "nome", onclick: acao(() => editar(i)) }, i.nome), h("span", { className: "fraco pequeno" }, i.texto)), colunas.map((n) => celula(i[n], n, i.minimos.includes(n)))))])))),
    semValor && h("p", { className: "fraco pequeno" }, "Alguns itens não têm todos os valores no cadastro. Onde falta, o total conta só o que existe e aparece como “pelo menos” ou “≥”. Dá para completar em Alimentos."));
}

async function editar(i) {
  const a = await ler("alimentos/" + encodeURIComponent(i.codigo)).catch(() => null);
  const medidas = a?.medidas.some((m) => m.nome === i.medida) ? opcoesDeMedida(a, i.medida) : [h("option", { value: i.medida }, i.medida), ...(a ? opcoesDeMedida(a) : [])];
  abrir(h("h2", {}, i.nome), h("p", { className: "fraco" }, CAMPOS.nutrientes.map((n) => `${NUTRIENTES[n][0].toLowerCase()} ${comUnidade(i[n], n)}`).join(", ") + "."), h("form", { onsubmit: acao(async (e) => {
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

// --- metas
async function formMetas() {
  const { atual, planos } = await ler("metas");
  const valor = (r, n, lado) => { const m = atual.metas.find((x) => x.refeicao === r && x.nutriente === n); return m?.[lado] == null ? "" : num(m[lado]); };
  const grade = (r) => h("table", { className: "tabela metas" }, h("thead", {}, h("tr", {}, h("th", {}, "Nutriente"), h("th", {}, "Mínimo"), h("th", {}, "Máximo"))), h("tbody", {}, CAMPOS.nutrientes.map((n) => h("tr", {}, h("th", { scope: "row" }, `${NUTRIENTES[n][0]} (${NUTRIENTES[n][1]})`),
    ["minimo", "maximo"].map((lado) => h("td", {}, entrada(`${lado}:${r}:${n}`, valor(r, n, lado), { inputMode: "decimal", ariaLabel: `${NUTRIENTES[n][0]}, ${lado === "minimo" ? "mínimo" : "máximo"}, ${r || "dia inteiro"}` })))))));
  const outros = planos.filter((p) => p.desde !== atual.desde);
  abrir(h("h2", {}, "Metas"), h("p", { className: "fraco" }, "Preencha só o que quiser acompanhar. Mínimo é para alcançar; máximo é para não passar. Tudo em branco desliga as metas."), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, metas = [];
    for (const refeicao of ["", ...CAMPOS.tipos]) for (const nutriente of CAMPOS.nutrientes) {
      const [minimo, maximo] = ["minimo", "maximo"].map((lado) => lerNum(f[`${lado}:${refeicao}:${nutriente}`].value));
      if (Number.isNaN(minimo) || Number.isNaN(maximo)) throw new Error("As metas precisam ser números.");
      if (minimo != null || maximo != null) metas.push({ refeicao, nutriente, minimo, maximo });
    }
    await api("PUT", "metas", { desde: f.desde.value, nome: f.nome.value, metas });
    fechar(); await mostrar(registro); recado(metas.length ? "Metas salvas." : "Metas desligadas.");
  }) }, h("div", { className: "campos" }, campo("Valem a partir de", entrada("desde", aberto ?? DIA, { type: "date", required: true })), campo("Nome do plano (opcional)", entrada("nome", atual.nome, { maxLength: 80 }))),
    h("div", {}, h("h3", {}, "Dia inteiro"), grade("")),
    h("details", { open: atual.metas.some((m) => m.refeicao) }, h("summary", {}, "Metas por refeição"), CAMPOS.tipos.map((t) => h("details", { open: atual.metas.some((m) => m.refeicao === t) }, h("summary", {}, maiuscula(t)), grade(t)))),
    h("p", { className: "fraco pequeno" }, "Os dias anteriores continuam com as metas que valiam neles."),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar metas"), botao("Cancelar", fechar))),
  planos.length > 0 && h("details", {}, h("summary", {}, "Metas guardadas"), h("ul", { className: "linhas" }, [atual, ...outros].filter((p) => p.desde).map((p) => h("li", {}, h("span", { className: "cresce" }, `Desde ${dia(p.desde)}${p.nome ? `, ${p.nome}` : ""}`), h("span", { className: "fraco pequeno" }, p.metas.length ? plural(p.metas.length, "meta", "metas") : "desligadas"),
    botao("Apagar", async () => { await api("DELETE", `metas/${p.desde}`); await mostrar(registro); await formMetas(); }, "leve"))))));
}
