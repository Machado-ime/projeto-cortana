// Os alimentos dele (nome, imagem e a setinha com a lista antiga), a Despensa com as reservas e as Compras.
import { CAMPOS, abrir, acao, api, atualizar, botao, cabeca, campo, confirmar, dia, diaCurto, entrada, fechar, h, ler, lerNum, maiuscula, num, qtd, reais, recado, seletor } from "./base.js";
import { nomeDaUnidade } from "./alimentos.js";
import { campoFoto, foto } from "./fotos.js";

const simples = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const NUTRIENTES = { kcal: ["Calorias", "kcal"], proteina: ["Proteína", "g"], gordura: ["Gordura", "g"], carboidrato: ["Carboidrato", "g"], fibra: ["Fibra", "g"] };

/** O que a lista antiga sabe do alimento. É o único lugar da tela com nutrientes. */
async function detalhes(codigo) {
  const a = await ler("alimentos/" + encodeURIComponent(codigo)), un = nomeDaUnidade(a);
  const linha = (nome, valor) => h("div", {}, h("dt", {}, nome), h("dd", {}, valor));
  return [h("p", { className: "fraco pequeno" }, `Na lista: ${a.nome}, ${a.grupo}. Valores para ${num(a.base)} ${un}.`),
    h("dl", {}, CAMPOS.nutrientes.map((n) => linha(NUTRIENTES[n][0], a[n] == null ? "sem dado" : `${num(Math.round(a[n] * 10) / 10)} ${NUTRIENTES[n][1]}`)),
      a.medidas.filter((m) => !["g", "ml", un].includes(m.nome)).map((m) => linha(`1 ${m.nome}`, `${num(m.quantidade)} ${un}`))),
    h("p", { className: "fraco pequeno" }, `${a.fonte}.`)];
}

function trocarImagem(a) {
  const imagem = campoFoto(a);
  abrir(h("h2", {}, a.nome), h("form", { onsubmit: acao(async () => { await imagem.guardar(a.codigo); fechar(); atualizar(); }) }, imagem.no,
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"), botao("Cancelar", fechar))));
}

/** Um alimento em uma lista. sub: a linha de baixo; lado: o que vem à direita; trocar: um toque na imagem escolhe outra. */
export function comida(a, { sub, lado, antes, trocar = false } = {}) {
  const imagem = a.foto && foto({ ...a, foto_alt: "" }), painel = h("div", { className: "detalhes", hidden: true });
  const seta = a.detalhe && botao("", async () => {
    if (!painel.hasChildNodes()) painel.replaceChildren(...await detalhes(a.detalhe));
    painel.hidden = !painel.hidden;
    seta.setAttribute("aria-expanded", String(!painel.hidden));
  }, "seta", { ariaLabel: `Detalhes de ${a.nome}`, title: "Detalhes", "aria-expanded": "false" });
  return h("li", { className: "comida" }, antes, trocar && a.codigo ? botao(imagem || "", () => trocarImagem(a), "imagem", { ariaLabel: `Imagem de ${a.nome}`, title: "Escolher imagem" }) : h("span", { className: "imagem" }, imagem),
    h("div", { className: "cresce" }, h("span", { className: "titulo" }, h("strong", {}, a.nome), seta), sub), lado, painel);
}

const quando = (u) => `${u.nome}, ${diaCurto(u.data)}`;
function vence(i) {
  const n = i.dias_para_vencer;
  if (n == null) return null;
  if (n < 0) return h("span", { className: "erro pequeno" }, `Venceu em ${dia(i.validade)}`);
  return h("span", { className: (n <= 5 ? "aviso" : "fraco") + " pequeno" }, n === 0 ? "Vence hoje" : n === 1 ? "Vence amanhã" : n <= 5 ? `Vence em ${n} dias` : `Vence em ${dia(i.validade)}`);
}
const camposDeQuanto = (q, un, validade) => h("div", { className: "campos" }, campo("Quantidade", entrada("quantidade", q == null ? "" : num(q), { required: true, inputMode: "decimal" })), campo("Unidade", seletor("unidade", CAMPOS.unidades, un ?? "un")),
  campo("Validade (opcional)", entrada("validade", validade, { type: "date" })));
const quanto = (f) => { const q = lerNum(f.quantidade.value); if (!(q >= 0)) throw new Error("Informe a quantidade em números."); return { quantidade: q, unidade: f.unidade.value, validade: f.validade.value || null }; };

// --- despensa
function porNaDespensa(a) {
  abrir(h("h2", {}, a.nome), h("form", { onsubmit: acao(async (e) => {
    await api("POST", "despensa", { itens: [{ nome: a.nome, ...quanto(e.target.elements) }] });
    fechar(); await atualizar(); recado(`${a.nome} na despensa.`);
  }) }, camposDeQuanto(), h("div", { className: "acoes" }, h("button", { className: "principal" }, "Pôr na despensa"), botao("Cancelar", fechar))));
}
function editar(i) {
  abrir(h("h2", {}, i.nome), h("form", { onsubmit: acao(async (e) => { await api("PATCH", `despensa/${i.id}`, quanto(e.target.elements)); fechar(); atualizar(); }) },
    camposDeQuanto(i.quantidade, i.unidade, i.validade), h("p", { className: "fraco pequeno" }, "É o total em casa, com a parte reservada."),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"),
      botao("Tirar da despensa", () => confirmar(`Tirar ${i.nome} da despensa?`, "Tirar", async () => { await api("PATCH", `despensa/${i.id}`, { quantidade: 0 }); atualizar(); })), botao("Cancelar", fechar))));
}
export async function despensa() {
  const { itens, sem } = await ler("estoque"), livres = itens.filter((i) => i.livre > 0), reservados = itens.filter((i) => i.reservado > 0);
  const linha = (i, quantidade, sub) => comida({ ...i.alimento, nome: i.nome }, { trocar: true, sub, lado: [h("span", { className: "qtd" }, qtd({ quantidade, unidade: i.unidade })), botao("Editar", () => editar(i), "leve", { ariaLabel: `Editar ${i.nome}` })] });
  return [cabeca("Despensa"),
    h("form", { className: "painel", onsubmit: acao(async (e) => { const f = e.target.elements, nome = f.nome.value.trim(); await api("POST", "despensa", { itens: [{ nome, ...quanto(f) }] }); await atualizar(); document.querySelector("#tela [name=nome]").focus(); recado(`${maiuscula(nome)} na despensa.`); }) },
      campo("Alimento", entrada("nome", "", { required: true, maxLength: 120, list: "comidas" })), h("datalist", { id: "comidas" }, [...sem, ...itens.map((i) => i.alimento)].map((a) => h("option", { value: a.nome }))),
      camposDeQuanto(), h("div", { className: "acoes" }, h("button", { className: "principal" }, "Adicionar"))),
    h("section", {}, h("h3", {}, "Disponível"), livres.length ? h("ul", { className: "linhas" }, livres.map((i) => linha(i, i.livre, vence(i))))
      : h("p", { className: "fraco" }, itens.length ? "Tudo o que há em casa está reservado." : "A despensa está vazia. Diga o que você tem em casa.")),
    h("section", {}, h("h3", {}, "Reservado"), reservados.length ? h("ul", { className: "linhas" }, reservados.map((i) => linha(i, i.reservado, [i.usos.map((u) => h("span", { className: "fraco pequeno uso" }, i.usos.length > 1 ? `${quando(u)}: ${qtd({ quantidade: u.quantidade, unidade: i.unidade })}` : quando(u))), vence(i)])))
      : h("p", { className: "fraco" }, "Nada reservado. Uma receita nos próximos dias, em amarelo, reserva os alimentos dela aqui.")),
    sem.length > 0 && h("details", { className: "bloco", open: !itens.length }, h("summary", {}, `Não tenho em casa (${sem.length})`),
      h("ul", { className: "linhas" }, sem.map((a) => comida(a, { trocar: true, lado: botao("Tenho", () => porNaDespensa(a), "", { ariaLabel: `Tenho ${a.nome}` }) }))))];
}

// --- compras
const pedido = (i) => i.quantidade == null ? i.manual ? "" : "a gosto" : qtd(i);
export async function compras() {
  const l = await ler("compras");
  const comprar = async (i, mais) => {
    const r = await api("POST", "compras/comprar", { id: i.id, ...mais }), c = r.comprado;
    await atualizar();
    recado(`${c.nome} na despensa: ${qtd(c)}.`, false, async () => { await api("POST", `compras/${c.id}/desfazer`); await atualizar(); });
  };
  const outra = (i) => abrir(h("h2", {}, i.nome), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, d = quanto(f), valor = lerNum(f.preco.value);
    if (!(d.quantidade > 0)) throw new Error("Informe quanto você comprou.");
    if (valor != null) { if (!(valor >= 0)) throw new Error("Informe o preço em números."); await api("PUT", "precos", { nome: i.nome, centavos: Math.round(valor * 100), quantidade: d.quantidade, unidade: d.unidade }); }
    fechar(); await comprar(i, d);
  }) }, i.quantidade != null && h("p", { className: "fraco" }, `A lista pede ${qtd(i)}.`), camposDeQuanto(i.quantidade, i.unidade), campo("Preço em R$ (opcional, fica guardado)", entrada("preco", "", { inputMode: "decimal" })),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Comprei"), i.manual && botao("Tirar da lista", async () => { await api("DELETE", `compras/${i.id}`); fechar(); atualizar(); }), botao("Cancelar", fechar))));
  const linha = (i) => comida({ ...i.alimento, nome: i.nome }, { trocar: true,
    antes: h("input", { type: "checkbox", ariaLabel: `Comprei ${i.nome}`, onchange: acao(async (e) => { try { await comprar(i); } catch (x) { e.target.checked = false; throw x; } }) }),
    sub: [i.usos.map((u) => h("span", { className: "fraco pequeno uso" }, `Para ${quando(u)}`)), i.notas.map((n) => h("span", { className: "aviso pequeno uso" }, maiuscula(n)))],
    lado: [h("span", { className: "qtd" }, pedido(i)), botao("Editar", () => outra(i), "leve", { ariaLabel: `Editar ${i.nome}` })] });
  return [cabeca("Compras", l.itens.length > 0 && botao("Imprimir", () => print())),
    h("p", { className: "fraco" }, "Marque o que comprou: vai direto para a despensa. ", l.custo.centavos != null && `Custo: ${reais(l.custo.centavos)}${l.custo.completo ? "" : `, com preço em ${l.custo.com_preco} de ${l.custo.itens} itens`}.`),
    l.itens.length ? h("div", { className: "colunas" }, CAMPOS.categorias.filter((c) => l.itens.some((i) => i.categoria === c)).map((c) => h("section", {}, h("h3", {}, c), h("ul", { className: "linhas" }, l.itens.filter((i) => i.categoria === c).map(linha)))))
      : h("div", { className: "vazio bloco" }, h("p", {}, "Nada para comprar. O que faltar para as receitas dos próximos dias aparece aqui.")),
    h("form", { className: "painel bloco", onsubmit: acao(async (e) => { const f = e.target.elements, q = lerNum(f.quantidade.value); if (q != null && !(q > 0)) throw new Error("Informe a quantidade em números."); await api("POST", "compras", { nome: f.nome.value, quantidade: q, unidade: q == null ? null : f.unidade.value }); atualizar(); }) },
      h("div", { className: "campos" }, campo("Acrescentar", entrada("nome", "", { required: true, maxLength: 120 })), campo("Quantidade (opcional)", entrada("quantidade", "", { inputMode: "decimal" })), campo("Unidade", seletor("unidade", CAMPOS.unidades, "un")), h("button", {}, "Acrescentar"))),
    l.comprados.length > 0 && h("section", {}, h("h3", {}, "Comprados hoje"), h("ul", { className: "linhas" }, l.comprados.map((c) => comida({ ...c.alimento, nome: c.nome }, { lado: [h("span", { className: "qtd" }, qtd(c)), botao("Desfazer", async () => { await api("POST", `compras/${c.id}/desfazer`); await atualizar(); }, "leve", { ariaLabel: `Desfazer a compra de ${c.nome}` })] }))))];
}

/** Escolher um ingrediente entre os alimentos dele, ou criar um só com o nome. */
export async function escolherComida(f) {
  const todos = await ler("comidas"), lista = h("ul", { className: "linhas" });
  const escolher = (nome) => { f(nome); busca.value = ""; desenhar(); };
  const desenhar = () => {
    const t = busca.value.trim(), achados = t ? todos.filter((a) => simples(a.nome).includes(simples(t))).slice(0, 12) : [], igual = achados.some((a) => simples(a.nome) === simples(t));
    lista.replaceChildren(...achados.map((a) => h("li", { className: "comida" }, h("span", { className: "imagem" }, a.foto && foto({ ...a, foto_alt: "" })), botao(a.nome, () => escolher(a.nome), "nome cresce"))),
      ...t && !igual ? [h("li", {}, botao(`Criar "${maiuscula(t)}"`, () => escolher(maiuscula(t))))] : []);
  };
  const busca = entrada("busca", "", { type: "search", maxLength: 120, oninput: desenhar });
  return { busca, no: [campo("Adicionar ingrediente", busca), lista] };
}
