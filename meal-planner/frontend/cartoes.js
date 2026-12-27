// A área Alimentos, na aba Receitas: os prontos, com os valores do rótulo, e as receitas montadas com quantidades de outros alimentos.
import { CAMPOS, abrir, acao, api, atualizar, botao, cabeca, campo, entrada, fechar, h, ler, lerNum, maiuscula, num, recado, seletor } from "./base.js";
import { NUTRIENTES, buscador, comUnidade, curto, formAlimento, medir, nomeInteiro, opcoesDeMedida, quantia, resumo, verAlimento } from "./alimentos.js";
import { campoFoto, foto } from "./fotos.js";
import { feito, refeicaoAgora } from "./registro.js";

const FILTROS = [["", "Todos"], ["prontos", "Prontos"], ["montadas", "Montadas"]];
let filtro = "", busca = ""; // continuam ao voltar para a aba
const simples = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** A quantidade de um cartão: 1 pote, 1 porção, ou 100 g quando não há medida caseira. */
const uma = (a) => { const m = a.medidas[0].nome; return { medida: m, quantidade: ["g", "ml"].includes(m) ? 100 : 1 }; };
const valor = (a, v, n) => (a.minimos.includes(n) && v[n] != null ? "pelo menos " : "") + comUnidade(v[n], n);
const etiqueta = (a) => h("span", { className: "etiqueta " + (a.tipo === "receita" ? "montada" : "pronto") }, a.tipo === "receita" ? "Montada" : "Pronto");

/** verReceita: abre a receita inteira; fica em app.js. */
export async function areaAlimentos(verReceita) {
  const { prontos, montadas } = await ler("cartoes"), todos = [...prontos, ...montadas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const lista = h("div"), filtros = h("div", { className: "filtros", role: "group", ariaLabel: "Mostrar" });
  const cartao = (a) => {
    const { quantidade, medida } = uma(a), v = medir(a, quantidade, medida), receita = a.tipo === "receita";
    return h("li", { className: "cartao" }, h("div", { className: "foto" }, foto(a), etiqueta(a), botao("", () => adicionar(a), "mais", { ariaLabel: `Adicionar ${a.nome} ao dia`, title: "Adicionar ao dia" })),
      h("div", { className: "corpo" }, botao(nomeInteiro(a), () => receita ? verReceita(a.id) : verAlimento(a.codigo), "nome"),
        h("p", { className: "fraco pequeno oque" }, a.obs || (receita ? a.ingredientes.join(", ") : a.marca ? "" : "Cadastrado por você")),
        h("p", { className: "numeros" }, h("span", {}, a.minimos.includes("kcal") && "≥\u202f", h("b", {}, v.kcal == null ? "?" : curto(v.kcal, "kcal")), " kcal"), ["proteina", "gordura"].map((n) => h("span", {}, `${NUTRIENTES[n][0]} ${valor(a, v, n)}`))),
        h("p", { className: "fraco pequeno" }, quantia(a, quantidade, medida)), a.avisos?.length > 0 && h("p", { className: "aviso pequeno" }, "Conflita com suas restrições")));
  };
  const desenhar = () => {
    const conta = { "": todos.length, prontos: prontos.length, montadas: montadas.length }, termo = simples(busca.trim());
    filtros.replaceChildren(...FILTROS.map(([f, t]) => botao(`${t} (${conta[f]})`, () => { filtro = f; desenhar(); }, "", { "aria-pressed": String(f === filtro) })));
    const xs = (filtro === "prontos" ? prontos : filtro === "montadas" ? montadas : todos).filter((a) => simples([a.nome, a.marca, a.obs, ...(a.ingredientes ?? [])].join(" ")).includes(termo));
    lista.replaceChildren(xs.length ? h("ul", { className: "cartoes" }, xs.map(cartao)) : h("div", { className: "vazio" }, h("p", {}, termo ? `Nada com "${busca.trim()}" aqui.`
      : filtro === "montadas" ? "Monte a primeira: escolha os alimentos básicos e a quantidade de cada um, e os valores são somados." : filtro === "prontos" ? "Aqui ficam os alimentos que já vêm com a tabela nutricional, como um iogurte ou uma barra."
        : "Cadastre um alimento pronto, com os valores do rótulo, ou monte uma receita com os alimentos básicos.")));
  };
  desenhar();
  return h("section", {}, cabeca("Alimentos", botao("Novo alimento pronto", () => formAlimento(null, () => atualizar())), botao("Montar receita", () => montar(), "principal")),
    h("div", { className: "acoes filtrar" }, filtros, (todos.length > 6 || busca) && entrada("procurar", busca, { type: "search", className: "auto", placeholder: "Buscar", ariaLabel: "Buscar em Alimentos", oninput: (e) => { busca = e.target.value; desenhar(); } })), lista);
}

/** O botão de mais: em que refeição de hoje entra, e quanto. */
export function adicionar(a) {
  let refeicao = refeicaoAgora();
  const primeira = uma(a), quanto = entrada("quantidade", num(primeira.quantidade), { inputMode: "decimal", ariaLabel: "Quantidade" }), medida = h("select", { name: "medida", ariaLabel: "Medida" }, opcoesDeMedida(a, primeira.medida));
  const refeicoes = h("div", { className: "refeicoes", role: "group", ariaLabel: "Refeição" }), previa = h("p", { role: "status" }), enviar = h("button", { className: "principal" });
  const mudar = () => {
    const v = medir(a, lerNum(quanto.value), medida.value);
    previa.textContent = v ? CAMPOS.nutrientes.map((n) => `${NUTRIENTES[n][0]}: ${valor(a, v, n)}`).join(", ") + "." : "Informe a quantidade em números.";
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

/** Montar ou editar uma receita. Ingrediente que veio escrito, da IA ou da Cortana, aparece como está e pode ser tirado. */
export async function montar(id) {
  const [r, contas, item, basicos] = await Promise.all([...(id ? [ler(`receitas/${id}`), ler(`receitas/${id}/nutrientes`), ler(`alimentos/receita:${id}`)] : [null, null, null]), ler("basicos")]);
  const partes = await Promise.all((r?.ingredientes ?? []).map(async (i, k) => i.codigo && !contas.ingredientes[k].problema ? { a: await ler("alimentos/" + encodeURIComponent(i.codigo)), quantidade: i.vezes, medida: i.medida } : { escrito: i, conta: contas.ingredientes[k] }));
  const lista = h("ul", { className: "monta" }), soma = h("dl", { className: "soma" }), falta = h("p", { className: "aviso pequeno" }), imagem = campoFoto(item);
  const porcoes = entrada("porcoes", r ? num(r.porcoes) : "1", { required: true, inputMode: "decimal", oninput: () => somar() });
  const valores = (p) => p.a ? medir(p.a, p.quantidade, p.medida) : p.conta;
  function somar() {
    const vs = partes.filter((p) => !p.conta?.tempero).map((p) => [p, valores(p)]), n = lerNum(porcoes.value), dividir = n > 0 ? n : 1;
    const semValor = (k) => vs.some(([, v]) => v?.[k] == null);
    soma.replaceChildren(...CAMPOS.nutrientes.map((k) => h("div", {}, h("dt", {}, NUTRIENTES[k][0]), h("dd", {}, !vs.some(([, v]) => v?.[k] != null) ? vs.length ? "sem valor" : "0" : (semValor(k) ? "≥\u202f" : "") + comUnidade(vs.reduce((s, [, v]) => s + (v?.[k] ?? 0), 0) / dividir, k)))));
    const quais = vs.filter(([, v]) => !v || CAMPOS.nutrientes.some((k) => v[k] == null)).map(([p]) => p.a?.nome ?? p.escrito.nome);
    falta.textContent = quais.length ? `Sem todos os valores: ${quais.join(", ")}. A soma conta só o que existe.` : "";
  }
  const linha = (p) => {
    const tirar = botao("Tirar", () => { partes.splice(partes.indexOf(p), 1); desenhar(); }, "leve", { ariaLabel: `Tirar ${p.a?.nome ?? p.escrito.nome}` });
    if (!p.a) return h("li", {}, h("strong", {}, p.escrito.nome), h("span", { className: "vale fraco pequeno" }, [p.conta.texto, p.conta.problema ?? resumo(p.conta)].join(": ")), tirar);
    const vale = h("span", { className: "vale fraco pequeno" }), quanto = entrada("q", num(p.quantidade), { inputMode: "decimal", ariaLabel: `Quantidade de ${p.a.nome}` });
    const contar = () => { const v = valores(p); vale.textContent = v ? `${["g", "ml"].includes(p.medida) ? "" : `${curto(v.base)} ${p.a.unidade === "un" ? "un" : p.a.unidade}: `}${resumo(v)}` : "Diga quanto."; };
    quanto.oninput = () => { p.quantidade = lerNum(quanto.value); contar(); somar(); };
    contar();
    return h("li", {}, h("strong", {}, nomeInteiro(p.a)), passos(quanto, () => ["g", "ml"].includes(p.medida) ? 10 : p.medida === "unidade" ? 1 : 0.5),
      h("select", { name: "m", ariaLabel: `Medida de ${p.a.nome}`, onchange: (e) => { p.medida = e.target.value; quanto.value = ["g", "ml"].includes(p.medida) ? "100" : "1"; quanto.oninput(); } }, opcoesDeMedida(p.a, p.medida)), vale, tirar);
  };
  const desenhar = () => { lista.replaceChildren(...partes.map(linha)); somar(); };
  const juntar = (a) => { partes.push({ a, ...uma(a) }); desenhar(); const campoDeBusca = achar.querySelector("input"); campoDeBusca.value = ""; campoDeBusca.dispatchEvent(new Event("input")); lista.lastChild.querySelector("input").select(); };
  // Sem nada escrito, os básicos ficam a um toque; escrevendo, vale a tabela inteira.
  const [achar, achados] = buscador("", juntar, async () => basicos.length ? h("ul", { className: "toques" }, basicos.map((a) => h("li", {}, botao(a.nome, () => juntar(a), "toque")))) : h("p", { className: "fraco pequeno" }, "Escreva o nome do alimento."), "Adicionar ingrediente",
    { filtrar: (a) => a.tipo !== "receita", cadastrar: false });
  // Enter na quantidade ou na busca vai para o próximo ingrediente, em vez de salvar a receita pela metade.
  const proximo = achar.querySelector("input");
  lista.onkeydown = proximo.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); proximo.focus(); } };
  const minutos = (nome, v) => entrada(nome, v, { inputMode: "numeric" }), area = h("textarea", { name: "passos", value: r?.passos.join("\n") ?? "", rows: 5 });
  desenhar();
  abrir(h("h2", {}, r ? "Editar receita" : "Montar receita"), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, n = lerNum(porcoes.value), d = { nome: f.nome.value, obs: f.obs.value, tipo: f.tipo.value, porcoes: n, preparo_min: lerNum(f.preparo.value), cozimento_min: lerNum(f.cozimento.value), armazenamento: f.armazenamento.value,
      passos: area.value.split("\n").map((x) => x.trim()).filter(Boolean), tags: f.tags.value.split(",").map((x) => x.trim()).filter(Boolean),
      ingredientes: partes.map((p) => p.a ? { nome: p.a.nome, codigo: p.a.codigo, quantidade: p.quantidade, medida: p.medida } : { nome: p.escrito.nome, quantidade: p.escrito.quantidade, unidade: p.escrito.unidade }) };
    if (!partes.length) throw new Error("Escolha pelo menos um ingrediente.");
    const ruim = partes.find((p) => p.a && !(p.quantidade > 0));
    if (ruim) throw new Error(`Quanto de ${ruim.a.nome}?`);
    if (!(n > 0)) throw new Error("Diga quantas porções a receita rende.");
    const salva = await (r ? api("PATCH", `receitas/${id}`, d) : api("POST", "receitas", d));
    fechar(); await imagem.guardar(`receita:${salva.id}`);
    atualizar(); recado(`${salva.nome} está em Alimentos.`);
  }) }, h("div", { className: "campos" }, campo("Nome", entrada("nome", r?.nome, { required: true, maxLength: 120, placeholder: "Omelete" })), campo("O que é (opcional)", entrada("obs", r?.obs, { maxLength: 1000 }))), imagem.no,
    h("div", { className: "grupo" }, h("h3", {}, "O que vai nela"), lista, achar, achados),
    h("div", { className: "campos" }, campo("Rende quantas porções?", porcoes), campo("Refeição mais comum", seletor("tipo", CAMPOS.tipos, r?.tipo ?? refeicaoAgora()))),
    h("div", { role: "status" }, h("h3", {}, "Valores de 1 porção"), soma, falta),
    h("details", { open: !!r?.passos.length }, h("summary", {}, "Modo de preparo e outros detalhes"), h("div", { className: "grupo" }, h("div", { className: "campos" }, campo("Preparo (min)", minutos("preparo", r?.preparo_min)), campo("Cozimento (min)", minutos("cozimento", r?.cozimento_min))),
      campo("Modo de preparo, um passo por linha", area), campo("Como guardar", entrada("armazenamento", r?.armazenamento)), campo("Etiquetas, separadas por vírgula", entrada("tags", r?.tags.join(", "))))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar receita"), botao("Cancelar", fechar))));
}
