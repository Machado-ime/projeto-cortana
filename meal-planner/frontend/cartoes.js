// A aba Receitas: a ficha de cada receita, que pode ter só o começo, e os alimentos prontos cadastrados.
import { CAMPOS, DIA, abrir, acao, api, atualizar, botao, cabeca, campo, dia, entrada, fechar, h, ler, lerFaixa, lerNum, maiuscula, num, recado, seletor, somar } from "./base.js";
import { buscador, medir, nomeInteiro, opcoesDeMedida, quantia, verAlimento } from "./alimentos.js";
import { campoFoto, foto } from "./fotos.js";
import { adicionada, refeicaoAgora } from "./registro.js";

const A_GOSTO = "a gosto", PRONTOS = "Prontos";
let filtro = "", busca = ""; // continuam ao voltar para a aba
const simples = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** A quantidade de um cartão: 1 pote, 1 porção, ou 100 g quando não há medida caseira. */
const uma = (a) => { const m = a.medidas[0].nome; return { medida: m, quantidade: ["g", "ml"].includes(m) ? 100 : 1 }; };
const categoria = (a) => a.categoria ?? PRONTOS; // alimento cadastrado não tem ficha: é sempre um pronto

/** verReceita: abre a ficha inteira; fica em app.js. */
export async function areaReceitas(verReceita) {
  const { prontos, receitas } = await ler("cartoes"), todos = [...prontos, ...receitas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const lista = h("div"), filtros = h("div", { className: "filtros", role: "group", ariaLabel: "Categoria" });
  const cartao = (a) => {
    const { quantidade, medida } = uma(a), receita = a.tipo === "receita";
    return h("li", { className: "cartao" }, h("div", { className: "foto" }, foto({ ...a, foto_alt: "" }), h("span", { className: "etiqueta" }, categoria(a)), botao("", () => adicionar(a), "mais", { ariaLabel: `Adicionar ${a.nome} ao dia`, title: "Adicionar ao dia" })),
      h("div", { className: "corpo" }, botao(nomeInteiro(a), () => receita ? verReceita(a.id) : verAlimento(a.codigo), "nome"),
        h("p", { className: "fraco pequeno oque" }, a.obs || (receita ? a.ingredientes.join(", ") : a.marca ? "" : "Cadastrado por você")),
        h("p", { className: "fraco pequeno" }, receita ? [a.rendimento, a.tempo].filter(Boolean).join(", ") : quantia(a, quantidade, medida)), a.avisos?.length > 0 && h("p", { className: "aviso pequeno" }, "Conflita com suas restrições")));
  };
  const desenhar = () => {
    const termo = simples(busca.trim());
    filtros.replaceChildren(...["", ...CAMPOS.categorias_receita].map((c) => botao(`${c || "Todas"} (${todos.filter((a) => !c || categoria(a) === c).length})`, () => { filtro = c; desenhar(); }, "", { "aria-pressed": String(c === filtro) })));
    const xs = todos.filter((a) => (!filtro || categoria(a) === filtro) && simples([a.nome, a.marca, a.ficha, a.obs, ...(a.ingredientes ?? [])].join(" ")).includes(termo));
    lista.replaceChildren(xs.length ? h("ul", { className: "cartoes" }, xs.map(cartao)) : h("div", { className: "vazio" }, h("p", {}, termo ? `Nada com "${busca.trim()}" aqui.`
      : filtro ? `Nenhuma receita em ${filtro} ainda.` : "Crie a primeira ficha. O nome e a categoria bastam; ingredientes, modo de preparo e foto podem vir depois.")));
  };
  desenhar();
  return h("section", {}, cabeca("Receitas", botao("Copiar guia", copiarGuia, "", { title: "Copia as instruções para outra IA passar uma receita para o formato da ficha" }), botao("Nova receita", () => montar(), "principal")),
    h("div", { className: "acoes filtrar" }, filtros, todos.length > 0 && entrada("procurar", busca, { type: "search", className: "auto", placeholder: "Buscar", ariaLabel: "Buscar em Receitas", oninput: (e) => { busca = e.target.value; desenhar(); } })), lista);
}

/** O guia que ensina outra IA a pôr uma receita no formato da ficha. Sem acesso à área de transferência, mostra o texto já selecionado. */
async function copiarGuia() {
  const r = await fetch("guia-receita.md");
  if (!r.ok) throw new Error("Não consegui abrir o guia. Tente de novo.");
  const guia = await r.text();
  try { await navigator.clipboard.writeText(guia); } catch {
    const texto = h("textarea", { className: "guia", readOnly: true, value: guia, ariaLabel: "Guia de receita" });
    abrir(h("h2", {}, "Copie o guia"), h("p", { className: "fraco" }, "O navegador não deixou copiar sozinho. O texto já está selecionado: é só copiar."), texto, h("div", { className: "acoes" }, botao("Fechar", fechar)));
    texto.focus(); texto.select();
    return;
  }
  recado("Guia copiado. Cole em uma IA junto com a receita.");
}

/** O botão de mais: em que refeição de hoje entra, e quanto. */
export function adicionar(a) {
  let refeicao = refeicaoAgora(), data = DIA;
  const outroDia = entrada("data", DIA, { type: "date", required: true, className: "auto", ariaLabel: "Dia", onchange: () => outroDia.value && escolherDia(outroDia.value) });
  const dias = h("div", { className: "refeicoes", role: "group", ariaLabel: "Dia" }), aviso = h("p", { className: "pequeno", role: "status" });
  const escolherDia = (d) => {
    data = outroDia.value = d;
    for (const b of dias.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.value === d));
    aviso.replaceChildren(h("span", { className: `ponto ${d < DIA ? "laranja" : "amarela"}` }), d < DIA ? "Esse dia já passou: fica laranja no Registro até você confirmar." : "Fica amarela no Registro até você confirmar.");
  };
  dias.append(...[["Ontem", -1], ["Hoje", 0], ["Amanhã", 1]].map(([nome, n]) => botao(nome, () => escolherDia(somar(DIA, n)), "", { value: somar(DIA, n) })), outroDia);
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
  escolher(refeicao); escolherDia(data); mudar();
  abrir(h("h2", {}, `Adicionar ${a.nome}`), h("form", { onsubmit: acao(async () => {
    const r = await api("POST", "fichas/adicionar", { codigo: a.codigo, quantidade: lerNum(quanto.value), medida: medida.value, refeicao, data: data === DIA ? null : data });
    fechar(); await adicionada(r, true);
  }) }, h("div", { className: "campo" }, "Em que dia?", dias), h("div", { className: "campo" }, "Em que refeição?", refeicoes), h("div", { className: "campo" }, "Quanto?", h("div", { className: "acoes" }, passos(quanto, () => ["g", "ml"].includes(medida.value) ? 10 : 0.5), medida)), previa, aviso,
    h("div", { className: "acoes" }, enviar, botao("Cancelar", fechar))));
}

/** Menos e mais em volta de um campo de quantidade. */
function passos(quanto, pulo) {
  const mudar = (d) => () => { const p = pulo(), q = lerFaixa(quanto.value).quantidade; quanto.value = num(Math.max(p, (q > 0 ? q : 0) + d * p)); quanto.dispatchEvent(new Event("input")); };
  return h("div", { className: "passo" }, botao("−", mudar(-1), "", { ariaLabel: `Menos, ${quanto.ariaLabel}` }), quanto, botao("+", mudar(1), "", { ariaLabel: `Mais, ${quanto.ariaLabel}` }));
}

/** O modo de preparo, um campo por passo. Enter abre o próximo; colar várias linhas cria um passo para cada. */
function modoDePreparo(iniciais) {
  const lista = h("ol", { className: "passos escrever" });
  const campos = () => [...lista.querySelectorAll("textarea")];
  const limpo = (t) => t.replace(/^\s*(?:\d{1,2}\s*[.)-]\s+|[-•*]\s+)/, "").trim(); // "1. Bata os ovos"
  const numerar = () => campos().forEach((c, n) => { c.ariaLabel = `Passo ${n + 1}`; c.placeholder = n ? "Próximo passo" : "Bata os ovos com uma pitada de sal"; const [sobe, desce, tira] = c.closest("li").querySelectorAll("button"); sobe.ariaLabel = `Subir o passo ${n + 1}`; desce.ariaLabel = `Descer o passo ${n + 1}`; tira.ariaLabel = `Tirar o passo ${n + 1}`; sobe.disabled = !n; desce.disabled = n === campos().length - 1; });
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
    const li = h("li", {}, area, h("div", { className: "mover" }, botao("↑", () => { li.previousElementSibling?.before(li); numerar(); }, "leve"), botao("↓", () => { li.nextElementSibling?.after(li); numerar(); }, "leve"),
      botao("Tirar", () => { li.remove(); if (!campos().length) novo(); numerar(); }, "leve")));
    if (depois) depois.after(li); else lista.append(li);
    numerar();
    return area;
  };
  for (const p of iniciais.length ? iniciais : [""]) novo(p);
  return [h("div", { className: "grupo" }, lista, h("div", {}, botao("Adicionar passo", () => novo().focus()))), () => campos().map((c) => c.value.replace(/\s+/g, " ").trim()).filter(Boolean)];
}

/** O histórico de comentários e o campo para mais um. Um comentário novo nunca apaga os outros. */
export function comentarios(r, enviar = true) {
  const lista = h("ul", { className: "comentarios" }), novo = h("textarea", { name: "comentario", rows: 1, maxLength: 1000, placeholder: "O que mudar na próxima vez" });
  // Desfazer fica no próprio comentário: com a janela aberta, o aviso do pé da tela não recebe cliques.
  const mostrar = (xs, recente) => lista.replaceChildren(...xs.map((c) => h("li", {}, h("span", { className: "fraco pequeno" }, dia(c.data)), h("p", {}, c.texto),
    c.id === recente && botao("Desfazer", async () => mostrar((await api("DELETE", `comentarios/${c.id}`)).comentarios), "leve"))));
  const guardar = async (id) => {
    if (!novo.value.trim()) return;
    const c = await api("POST", `receitas/${id}/comentarios`, { texto: novo.value });
    novo.value = ""; mostrar(c.comentarios, c.id);
  };
  mostrar(r?.comentarios ?? []);
  return { guardar, no: h("div", { className: "grupo" }, h("h3", {}, "Comentários"), lista, campo("Novo comentário", novo), enviar && h("div", {}, botao("Comentar", async () => { if (!novo.value.trim()) throw new Error("Escreva o comentário."); await guardar(r.id); }))) };
}

/** Criar ou editar uma ficha. Só nome e categoria são obrigatórios. Ingrediente escrito não precisa estar na lista de alimentos. */
export async function montar(id) {
  const [r, contas, item] = await Promise.all(id ? [ler(`receitas/${id}`), ler(`receitas/${id}/nutrientes`), ler(`alimentos/receita:${id}`)] : []);
  const texto = (de, ate) => num(de) + (ate ? ` a ${num(ate)}` : "");
  const partes = await Promise.all((r?.ingredientes ?? []).map(async (i, k) => i.codigo && !contas.ingredientes[k].problema ? { a: await ler("alimentos/" + encodeURIComponent(i.codigo)), quanto: texto(i.vezes, i.ate), medida: i.medida, obs: i.obs }
    : { nome: i.nome, quanto: i.quantidade == null ? "" : texto(i.quantidade, i.ate), medida: i.unidade, obs: i.obs }));
  const lista = h("ul", { className: "monta" }), imagem = campoFoto(item), nomeDe = (p) => p.a?.nome ?? p.nome;
  const linha = (p, k) => {
    const nome = nomeDe(p), vale = h("span", { className: "vale fraco pequeno" });
    const quanto = entrada("q", p.quanto, { ariaLabel: `Quantidade de ${nome}`, oninput: () => { p.quanto = quanto.value; contar(); } }), passo = passos(quanto, () => ["g", "ml"].includes(p.medida) ? 10 : p.medida === "unidade" ? 1 : 0.5);
    const contar = () => {
      const v = p.a && p.medida !== A_GOSTO && medir(p.a, lerFaixa(p.quanto).quantidade, p.medida);
      passo.hidden = p.medida === A_GOSTO;
      vale.textContent = v && ![p.medida, "un"].includes(p.a.unidade) ? `${num(v.base)} ${p.a.unidade}` : "";
    };
    const medida = p.a ? h("select", { name: "m" }, opcoesDeMedida(p.a, p.medida), h("option", { selected: p.medida === A_GOSTO }, A_GOSTO)) : seletor("m", [...CAMPOS.unidades, A_GOSTO], p.medida);
    medida.ariaLabel = `Medida de ${nome}`;
    medida.onchange = () => { p.medida = medida.value; if (p.a) p.quanto = quanto.value = ["g", "ml"].includes(p.medida) ? "100" : "1"; else if (!p.quanto) p.quanto = quanto.value = "1"; contar(); };
    const mover = (d) => { partes.splice(k, 1); partes.splice(k + d, 0, p); desenhar(); lista.children[k + d].querySelector(".mover button:enabled").focus(); };
    contar();
    return h("li", {}, h("strong", {}, p.a ? nomeInteiro(p.a) : nome), passo, medida, vale, entrada("o", p.obs, { className: "detalhe", maxLength: 120, placeholder: "Detalhe: picado, sem casca", ariaLabel: `Detalhe de ${nome}`, oninput: (e) => { p.obs = e.target.value; } }),
      h("div", { className: "mover" }, botao("↑", () => mover(-1), "leve", { ariaLabel: `Subir ${nome}`, disabled: !k }), botao("↓", () => mover(1), "leve", { ariaLabel: `Descer ${nome}`, disabled: k === partes.length - 1 }),
        botao("Tirar", () => { partes.splice(k, 1); desenhar(); }, "leve", { ariaLabel: `Tirar ${nome}` })));
  };
  const desenhar = () => { lista.replaceChildren(...partes.map(linha)); };
  const juntar = (p) => { partes.push(p); desenhar(); const campoDeBusca = achar.querySelector("input"); campoDeBusca.value = ""; campoDeBusca.dispatchEvent(new Event("input")); lista.lastChild.querySelector("input").select(); };
  const escolhido = (a) => { const { quantidade, medida } = uma(a); juntar({ a, quanto: num(quantidade), medida }); };
  const [achar, achados] = buscador("", escolhido, async () => h("p", { className: "fraco pequeno" }, "Escreva o nome do ingrediente."), "Adicionar ingrediente",
    { filtrar: (a) => a.tipo !== "receita", cadastrar: false, escrito: (t) => juntar({ nome: maiuscula(t), quanto: "1", medida: "un" }) });
  // Enter na quantidade ou na busca vai para o próximo ingrediente, em vez de salvar a receita pela metade.
  const proximo = achar.querySelector("input");
  lista.onkeydown = proximo.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); proximo.focus(); } };
  const [preparo, lerPassos] = modoDePreparo(r?.passos ?? []), conversa = comentarios(r, false);
  desenhar();
  let salva; // se a foto falhar, salvar de novo edita a mesma ficha em vez de criar outra
  abrir(h("h2", {}, r ? `Editar ${r.ficha}` : "Nova receita"), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, d = { nome: f.nome.value, categoria: f.categoria.value, rendimento: f.rendimento.value, tempo: f.tempo.value, passos: lerPassos(), dicas: f.dicas.value.split("\n").map((x) => x.trim()).filter(Boolean), foto_alt: f.foto_alt.value,
      obs: f.obs.value, tipo: f.tipo.value, armazenamento: f.armazenamento.value, tags: f.tags.value.split(",").map((x) => x.trim()).filter(Boolean),
      ingredientes: partes.map((p) => {
        const base = { nome: nomeDe(p), obs: p.obs ?? "" }, { quantidade, ate } = lerFaixa(p.quanto);
        if (p.medida === A_GOSTO) return base;
        if (!(quantidade > 0) || ate != null && !(ate > quantidade)) throw new Error(`Quanto de ${base.nome}? Escreva um número, como 2, ou uma faixa, como 2 a 3. Sem medida certa, escolha "a gosto".`);
        return { ...base, quantidade, ate, ...(p.a ? { codigo: p.a.codigo, medida: p.medida } : { unidade: p.medida }) };
      }) };
    salva = await (id ?? salva?.id ? api("PATCH", `receitas/${id ?? salva.id}`, d) : api("POST", "receitas", d));
    await conversa.guardar(salva.id); await imagem.guardar(`receita:${salva.id}`);
    fechar(); atualizar(); recado(`${salva.nome} está em Receitas.`);
  }) }, h("div", { className: "campos" }, campo("Nome", entrada("nome", r?.nome, { required: true, maxLength: 120, placeholder: "Omelete de queijo" })), campo("Categoria", h("select", { name: "categoria", required: true }, !r && h("option", { value: "" }, "Escolha"), CAMPOS.categorias_receita.map((c) => h("option", { selected: c === (r?.categoria ?? filtro) }, c))))),
    h("div", { className: "campos" }, campo("Rendimento (opcional)", entrada("rendimento", r?.rendimento, { maxLength: 80, placeholder: "2 a 3 porções" })), campo("Tempo de preparo (opcional)", entrada("tempo", r?.tempo, { maxLength: 80, placeholder: "20 a 25 minutos" }))),
    h("div", { className: "grupo" }, h("h3", {}, "Ingredientes (opcional)"), lista, achar, achados),
    h("div", { className: "grupo" }, h("h3", {}, "Modo de preparo (opcional)"), preparo),
    campo("Dicas, uma por linha (opcional)", h("textarea", { name: "dicas", rows: 2, value: (r?.dicas ?? []).join("\n") })),
    conversa.no, imagem.no, campo("O que a foto mostra (opcional)", entrada("foto_alt", r?.foto_alt, { maxLength: 200, placeholder: "Omelete dobrada em um prato branco" })),
    h("details", { open: !!(r && (r.obs || r.armazenamento || r.tags.length)) }, h("summary", {}, "Descrição, refeição, como guardar e etiquetas"), h("div", { className: "grupo" }, h("div", { className: "campos" }, campo("O que é", entrada("obs", r?.obs, { maxLength: 1000 })), campo("Refeição mais comum", seletor("tipo", CAMPOS.tipos, r?.tipo ?? refeicaoAgora()))),
      campo("Como guardar", entrada("armazenamento", r?.armazenamento)), campo("Etiquetas, separadas por vírgula", entrada("tags", r?.tags.join(", "))))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar receita"), botao("Cancelar", fechar))));
}
