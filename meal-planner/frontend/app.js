// As telas de planejamento, receitas, despensa e compras. Só mostra e envia: toda conta e toda regra ficam no servidor.
import { ABAS, CAMPOS, HOJE, abrir, acao, api, atualizar, botao, cabeca, campo, confirmar, dia, diaCurto, entrada, fechar, h, ir, ler, lerNum, maiuscula, marca, mostrar, navegar, num, plural, qtd, reais, recado, seletor, somar, talvez } from "./base.js";
import { pesoDaReceita, quantia } from "./alimentos.js";
import { adicionar, areaReceitas, comentarios, montar } from "./cartoes.js";
import { calendario } from "./calendario.js";
import { foto } from "./fotos.js";
import { registro } from "./registro.js";

function custo(c, porPorcao) {
  if (!c.itens || c.centavos == null) return "sem preços cadastrados";
  if (c.completo) return porPorcao && c.por_porcao != null ? `${reais(c.por_porcao)} por porção` : reais(c.centavos);
  return `${reais(c.centavos)} em ${c.com_preco} de ${c.itens} itens com preço`;
}

// --- semana: o calendário das fichas e, recolhido, o planejamento de onde sai a lista de mercado
async function semana(inicio) {
  const [dias, plano] = await Promise.all([calendario(partesDaReceita), planejamento(inicio)]);
  return [cabeca("Semana"), dias, h("details", { className: "bloco", open: !!inicio }, h("summary", {}, "Planejamento da lista de mercado"), h("div", { className: "grupo" }, plano))];
}
async function planejamento(inicio) {
  const [planos, plano] = await Promise.all([ler("planos"), talvez("plano" + (inicio ? `?semana=${inicio}` : ""))]);
  const escolher = planos.length > 0 && h("select", { ariaLabel: "Semana", className: "auto", onchange: (e) => mostrar(() => semana(e.target.value)) },
    planos.map((p) => h("option", { value: p.semana_inicio, selected: p.semana_inicio === plano?.semana_inicio }, `Semana de ${dia(p.semana_inicio)}`)));
  if (!plano) return [cabeca("Nenhuma refeição planejada", escolher), h("div", { className: "vazio" },
    h("p", {}, "Monte a semana com as receitas que você já tem."),
    h("div", { className: "acoes" }, botao("Usar uma receita", () => juntarReceita(HOJE), "principal")))];
  const refazer = () => mostrar(() => semana(plano.semana_inicio));
  const dias = Array.from({ length: 7 }, (_, i) => somar(plano.semana_inicio, i));
  const orc = plano.orcamento_centavos;
  return [
    cabeca(`Semana de ${dia(plano.semana_inicio)}`, escolher, botao("Acrescentar receita", () => juntarReceita(plano.semana_inicio)),
      botao(plano.lista_id ? "Refazer lista de mercado" : "Gerar lista de mercado", async () => { await api("POST", `planos/${plano.id}/lista`); ir("compras"); }, "principal")),
    h("div", { className: "dias" }, dias.map((d) => h("div", { className: "dia" + (d === HOJE ? " hoje" : "") }, h("h3", {}, diaCurto(d) + (d === HOJE ? ", hoje" : "")),
      plano.refeicoes.filter((m) => m.data === d).map((m) => h("div", { className: "refeicao" + (m.cozida_em ? " feita" : "") },
        h("span", { className: "pequeno fraco" }, maiuscula(m.tipo)),
        m.receita_id ? h("button", { type: "button", className: "nome", onclick: acao(() => verReceita(m.receita_id, m.porcoes)) }, m.nome) : h("strong", {}, m.nome),
        h("span", { className: "pequeno fraco" }, plural(m.porcoes, "porção", "porções") + (m.cozida_em ? ", feita" : "")),
        !m.cozida_em && h("div", { className: "acoes" },
          botao("Já fiz", async () => { baixa(await api("POST", `refeicoes/${m.id}/cozida`)); refazer(); }, "leve"),
          botao("Tirar", () => confirmar(`Tirar "${m.nome}" desta semana?`, "Tirar", async () => { await api("DELETE", `refeicoes/${m.id}`); refazer(); }), "leve"))))))),
    h("section", {}, h("h3", {}, "Custo dos ingredientes"), h("p", {}, custo(plano.custo) + (orc != null ? `. Orçamento da semana: ${reais(orc)}.` : ".")),
      !plano.custo.completo && h("p", { className: "fraco pequeno" }, "O valor usa só os preços que você cadastrou na lista de mercado.")),
    plano.lote.length > 0 && h("section", {}, h("h3", {}, plano.prepara_em_lote && plano.semana_inicio >= HOJE ? `Preparo em lote para ${diaCurto(plano.semana_inicio)}` : "Vale preparar de uma vez"),
      h("ul", { className: "linhas" }, plano.lote.map((l) => h("li", {}, h("span", { className: "cresce" }, maiuscula(l.nome), h("br"), h("span", { className: "fraco pequeno" }, "Para " + l.refeicoes.join(" e "))), h("span", { className: "qtd" }, l.quantidade))))),
  ];
}
function baixa(r) {
  if (!r.nao_baixados.length) return recado(r.baixados.length ? "Registrada. Os ingredientes saíram da despensa." : "Registrada.");
  abrir(h("h2", {}, `"${r.refeicao}" registrada`), r.baixados.length > 0 && h("p", {}, "Saíram da despensa: " + r.baixados.map((i) => `${i.nome} (${i.texto})`).join(", ") + "."),
    h("div", {}, h("h3", {}, "Não foram descontados"), h("ul", { className: "linhas" }, r.nao_baixados.map((i) => h("li", {}, h("span", { className: "cresce" }, `${i.nome}, ${i.texto}`), h("span", { className: "fraco pequeno" }, i.motivo))))),
    botao("Entendi", fechar, "principal"));
}
async function juntarReceita(inicio) {
  const rs = await ler("receitas");
  if (!rs.length) { ir("receitas"); return recado("Cadastre uma receita primeiro."); }
  abrir(h("h2", {}, "Acrescentar ao planejamento"), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements;
    const p = await api("POST", "planos", { semana: f.data.value, refeicoes: [{ receita_id: Number(f.receita.value), porcoes: lerNum(f.porcoes.value), data: f.data.value }] });
    fechar(); mostrar(() => semana(p.semana_inicio));
  }) }, campo("Receita", h("select", { name: "receita" }, rs.map((r) => h("option", { value: r.id }, r.nome)))),
    h("div", { className: "campos" }, campo("Dia", entrada("data", inicio < HOJE && somar(inicio, 6) >= HOJE ? HOJE : inicio, { type: "date", required: true })), campo("Porções", entrada("porcoes", "", { inputMode: "decimal", placeholder: "as da receita" }))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Acrescentar"), botao("Cancelar", fechar))));
}

// --- receitas
function partesDaReceita(r) {
  const quanto = (i) => { // "2 a 3 colheres de sopa", "2 fatias (40 g)" ou "a gosto"
    if (i.quantidade == null) return i.unidade;
    const n = i.vezes ?? i.quantidade, maior = i.ate ?? n, nome = i.medida ?? (i.unidade === "un" ? "unidade" : i.unidade);
    const t = nome.length > 2 ? quantia({ unidade: i.unidade, medidas: i.medida && !i.ate ? [{ nome, quantidade: i.quantidade / n }] : [] }, maior, nome) : `${num(maior)} ${nome}`;
    return i.ate ? `${num(n)} a ${t}` : t;
  };
  return [h("div", { className: "ficha-topo" }, h("div", { className: "foto" }, foto({ ...r, foto_alt: r.foto_alt || `Foto de ${r.nome}` })),
      h("dl", { className: "dados" }, [["Ficha", r.ficha], ["Categoria", r.categoria], ["Rendimento", r.rendimento], ["Tempo de preparo", r.tempo]].filter(([, v]) => v).map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v))))), r.obs && h("p", {}, r.obs),
    (r.avisos ?? []).map((a) => h("p", { className: "aviso" }, a)),
    r.ingredientes.length > 0 && h("div", {}, h("h3", {}, "Ingredientes"), h("ul", { className: "linhas" }, r.ingredientes.map((i) => h("li", {}, h("span", { className: "cresce" }, i.nome, i.obs && h("span", { className: "fraco pequeno" }, `, ${i.obs}`)), h("span", { className: "qtd" }, quanto(i)))))),
    r.passos.length > 0 && h("div", {}, h("h3", {}, "Modo de preparo"), h("ol", { className: "passos" }, r.passos.map((p) => h("li", {}, h("span", {}, p))))),
    r.dicas.length > 0 && h("div", {}, h("h3", {}, "Dicas"), h("ul", { className: "dicas" }, r.dicas.map((d) => h("li", {}, d)))),
    r.armazenamento && h("div", {}, h("h3", {}, "Como guardar"), h("p", {}, r.armazenamento)),
    r.origem === "IA local" && h("p", { className: "fraco pequeno" }, "Receita escrita pela IA local. Confira tempos e ponto de cozimento, principalmente de carnes, e os rótulos, se tiver alergia.")];
}
const corpoReceita = (r) => [h("h2", { tabIndex: -1, autofocus: true }, r.nome), partesDaReceita(r)];
async function verReceita(id, porcoes) {
  const [item, r, peso] = await Promise.all([ler(`alimentos/receita:${id}`), ler(`receitas/${id}` + (porcoes ? `?porcoes=${porcoes}` : "")), pesoDaReceita(id, () => verReceita(id, porcoes))]);
  const excluir = async () => { await api("POST", `receitas/${id}/arquivar`); fechar(); atualizar(); recado(`${r.nome} foi excluída. Ela fica em Receitas excluídas.`, false, async () => { await api("POST", `receitas/${id}/arquivar?arquivar=false`); atualizar(); }); };
  abrir(corpoReceita({ ...r, codigo: item.codigo, foto: item.foto }), comentarios(r).no,
    h("details", { open: !!porcoes }, h("summary", {}, "Porções, peso e custo"), h("div", { className: "grupo" }, h("form", { onsubmit: acao(async (e) => { const n = lerNum(e.target.elements.porcoes.value); if (!(n > 0)) throw new Error("Informe as porções."); await verReceita(id, n); }) },
      h("div", { className: "acoes" }, campo("Ajustar porções", entrada("porcoes", num(r.porcoes), { inputMode: "decimal", size: 6 })), h("button", {}, "Recalcular"))), r.ingredientes.length > 0 && peso,
    h("p", { className: "fraco pequeno" }, `Custo: ${custo(r.custo, true)}. ` + (r.usos.length ? `Usada ${plural(r.usos.length, "vez", "vezes")}, a última em ${dia(r.usos[0].data)}.` : "Nunca usada.")))),
    h("div", { className: "acoes" }, !r.arquivada && botao("Adicionar ao dia", () => adicionar(item), "principal"), botao("Editar", () => montar(id)),
      r.arquivada ? botao("Recuperar", async () => { await api("POST", `receitas/${id}/arquivar?arquivar=false`); fechar(); atualizar(); }) : botao("Excluir", excluir),
      botao("Fechar", fechar)));
}
async function receitas() {
  const [area, arquivadas] = await Promise.all([areaReceitas(verReceita), ler("receitas?arquivadas=true")]);
  return [area, arquivadas.length > 0 && h("details", { className: "bloco" }, h("summary", {}, `Receitas excluídas (${arquivadas.length})`),
    h("ul", { className: "linhas" }, arquivadas.map((r) => h("li", {}, botao(r.nome, () => verReceita(r.id), "nome")))))];
}

// --- despensa
function vence(i) {
  const n = i.dias_para_vencer;
  if (n == null) return h("span", { className: "fraco pequeno" }, "sem validade");
  if (n < 0) return h("span", { className: "erro pequeno" }, `venceu em ${dia(i.validade)}`);
  return h("span", { className: (n <= 5 ? "aviso" : "fraco") + " pequeno" }, n === 0 ? "vence hoje" : n === 1 ? "vence amanhã" : n <= 5 ? `vence em ${n} dias` : `vence em ${dia(i.validade)}`);
}
async function despensa() {
  const itens = await ler("despensa");
  const camposItem = (i) => [campo("Quantidade", entrada("quantidade", i ? num(i.quantidade) : "", { required: true, inputMode: "decimal" })), campo("Unidade", seletor("unidade", CAMPOS.unidades, i?.unidade ?? "un")),
    campo("Validade (opcional)", entrada("validade", i?.validade, { type: "date" }))];
  const valores = (f) => { const q = lerNum(f.quantidade.value); if (!(q >= 0)) throw new Error("Informe a quantidade em números."); return { nome: f.nome.value, quantidade: q, unidade: f.unidade.value, validade: f.validade.value || null }; };
  const editar = (i) => abrir(h("h2", {}, i.nome), h("form", { onsubmit: acao(async (e) => { await api("PATCH", `despensa/${i.id}`, { ...valores(e.target.elements), categoria: e.target.elements.categoria.value }); fechar(); atualizar(); }) },
    campo("Nome", entrada("nome", i.nome, { required: true })), h("div", { className: "campos" }, camposItem(i), campo("Seção", seletor("categoria", CAMPOS.categorias, i.categoria))),
    h("p", { className: "fraco pequeno" }, `Incluído em ${dia(i.incluido_em)}. Quantidade zero tira o item da despensa.`), h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"), botao("Cancelar", fechar))));
  return [cabeca("Despensa e geladeira"),
    h("form", { className: "painel", onsubmit: acao(async (e) => { const d = valores(e.target.elements); await api("POST", "despensa", { itens: [d] }); await atualizar(); document.querySelector("#tela [name=nome]").focus(); recado(`${maiuscula(d.nome)} na despensa.`); }) },
      h("div", { className: "campos" }, campo("Alimento", entrada("nome", "", { required: true, maxLength: 120 })), camposItem(), h("button", { className: "principal" }, "Adicionar"))),
    h("div", { className: "bloco" }, itens.length ? h("ul", { className: "linhas" }, itens.map((i) => h("li", {}, h("span", { className: "cresce" }, h("strong", {}, i.nome), h("br"), h("span", { className: "fraco pequeno" }, i.categoria + ", "), vence(i)), h("span", { className: "qtd" }, qtd(i)),
      h("div", { className: "acoes" }, botao("Editar", () => editar(i), "leve"), botao("Tirar", () => confirmar(`Tirar ${i.nome} da despensa?`, "Tirar", async () => { await api("PATCH", `despensa/${i.id}`, { quantidade: 0 }); atualizar(); }), "leve")))))
      : h("div", { className: "vazio" }, h("p", {}, "A despensa está vazia. O que você cadastrar aqui é descontado da lista de mercado.")))];
}

// --- compras
async function compras() {
  const l = await talvez("lista");
  if (!l) return [cabeca("Lista de mercado"), h("div", { className: "vazio" }, h("p", {}, "A lista nasce de um planejamento salvo: soma os ingredientes e desconta a despensa."), h("a", { className: "botao principal", href: "#semana" }, "Ir para a semana"))];
  const muda = (i, d) => api("PATCH", `lista-itens/${i.id}`, d).then(atualizar);
  const editar = (i) => abrir(h("h2", {}, i.nome), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, q = lerNum(f.quantidade.value), valor = lerNum(f.preco.value);
    if (valor != null) { const pq = lerNum(f.pq.value); if (!(valor >= 0 && pq > 0)) throw new Error("Informe o preço e a quantidade a que ele se refere."); await api("PUT", "precos", { nome: i.nome, centavos: Math.round(valor * 100), quantidade: pq, unidade: f.pu.value }); }
    await api("PATCH", `lista-itens/${i.id}`, { ...(q != null && { quantidade: q, unidade: f.unidade.value }), obs: f.obs.value, essencial: f.essencial.checked });
    fechar(); atualizar();
  }) }, h("div", { className: "campos" }, campo("Quantidade", entrada("quantidade", i.quantidade == null ? "" : num(i.quantidade), { inputMode: "decimal" })), campo("Unidade", seletor("unidade", CAMPOS.unidades, i.unidade ?? "un"))),
    campo("Observações", entrada("obs", i.obs)), marca("Item essencial", { name: "essencial", checked: i.essencial }),
    h("fieldset", {}, h("legend", {}, "Preço (opcional, fica guardado)"), h("div", { className: "campos" }, campo("Valor em R$", entrada("preco", "", { inputMode: "decimal" })), campo("Por", entrada("pq", "1", { inputMode: "decimal" })), campo("Unidade", seletor("pu", CAMPOS.unidades, ["g", "kg"].includes(i.unidade) ? "kg" : ["ml", "l"].includes(i.unidade) ? "l" : i.unidade ?? "un")))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"), botao("Tirar da lista", async () => { await api("DELETE", `lista-itens/${i.id}`); fechar(); atualizar(); }), botao("Cancelar", fechar))));
  const prontos = l.itens.filter((i) => i.comprado && !i.guardado_em);
  const guardar = () => abrir(h("h2", {}, "Guardar na despensa"), h("p", { className: "fraco" }, "Confira o que você comprou de verdade e, se quiser, informe a validade."), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements;
    const r = await api("POST", `listas/${l.id}/guardar`, { itens: prontos.map((i) => ({ id: i.id, quantidade: lerNum(f["q" + i.id].value), unidade: f["u" + i.id].value, validade: f["v" + i.id].value || null })) });
    fechar(); atualizar(); recado(r.sem_quantidade.length ? `Sem quantidade, não guardei: ${r.sem_quantidade.join(", ")}.` : "Compras guardadas na despensa.");
  }) }, prontos.map((i) => h("fieldset", {}, h("legend", {}, i.nome), h("div", { className: "campos" }, campo("Quantidade", entrada("q" + i.id, i.quantidade == null ? "" : num(i.quantidade), { inputMode: "decimal" })), campo("Unidade", seletor("u" + i.id, CAMPOS.unidades, i.unidade ?? "un")), campo("Validade", entrada("v" + i.id, "", { type: "date" }))))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Guardar"), botao("Cancelar", fechar))));
  const orc = { acima: h("span", { className: "erro" }, ` Acima do orçamento de ${reais(l.orcamento_centavos ?? 0)}.`), dentro: ` Dentro do orçamento de ${reais(l.orcamento_centavos ?? 0)}.`, incompleto: ` Faltam preços para comparar com o orçamento de ${reais(l.orcamento_centavos ?? 0)}.` }[l.orcamento];
  return [cabeca("Lista de mercado", botao("Imprimir", () => print()), botao(`Guardar comprados${prontos.length ? ` (${prontos.length})` : ""}`, () => { if (!prontos.length) throw new Error("Marque primeiro o que você comprou."); guardar(); }, "principal")),
    h("p", {}, `Semana de ${dia(l.semana_inicio)}. ${l.pendentes ? plural(l.pendentes, "item pendente", "itens pendentes") : "Tudo comprado"}. Custo: ${custo(l.custo)}.`, orc),
    l.avisos.map((a) => h("p", { className: "aviso pequeno" }, a)),
    h("div", { className: "colunas" }, CAMPOS.categorias.filter((c) => l.itens.some((i) => i.categoria === c)).map((c) => h("section", {}, h("h3", {}, c), h("ul", { className: "linhas" }, l.itens.filter((i) => i.categoria === c).map((i) => h("li", { className: i.comprado ? "feito" : "" },
      h("label", { className: "marca cresce" }, h("input", { type: "checkbox", checked: i.comprado, disabled: !!i.guardado_em, onchange: acao((e) => muda(i, { comprado: e.target.checked })) }),
        h("span", {}, i.nome, i.essencial && h("span", { className: "fraco pequeno" }, " (essencial)"), (i.obs || i.guardado_em) && h("span", { className: "fraco pequeno" }, h("br"), i.guardado_em ? "guardado na despensa" : i.obs))),
      h("span", { className: "qtd" }, qtd(i)), !i.guardado_em && botao("Editar", () => editar(i), "leve"))))))),
    h("form", { className: "painel bloco", onsubmit: acao(async (e) => { const f = e.target.elements, q = lerNum(f.quantidade.value); await api("POST", `listas/${l.id}/itens`, { nome: f.nome.value, quantidade: q, unidade: q == null ? null : f.unidade.value }); atualizar(); }) },
      h("div", { className: "campos" }, campo("Acrescentar produto", entrada("nome", "", { required: true })), campo("Quantidade", entrada("quantidade", "", { inputMode: "decimal" })), campo("Unidade", seletor("unidade", CAMPOS.unidades, "un")), h("button", {}, "Acrescentar")))];
}

// --- histórico
async function historico() {
  const h_ = await ler("historico"), semanas = Map.groupBy(h_, (m) => m.semana_inicio);
  return [cabeca("Histórico"), !h_.length && h("div", { className: "vazio" }, h("p", {}, "Os planejamentos salvos aparecem aqui. Nada é apagado com o tempo.")),
    [...semanas].map(([s, ms]) => h("section", {}, h("h3", {}, `Semana de ${dia(s)}`), h("ul", { className: "linhas" }, ms.map((m) => h("li", {}, h("span", { className: "cresce" }, m.receita_id ? h("button", { type: "button", className: "nome", onclick: acao(() => verReceita(m.receita_id, m.porcoes)) }, m.nome) : m.nome),
      h("span", { className: "fraco pequeno" }, [diaCurto(m.data), maiuscula(m.tipo), plural(m.porcoes, "porção", "porções"), m.cozida_em ? "feita" : "planejada"].join(", ")))))))];
}

Object.assign(ABAS, { registro: ["Registro", registro], semana: ["Semana", semana], receitas: ["Receitas", receitas],
  despensa: ["Despensa", despensa], compras: ["Compras", compras], historico: ["Histórico", historico] });
navegar();
