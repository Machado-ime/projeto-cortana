// As telas da semana, de receitas e do histórico. Só mostra e envia: toda conta e toda regra ficam no servidor.
import { ABAS, abrir, acao, api, atualizar, botao, cabeca, campo, dia, diaCurto, entrada, fechar, h, ler, lerNum, maiuscula, navegar, num, plural, reais, recado } from "./base.js";
import { pesoDaReceita, quantia } from "./alimentos.js";
import { adicionar, areaReceitas, comentarios, montar } from "./cartoes.js";
import { calendario } from "./calendario.js";
import { comida, compras, despensa } from "./despensa.js";
import { foto } from "./fotos.js";
import { registro } from "./registro.js";

function custo(c, porPorcao) {
  if (!c.itens || c.centavos == null) return "sem preços cadastrados";
  if (c.completo) return porPorcao && c.por_porcao != null ? `${reais(c.por_porcao)} por porção` : reais(c.centavos);
  return `${reais(c.centavos)} em ${c.com_preco} de ${c.itens} itens com preço`;
}

// --- semana: o calendário das fichas, de onde saem as reservas da despensa e as compras
const semana = async () => [cabeca("Semana"), await calendario(partesDaReceita)];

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
    r.ingredientes.length > 0 && h("div", {}, h("h3", {}, "Ingredientes"), h("ul", { className: "linhas" }, r.ingredientes.map((i) => comida({ ...i.alimento, nome: i.nome }, { sub: i.obs && h("span", { className: "fraco pequeno" }, i.obs), lado: h("span", { className: "qtd" }, quanto(i)) })))),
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
