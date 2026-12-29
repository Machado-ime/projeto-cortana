// A área Alimentos, na aba Receitas: os prontos e as receitas montadas com quantidades de outros alimentos.
import { CAMPOS, abrir, acao, api, atualizar, botao, cabeca, campo, entrada, fechar, h, ler, lerNum, maiuscula, num, recado, seletor } from "./base.js";
import { buscador, formAlimento, medir, nomeInteiro, opcoesDeMedida, quantia, verAlimento } from "./alimentos.js";
import { campoFoto, foto } from "./fotos.js";
import { feito, refeicaoAgora } from "./registro.js";

const FILTROS = [["", "Todos"], ["prontos", "Prontos"], ["montadas", "Montadas"]];
let filtro = "", busca = ""; // continuam ao voltar para a aba
const simples = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** A quantidade de um cartão: 1 pote, 1 porção, ou 100 g quando não há medida caseira. */
const uma = (a) => { const m = a.medidas[0].nome; return { medida: m, quantidade: ["g", "ml"].includes(m) ? 100 : 1 }; };
const etiqueta = (a) => h("span", { className: "etiqueta " + (a.tipo === "receita" ? "montada" : "pronto") }, a.tipo === "receita" ? "Montada" : "Pronto");

/** verReceita: abre a receita inteira; fica em app.js. */
export async function areaAlimentos(verReceita) {
  const { prontos, montadas } = await ler("cartoes"), todos = [...prontos, ...montadas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const lista = h("div"), filtros = h("div", { className: "filtros", role: "group", ariaLabel: "Mostrar" });
  const cartao = (a) => {
    const { quantidade, medida } = uma(a), receita = a.tipo === "receita";
    return h("li", { className: "cartao" }, h("div", { className: "foto" }, foto(a), etiqueta(a), botao("", () => adicionar(a), "mais", { ariaLabel: `Adicionar ${a.nome} ao dia`, title: "Adicionar ao dia" })),
      h("div", { className: "corpo" }, botao(nomeInteiro(a), () => receita ? verReceita(a.id) : verAlimento(a.codigo), "nome"),
        h("p", { className: "fraco pequeno oque" }, a.obs || (receita ? a.ingredientes.join(", ") : a.marca ? "" : "Cadastrado por você")),
        h("p", { className: "fraco pequeno" }, quantia(a, quantidade, medida)), a.avisos?.length > 0 && h("p", { className: "aviso pequeno" }, "Conflita com suas restrições")));
  };
  const desenhar = () => {
    const conta = { "": todos.length, prontos: prontos.length, montadas: montadas.length }, termo = simples(busca.trim());
    filtros.replaceChildren(...FILTROS.map(([f, t]) => botao(`${t} (${conta[f]})`, () => { filtro = f; desenhar(); }, "", { "aria-pressed": String(f === filtro) })));
    const xs = (filtro === "prontos" ? prontos : filtro === "montadas" ? montadas : todos).filter((a) => simples([a.nome, a.marca, a.obs, ...(a.ingredientes ?? [])].join(" ")).includes(termo));
    lista.replaceChildren(xs.length ? h("ul", { className: "cartoes" }, xs.map(cartao)) : h("div", { className: "vazio" }, h("p", {}, termo ? `Nada com "${busca.trim()}" aqui.`
      : filtro === "montadas" ? "Monte a primeira: os ingredientes, com a quantidade de cada um, e o modo de preparo." : filtro === "prontos" ? "Aqui ficam os alimentos que você cadastrou, como um iogurte ou uma barra."
        : "Cadastre um alimento pronto ou monte uma receita, com ingredientes e modo de preparo.")));
  };
  desenhar();
  return h("section", {}, cabeca("Alimentos", botao("Novo alimento pronto", () => formAlimento(null, () => atualizar())), botao("Montar receita", () => montar(), "principal")),
    h("div", { className: "acoes filtrar" }, filtros, (todos.length > 6 || busca) && entrada("procurar", busca, { type: "search", className: "auto", placeholder: "Buscar", ariaLabel: "Buscar em Alimentos", oninput: (e) => { busca = e.target.value; desenhar(); } })), lista);
}

/** O botão de mais: em que refeição de hoje entra, e quanto. */
export function adicionar(a) {
  let refeicao = refeicaoAgora();
  const primeira = uma(a), quanto = entrada("quantidade", num(primeira.quantidade), { inputMode: "decimal", ariaLabel: "Quantidade" }), medida = h("select", { name: "medida", ariaLabel: "Medida" }, opcoesDeMedida(a, primeira.medida));
  const refeicoes = h("div", { className: "refeicoes", role: "group", ariaLabel: "Refeição" }), previa = h("p", { className: "aviso pequeno", role: "status" }), enviar = h("button", { className: "principal" });
  const mudar = () => {
    const v = medir(a, lerNum(quanto.value), medida.value);
    previa.textContent = v ? "" : "Informe a quantidade em números.";
    enviar.disabled = !v;
  };
  const escolher = (r) => { refeicao = r; for (const b of refeicoes.children) b.setAttribute("aria-pressed", String(b.textContent === maiuscula(r))); enviar.textContent = `Adicionar: ${r}`; };
  refeicoes.append(...CAMPOS.tipos.map((r) => botao(maiuscula(r), () => escolher(r))));
  quanto.oninput = mudar;
  medida.onchange = () => { quanto.value = ["g", "ml"].includes(medida.value) ? "100" : "1"; mudar(); };
  escolher(refeicao); mudar();
  abrir(h("h2", {}, `Adicionar ${a.nome}`), h("form", { onsubmit: acao(async () => {
    const r = await api("POST", "registro", { itens: [{ codigo: a.codigo, quantidade: lerNum(quanto.value), medida: medida.value, refeicao }] });
    fechar(); await feito(r, true);
  }) }, h("div", { className: "campo" }, "Em que refeição de hoje?", refeicoes), h("div", { className: "campo" }, "Quanto?", h("div", { className: "acoes" }, passos(quanto, () => ["g", "ml"].includes(medida.value) ? 10 : 0.5), medida)), previa,
    h("div", { className: "acoes" }, enviar, botao("Cancelar", fechar))));
}

/** Menos e mais em volta de um campo de quantidade. */
function passos(quanto, pulo) {
  const mudar = (d) => () => { const p = pulo(), q = lerNum(quanto.value); quanto.value = num(Math.max(p, (q > 0 ? q : 0) + d * p)); quanto.dispatchEvent(new Event("input")); };
  return h("div", { className: "passo" }, botao("−", mudar(-1), "", { ariaLabel: `Menos, ${quanto.ariaLabel}` }), quanto, botao("+", mudar(1), "", { ariaLabel: `Mais, ${quanto.ariaLabel}` }));
}

/** O modo de preparo, um campo por passo. Enter abre o próximo; colar várias linhas cria um passo para cada. */
function modoDePreparo(iniciais) {
  const lista = h("ol", { className: "passos escrever" });
  const campos = () => [...lista.querySelectorAll("textarea")];
  const limpo = (t) => t.replace(/^\s*(?:\d{1,2}\s*[.)-]\s+|[-•*]\s+)/, "").trim(); // "1. Bata os ovos"
  const numerar = () => campos().forEach((c, n) => { c.ariaLabel = `Passo ${n + 1}`; c.placeholder = n ? "Próximo passo" : "Bata os ovos com uma pitada de sal"; c.closest("li").querySelector("button").ariaLabel = `Tirar o passo ${n + 1}`; });
  const novo = (texto = "", depois = null) => {
    const area = h("textarea", { name: "passo", rows: 1, maxLength: 1000, value: texto, enterKeyHint: "next" });
    area.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); novo("", area.closest("li")).focus(); }
      const antes = area.closest("li").previousElementSibling;
      if (e.key === "Backspace" && !area.value && antes) { e.preventDefault(); area.closest("li").remove(); numerar(); antes.querySelector("textarea").focus(); }
    };
    area.onpaste = (e) => {
      const linhas = e.clipboardData.getData("text").split(/\r?\n/).map(limpo).filter(Boolean);
      if (linhas.length < 2) return;
      e.preventDefault();
      area.setRangeText(linhas.shift(), area.selectionStart, area.selectionEnd, "end");
      let ultimo = area;
      for (const l of linhas) ultimo = novo(l, ultimo.closest("li"));
      ultimo.focus();
    };
    const li = h("li", {}, area, botao("Tirar", () => { li.remove(); if (!campos().length) novo(); numerar(); }, "leve"));
    if (depois) depois.after(li); else lista.append(li);
    numerar();
    return area;
  };
  for (const p of iniciais.length ? iniciais : [""]) novo(p);
  return [h("div", { className: "grupo" }, lista, h("div", {}, botao("Adicionar passo", () => novo().focus()))), () => campos().map((c) => c.value.replace(/\s+/g, " ").trim()).filter(Boolean)];
}

/** Montar ou editar uma receita. Ingrediente escrito, por ele ou pela Cortana, não precisa estar na lista de alimentos. */
export async function montar(id) {
  const [r, contas, item, basicos] = await Promise.all([...(id ? [ler(`receitas/${id}`), ler(`receitas/${id}/nutrientes`), ler(`alimentos/receita:${id}`)] : [null, null, null]), ler("basicos")]);
  const partes = await Promise.all((r?.ingredientes ?? []).map(async (i, k) => i.codigo && !contas.ingredientes[k].problema ? { a: await ler("alimentos/" + encodeURIComponent(i.codigo)), quantidade: i.vezes, medida: i.medida } : { escrito: { nome: i.nome, unidade: i.unidade }, quantidade: i.quantidade }));
  const lista = h("ul", { className: "monta" }), imagem = campoFoto(item);
  const porcoes = entrada("porcoes", r ? num(r.porcoes) : "1", { required: true, inputMode: "decimal" });
  const linha = (p) => {
    const tirar = botao("Tirar", () => { partes.splice(partes.indexOf(p), 1); desenhar(); }, "leve", { ariaLabel: `Tirar ${p.a?.nome ?? p.escrito.nome}` });
    if (!p.a) {
      const quanto = entrada("q", num(p.quantidade), { inputMode: "decimal", ariaLabel: `Quantidade de ${p.escrito.nome}`, oninput: () => { p.quantidade = lerNum(quanto.value); } });
      return h("li", {}, h("strong", {}, p.escrito.nome), passos(quanto, () => ["g", "ml"].includes(p.escrito.unidade) ? 10 : 0.5),
        seletor("m", CAMPOS.unidades, p.escrito.unidade, { ariaLabel: `Medida de ${p.escrito.nome}`, onchange: (e) => { p.escrito.unidade = e.target.value; } }), h("span", { className: "vale fraco pequeno" }, "Escrito, sem ligação com um alimento"), tirar);
    }
    const vale = h("span", { className: "vale fraco pequeno" }), quanto = entrada("q", num(p.quantidade), { inputMode: "decimal", ariaLabel: `Quantidade de ${p.a.nome}` });
    const contar = () => { const v = medir(p.a, p.quantidade, p.medida); vale.textContent = !v ? "Diga quanto." : [p.medida, "un"].includes(p.a.unidade) ? "" : `${num(v.base)} ${p.a.unidade}`; };
    quanto.oninput = () => { p.quantidade = lerNum(quanto.value); contar(); };
    contar();
    return h("li", {}, h("strong", {}, nomeInteiro(p.a)), passos(quanto, () => ["g", "ml"].includes(p.medida) ? 10 : p.medida === "unidade" ? 1 : 0.5),
      h("select", { name: "m", ariaLabel: `Medida de ${p.a.nome}`, onchange: (e) => { p.medida = e.target.value; quanto.value = ["g", "ml"].includes(p.medida) ? "100" : "1"; quanto.oninput(); } }, opcoesDeMedida(p.a, p.medida)), vale, tirar);
  };
  const desenhar = () => { lista.replaceChildren(...partes.map(linha)); };
  const juntar = (p) => { partes.push(p); desenhar(); const campoDeBusca = achar.querySelector("input"); campoDeBusca.value = ""; campoDeBusca.dispatchEvent(new Event("input")); lista.lastChild.querySelector("input").select(); };
  // Sem nada escrito, os básicos ficam a um toque; escrevendo, vale a tabela inteira.
  const [achar, achados] = buscador("", (a) => juntar({ a, ...uma(a) }), async () => basicos.length ? h("ul", { className: "toques" }, basicos.map((a) => h("li", {}, botao(a.nome, () => juntar({ a, ...uma(a) }), "toque")))) : h("p", { className: "fraco pequeno" }, "Escreva o nome do alimento."), "Adicionar ingrediente",
    { filtrar: (a) => a.tipo !== "receita", cadastrar: false, escrito: (t) => juntar({ escrito: { nome: maiuscula(t), unidade: "un" }, quantidade: 1 }) });
  // Enter na quantidade ou na busca vai para o próximo ingrediente, em vez de salvar a receita pela metade.
  const proximo = achar.querySelector("input");
  lista.onkeydown = proximo.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); proximo.focus(); } };
  const minutos = (nome, v) => entrada(nome, v, { inputMode: "numeric" }), [preparo, lerPassos] = modoDePreparo(r?.passos ?? []);
  desenhar();
  abrir(h("h2", {}, r ? "Editar receita" : "Montar receita"), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, n = lerNum(porcoes.value), d = { nome: f.nome.value, obs: f.obs.value, tipo: f.tipo.value, porcoes: n, preparo_min: lerNum(f.preparo.value), cozimento_min: lerNum(f.cozimento.value), armazenamento: f.armazenamento.value,
      passos: lerPassos(), tags: f.tags.value.split(",").map((x) => x.trim()).filter(Boolean),
      ingredientes: partes.map((p) => p.a ? { nome: p.a.nome, codigo: p.a.codigo, quantidade: p.quantidade, medida: p.medida } : { nome: p.escrito.nome, quantidade: p.quantidade, unidade: p.escrito.unidade }) };
    if (!partes.length) throw new Error("Escolha pelo menos um ingrediente.");
    const ruim = partes.find((p) => !(p.quantidade > 0));
    if (ruim) throw new Error(`Quanto de ${ruim.a?.nome ?? ruim.escrito.nome}?`);
    if (!(n > 0)) throw new Error("Diga quantas porções a receita rende.");
    const salva = await (r ? api("PATCH", `receitas/${id}`, d) : api("POST", "receitas", d));
    fechar(); await imagem.guardar(`receita:${salva.id}`);
    atualizar(); recado(`${salva.nome} está em Alimentos.`);
  }) }, h("div", { className: "campos" }, campo("Nome", entrada("nome", r?.nome, { required: true, maxLength: 120, placeholder: "Omelete" })), campo("O que é (opcional)", entrada("obs", r?.obs, { maxLength: 1000 }))), imagem.no,
    h("div", { className: "grupo" }, h("h3", {}, "Ingredientes"), lista, achar, achados),
    h("div", { className: "grupo" }, h("h3", {}, "Modo de preparo"), preparo),
    h("div", { className: "campos" }, campo("Rende quantas porções?", porcoes), campo("Refeição mais comum", seletor("tipo", CAMPOS.tipos, r?.tipo ?? refeicaoAgora()))),
    h("details", { open: !!(r && (r.preparo_min != null || r.cozimento_min != null || r.armazenamento || r.tags.length)) }, h("summary", {}, "Tempo, como guardar e etiquetas"), h("div", { className: "grupo" }, h("div", { className: "campos" }, campo("Preparo (min)", minutos("preparo", r?.preparo_min)), campo("Cozimento (min)", minutos("cozimento", r?.cozimento_min))),
      campo("Como guardar", entrada("armazenamento", r?.armazenamento)), campo("Etiquetas, separadas por vírgula", entrada("tags", r?.tags.join(", "))))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar receita"), botao("Cancelar", fechar))));
}
