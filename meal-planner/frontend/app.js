// Interface do Meal Planner. Só mostra e envia: toda conta e toda regra ficam no servidor.
const $ = (id) => document.getElementById(id);
const tela = $("tela"), janela = $("janela");

/** Cria elementos sem HTML em texto, então nenhum nome de receita vira código. */
function h(tag, props = {}, ...filhos) {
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

async function api(metodo, rota, corpo) {
  let r;
  try {
    r = await fetch("/api/" + rota, { method: metodo, headers: corpo ? { "Content-Type": "application/json" } : {}, body: corpo && JSON.stringify(corpo) });
  } catch {
    throw new Error("O Meal Planner não respondeu. Veja se o serviço está ligado.");
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? "A sessão venceu. Recarregue a página." : d.erro || "Algo falhou."), { status: r.status });
  return d;
}
const ler = (rota) => api("GET", rota);
const talvez = (rota) => ler(rota).catch((e) => { if (e.status === 404) return null; throw e; });

let apagar;
function recado(texto, erro) {
  $("recado").replaceChildren(h("p", { className: erro ? "erro" : "" }, texto));
  clearTimeout(apagar);
  apagar = setTimeout(() => $("recado").replaceChildren(), erro ? 9000 : 4000);
}
/** Roda uma ação de botão ou formulário: trava enquanto espera e mostra o erro, se houver. */
const acao = (f) => async (ev) => {
  ev.preventDefault();
  const b = ev.submitter ?? (ev.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : null);
  if (b) b.disabled = true;
  try { await f(ev); } catch (e) { recado(e.message, true); } finally { if (b) b.disabled = false; }
};
const botao = (texto, f, classe = "") => h("button", { type: "button", className: classe, onclick: acao(f) }, texto);

// --- textos
const num = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const qtd = (i) => i.quantidade == null ? "a definir" : `${num(i.quantidade)} ${i.unidade}`;
const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataDe = (iso) => new Date(iso.slice(0, 10) + "T12:00");
const dia = (iso) => dataDe(iso).toLocaleDateString("pt-BR");
const diaCurto = (iso) => dataDe(iso).toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "numeric" });
const somar = (iso, n) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
const maiuscula = (t) => t[0].toUpperCase() + t.slice(1);
const plural = (n, um, varios) => `${num(n)} ${n === 1 ? um : varios}`;
/** Lê "12,5" ou "12.5". */
const lerNum = (t) => { const s = String(t).trim(); return s === "" ? null : Number(s.includes(",") ? s.replaceAll(".", "").replace(",", ".") : s); };

function custo(c, porPorcao) {
  if (!c.itens || c.centavos == null) return "sem preços cadastrados";
  if (c.completo) return porPorcao && c.por_porcao != null ? `${reais(c.por_porcao)} por porção` : reais(c.centavos);
  return `${reais(c.centavos)} em ${c.com_preco} de ${c.itens} itens com preço`;
}

let CAMPOS, HOJE;
const opcoesDe = (lista, atual) => lista.map((x) => h("option", { value: x, selected: x === atual }, CAMPOS.unidades.includes(x) ? x : maiuscula(x)));
const seletor = (nome, lista, atual, extra = {}) => h("select", { name: nome, ...extra }, opcoesDe(lista, atual));
const campo = (rotulo, entrada, classe = "") => h("label", { className: classe }, rotulo, entrada);
const entrada = (nome, valor = "", extra = {}) => h("input", { name: nome, value: valor ?? "", autocomplete: "off", ...extra });
const marca = (rotulo, props) => h("label", { className: "marca" }, h("input", { type: "checkbox", ...props }), h("span", {}, rotulo));
const cabeca = (titulo, ...lado) => h("div", { className: "cabeca" }, h("h2", {}, titulo), h("div", { className: "acoes" }, lado));

function abrir(...conteudo) {
  janela.replaceChildren(...conteudo.flat().filter(Boolean));
  if (!janela.open) janela.showModal();
}
const fechar = () => janela.close();
const confirmar = (pergunta, texto, f) => abrir(h("h2", {}, pergunta), h("div", { className: "acoes" },
  botao(texto, async () => { await f(); fechar(); }, "principal"), botao("Cancelar", fechar)));

// --- semana
async function semana(inicio) {
  const [planos, plano] = await Promise.all([ler("planos"), talvez("plano" + (inicio ? `?semana=${inicio}` : ""))]);
  const escolher = planos.length > 0 && h("select", { ariaLabel: "Semana", className: "auto", onchange: (e) => mostrar(() => semana(e.target.value)) },
    planos.map((p) => h("option", { value: p.semana_inicio, selected: p.semana_inicio === plano?.semana_inicio }, `Semana de ${dia(p.semana_inicio)}`)));
  if (!plano) return [cabeca("Nenhuma refeição planejada", escolher), h("div", { className: "vazio" },
    h("p", {}, "Peça sugestões à IA ou monte a semana com as receitas que você já tem."),
    h("div", { className: "acoes" }, h("a", { className: "botao principal", href: "#sugestoes" }, "Pedir sugestões"), botao("Usar uma receita", () => juntarReceita(HOJE))))];
  const refazer = () => mostrar(() => semana(plano.semana_inicio));
  const dias = Array.from({ length: 7 }, (_, i) => somar(plano.semana_inicio, i));
  const orc = plano.orcamento_centavos;
  return [
    cabeca(`Semana de ${dia(plano.semana_inicio)}`, escolher, botao("Acrescentar receita", () => juntarReceita(plano.semana_inicio)),
      botao(plano.lista_id ? "Refazer lista de mercado" : "Gerar lista de mercado", async () => { await api("POST", `planos/${plano.id}/lista`); location.hash = "compras"; }, "principal")),
    h("div", { className: "dias" }, dias.map((d) => h("div", { className: "dia" + (d === HOJE ? " hoje" : "") }, h("h3", {}, diaCurto(d) + (d === HOJE ? ", hoje" : "")),
      plano.refeicoes.filter((m) => m.data === d).map((m) => h("div", { className: "refeicao" + (m.cozida_em ? " feita" : "") },
        h("span", { className: "pequeno fraco" }, maiuscula(m.tipo)),
        m.receita_id ? h("button", { type: "button", className: "nome", onclick: acao(() => verReceita(m.receita_id, m.porcoes)) }, m.nome) : h("strong", {}, m.nome),
        h("span", { className: "pequeno fraco" }, plural(m.porcoes, "porção", "porções") + (m.cozida_em ? ", feita" : "")),
        !m.cozida_em && h("div", { className: "acoes" },
          botao("Já fiz", async () => { baixa(await api("POST", `refeicoes/${m.id}/cozida`)); refazer(); }, "leve"),
          botao("Tirar", () => confirmar(`Tirar "${m.nome}" desta semana?`, "Tirar", async () => { await api("DELETE", `refeicoes/${m.id}`); refazer(); }), "leve"))))))),
    h("section", {}, h("h3", {}, "Custo dos ingredientes"), h("p", {}, custo(plano.custo) + (orc != null ? `. Orçamento da semana: ${reais(orc)}.` : ".")),
      !plano.custo.completo && h("p", { className: "fraco pequeno" }, "O valor usa só os preços que você cadastrou em Preferências ou na lista de mercado.")),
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
  if (!rs.length) { location.hash = "receitas"; return recado("Cadastre uma receita primeiro."); }
  abrir(h("h2", {}, "Acrescentar ao planejamento"), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements;
    const p = await api("POST", "planos", { semana: f.data.value, refeicoes: [{ receita_id: Number(f.receita.value), porcoes: lerNum(f.porcoes.value), data: f.data.value }] });
    fechar(); mostrar(() => semana(p.semana_inicio));
  }) }, campo("Receita", h("select", { name: "receita" }, rs.map((r) => h("option", { value: r.id }, r.nome)))),
    h("div", { className: "campos" }, campo("Dia", entrada("data", inicio < HOJE && somar(inicio, 6) >= HOJE ? HOJE : inicio, { type: "date", required: true })), campo("Porções", entrada("porcoes", "", { inputMode: "decimal", placeholder: "as da receita" }))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Acrescentar"), botao("Cancelar", fechar))));
}

// --- sugestões
let acompanhando;
async function sugestoes() {
  const [pref, estado, proposta] = await Promise.all([ler("preferencias"), ler("estado"), talvez("proposta")]);
  if (!pref.restricoes_confirmadas) return [cabeca("Sugestões"), h("div", { className: "vazio" },
    h("p", {}, "Antes da primeira sugestão, informe suas restrições alimentares, mesmo que não tenha nenhuma. Nada é presumido."),
    h("a", { className: "botao principal", href: "#preferencias" }, "Informar restrições"))];
  const ativo = estado.trabalhos[0];
  if (ativo) return [cabeca("Sugestões"), andamento(ativo)];
  const tipos = pref.tipos.length ? pref.tipos : ["almoço", "jantar"];
  const pedir = (rota, extra) => acao(async (e) => {
    const f = (e.target.closest("form")).elements;
    const quer = CAMPOS.tipos.filter((t) => f["tipo:" + t].checked);
    if (!quer.length) throw new Error("Escolha pelo menos um tipo de refeição.");
    await api("POST", rota, { pedido: f.pedido.value, tipos: quer, ...extra(f) });
    mostrar(sugestoes);
  });
  const form = h("form", { className: "painel", onsubmit: pedir("opcoes", () => ({})) },
    campo("O que você quer comer? (opcional)", h("textarea", { name: "pedido", maxLength: 400, placeholder: "Jantares leves com frango, até 30 minutos" })),
    h("fieldset", {}, h("legend", { className: "pequeno fraco" }, "Refeições"), h("div", { className: "marcas" }, CAMPOS.tipos.map((t) => marca(maiuscula(t), { name: "tipo:" + t, checked: tipos.includes(t) })))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Gerar 10 opções"),
      h("button", { type: "button", onclick: pedir("semana", () => ({ refeicoes: 5 })) }, "Montar 5 refeições por mim")),
    h("p", { className: "fraco pequeno" }, estado.ia.disponivel ? "A IA roda neste computador e pode levar vários minutos. Você pode usar as outras abas enquanto isso." : estado.ia.motivo + " As opções virão só das suas receitas salvas."));
  return [cabeca("Sugestões"), form, proposta && proposta.estado !== "confirmada" && verProposta(proposta)];
}
function andamento(t) {
  const texto = h("p", { role: "status" }, t.progresso || "Na fila"), tempo = h("span", { className: "fraco pequeno" });
  const inicio = new Date(t.criado_em);
  clearInterval(acompanhando);
  acompanhando = setInterval(async () => {
    if (!texto.isConnected) return clearInterval(acompanhando);
    const s = Math.max(0, Math.round((Date.now() - inicio) / 1000));
    tempo.textContent = s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
    if (s % 3) return;
    const r = await ler("trabalhos/" + t.id).catch(() => null);
    if (!r) return;
    texto.textContent = r.progresso || "Começando";
    if (["na fila", "rodando"].includes(r.estado)) return;
    clearInterval(acompanhando);
    if (r.estado === "erro") recado(r.erro, true);
    if (r.resultado?.duvida) recado(r.resultado.duvida, true);
    mostrar(sugestoes);
  }, 1000);
  return h("div", { className: "painel progresso" }, texto, h("div", { className: "barra" }), h("div", { className: "acoes" }, tempo,
    botao("Cancelar", async () => { await api("POST", `trabalhos/${t.id}/cancelar`); recado("Vai parar ao fim da etapa atual."); })));
}
function verProposta(p) {
  if (p.estado === "receitas prontas") return salvarProposta(p);
  const escolhidas = new Set(p.sugeridas);
  const ir = h("button", { type: "button", className: "principal", onclick: acao(async () => { await api("POST", `propostas/${p.id}/receitas`, { opcoes: [...escolhidas] }); mostrar(sugestoes); }) });
  const contar = () => { ir.disabled = !escolhidas.size; ir.textContent = escolhidas.size ? `Ver ${plural(escolhidas.size, "receita completa", "receitas completas")}` : "Escolha as refeições"; };
  contar();
  return h("section", {}, h("h2", {}, plural(p.opcoes.length, "opção", "opções")), h("p", { className: "fraco" }, "Ainda é só uma proposta. Marque as que quer e veja as receitas antes de salvar."),
    p.avisos.map((a) => h("p", { className: "aviso pequeno" }, a)),
    CAMPOS.tipos.filter((t) => p.opcoes.some((o) => o.tipo === t)).map((t) => h("div", { className: "bloco" }, h("h3", {}, maiuscula(t)), h("ul", { className: "linhas" },
      p.opcoes.filter((o) => o.tipo === t).map((o) => h("li", {}, h("label", { className: "marca cresce" },
        h("input", { type: "checkbox", checked: escolhidas.has(o.numero), onchange: (e) => { e.target.checked ? escolhidas.add(o.numero) : escolhidas.delete(o.numero); contar(); } }),
        h("span", {}, h("strong", {}, `${o.numero}. ${o.nome}`), h("br"), h("span", { className: "fraco pequeno" }, o.ingredientes.map((i) => i.nome).join(", ")),
          (o.flexivel || o.receita_id || o.frequente) && h("span", { className: "pequeno" }, h("br"), [o.flexivel && "Aproveita o que está para vencer", o.receita_id && "Receita sua", o.frequente && "Muito usada no último mês"].filter(Boolean).join(". ")))),
        h("span", { className: "pequeno fraco" }, [o.minutos && `${o.minutos} min`, plural(o.porcoes, "porção", "porções"), custo(o.custo, true)].filter(Boolean).join(", "))))))),
    h("div", { className: "acoes bloco" }, ir));
}
function salvarProposta(p) {
  const semanas = [HOJE, somar(HOJE, 7)];
  return h("section", {}, h("h2", {}, "Receitas prontas para revisar"), h("p", { className: "fraco" }, "Escolha o dia de cada uma ou deixe que o sistema distribua. Só depois de salvar elas entram no histórico."),
    h("form", { onsubmit: acao(async (e) => {
      const f = e.target.elements;
      const itens = p.receitas.filter((r) => f["usar" + r.opcao].checked).map((r) => ({ opcao: r.opcao, data: f["dia" + r.opcao].value || null }));
      if (!itens.length) throw new Error("Deixe pelo menos uma refeição marcada.");
      const plano = await api("POST", `propostas/${p.id}/confirmar`, { semana: f.semana.value, itens });
      recado("Planejamento salvo."); history.replaceState(null, "", "#semana"); mostrar(() => semana(plano.semana_inicio));
    }) }, h("ul", { className: "linhas" }, p.receitas.map((r) => h("li", {},
      h("div", { className: "cresce acoes" }, h("input", { type: "checkbox", name: "usar" + r.opcao, checked: true, ariaLabel: "Incluir " + r.nome }),
        h("button", { type: "button", className: "nome", onclick: () => abrir(corpoReceita(r), botao("Fechar", fechar)) }, r.nome), r.avisos.map((a) => h("span", { className: "aviso pequeno" }, a))),
      campo("Dia (opcional)", entrada("dia" + r.opcao, "", { type: "date" }))))),
      h("div", { className: "campos" }, campo("Semana", h("select", { name: "semana" }, semanas.map((s, i) => h("option", { value: s }, i ? `Próxima semana (${dia(s)})` : "Esta semana"))))),
      h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar planejamento"))));
}

// --- receitas
function corpoReceita(r) {
  return [h("h2", {}, r.nome),
    h("p", { className: "fraco" }, [maiuscula(r.tipo), plural(r.porcoes, "porção", "porções"), r.preparo_min != null && `${r.preparo_min} min de preparo`, r.cozimento_min != null && `${r.cozimento_min} min de cozimento`].filter(Boolean).join(", ")),
    (r.avisos ?? []).map((a) => h("p", { className: "aviso" }, a)),
    h("div", {}, h("h3", {}, "Ingredientes"), h("ul", { className: "linhas" }, r.ingredientes.map((i) => h("li", {}, h("span", { className: "cresce" }, i.nome), h("span", { className: "qtd" }, qtd(i)))))),
    r.passos.length > 0 && h("div", {}, h("h3", {}, "Modo de preparo"), h("ol", { className: "passos" }, r.passos.map((p) => h("li", {}, h("span", {}, p))))),
    r.armazenamento && h("div", {}, h("h3", {}, "Como guardar"), h("p", {}, r.armazenamento)),
    r.obs && h("div", {}, h("h3", {}, "Observações"), h("p", {}, r.obs)),
    r.origem === "IA local" && h("p", { className: "fraco pequeno" }, "Receita escrita pela IA local. Confira tempos e ponto de cozimento, principalmente de carnes, e os rótulos, se tiver alergia.")];
}
async function verReceita(id, porcoes) {
  const r = await ler(`receitas/${id}` + (porcoes ? `?porcoes=${porcoes}` : ""));
  abrir(corpoReceita(r),
    h("form", { onsubmit: acao(async (e) => { const n = lerNum(e.target.elements.porcoes.value); if (!(n > 0)) throw new Error("Informe as porções."); await verReceita(id, n); }) },
      h("div", { className: "acoes" }, campo("Ajustar porções", entrada("porcoes", num(r.porcoes), { inputMode: "decimal", size: 6 })), h("button", {}, "Recalcular"))),
    h("p", { className: "fraco pequeno" }, `Custo: ${custo(r.custo, true)}. ` + (r.usos.length ? `Usada ${plural(r.usos.length, "vez", "vezes")}, a última em ${dia(r.usos[0].data)}.` : "Nunca usada.")),
    h("div", { className: "acoes" }, botao("Editar", async () => formReceita(await ler(`receitas/${id}`))),
      r.arquivada ? botao("Recuperar", async () => { await api("POST", `receitas/${id}/arquivar?arquivar=false`); fechar(); atualizar(); }) : botao("Arquivar", async () => { await api("POST", `receitas/${id}/arquivar`); fechar(); recado("Receita arquivada. Ela continua no histórico."); atualizar(); }),
      botao("Fechar", fechar)));
}
function formReceita(r) {
  const area = (nome, linhas, dica) => h("textarea", { name: nome, value: linhas, placeholder: dica, rows: 6 });
  abrir(h("h2", {}, r ? "Editar receita" : "Nova receita"), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, linhas = (n) => f[n].value.split("\n").map((x) => x.trim()).filter(Boolean);
    const d = { nome: f.nome.value, tipo: f.tipo.value, porcoes: lerNum(f.porcoes.value), preparo_min: lerNum(f.preparo.value), cozimento_min: lerNum(f.cozimento.value),
      ingredientes: await api("POST", "ler-ingredientes", { linhas: linhas("ingredientes") }), passos: linhas("passos"), armazenamento: f.armazenamento.value, obs: f.obs.value,
      tags: f.tags.value.split(",").map((x) => x.trim()).filter(Boolean) };
    await (r ? api("PATCH", `receitas/${r.id}`, d) : api("POST", "receitas", d));
    fechar(); recado("Receita salva."); atualizar();
  }) }, campo("Nome", entrada("nome", r?.nome, { required: true, maxLength: 120 })),
    h("div", { className: "campos" }, campo("Tipo", seletor("tipo", CAMPOS.tipos, r?.tipo ?? "jantar")), campo("Porções", entrada("porcoes", r ? num(r.porcoes) : "", { required: true, inputMode: "decimal" })),
      campo("Preparo (min)", entrada("preparo", r?.preparo_min, { inputMode: "numeric" })), campo("Cozimento (min)", entrada("cozimento", r?.cozimento_min, { inputMode: "numeric" }))),
    campo("Ingredientes, um por linha", area("ingredientes", r?.ingredientes.map((i) => `${qtd(i)} ${i.nome}`).join("\n") ?? "", "300 g peito de frango\n2 dentes de alho\n1 colher de sopa de azeite")),
    campo("Modo de preparo, um passo por linha", area("passos", r?.passos.join("\n") ?? "", "")),
    campo("Como guardar", entrada("armazenamento", r?.armazenamento)), campo("Observações", entrada("obs", r?.obs)), campo("Etiquetas, separadas por vírgula", entrada("tags", r?.tags.join(", "))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"), botao("Cancelar", fechar))));
}
async function receitas() {
  const lista = h("div"), f = { busca: "", tipo: "", arquivadas: false };
  let vez = 0;
  const buscar = async () => {
    const minha = ++vez, rs = await ler("receitas?" + new URLSearchParams(f));
    if (minha !== vez) return;
    lista.replaceChildren(rs.length ? h("ul", { className: "linhas" }, rs.map((r) => h("li", {}, h("div", { className: "cresce" }, h("button", { type: "button", className: "nome", onclick: acao(() => verReceita(r.id)) }, r.nome), h("br"),
      h("span", { className: "fraco pequeno" }, r.ingredientes.map((i) => i.nome).join(", ")), r.avisos.length > 0 && h("p", { className: "aviso pequeno" }, "Conflita com suas restrições")),
      h("span", { className: "fraco pequeno" }, [maiuscula(r.tipo), (r.preparo_min || r.cozimento_min) && `${(r.preparo_min ?? 0) + (r.cozimento_min ?? 0)} min`, r.vezes_usada ? `usada ${plural(r.vezes_usada, "vez", "vezes")}` : "nunca usada"].filter(Boolean).join(", ")))))
      : h("div", { className: "vazio" }, h("p", {}, f.busca || f.tipo ? "Nenhuma receita encontrada." : f.arquivadas ? "Nenhuma receita arquivada." : "Você ainda não tem receitas. Cadastre uma ou salve um planejamento com as sugestões da IA."))); };
  const muda = acao(buscar);
  await buscar();
  return [cabeca("Receitas", botao("Nova receita", () => formReceita(), "principal")),
    h("div", { className: "campos" }, campo("Buscar por nome ou ingrediente", entrada("busca", "", { type: "search", oninput: (e) => { f.busca = e.target.value; muda(e); } })),
      campo("Tipo", h("select", { onchange: (e) => { f.tipo = e.target.value; muda(e); } }, h("option", { value: "" }, "Todos"), opcoesDe(CAMPOS.tipos))), marca("Arquivadas", { onchange: (e) => { f.arquivadas = e.target.checked; buscar(); } })),
    h("div", { className: "bloco" }, lista)];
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
    h("form", { className: "painel", onsubmit: acao(async (e) => { const d = valores(e.target.elements); await api("POST", "despensa", { itens: [d] }); await atualizar(); tela.querySelector("[name=nome]").focus(); recado(`${maiuscula(d.nome)} na despensa.`); }) },
      h("div", { className: "campos" }, campo("Alimento", entrada("nome", "", { required: true, maxLength: 120 })), camposItem(), h("button", { className: "principal" }, "Adicionar"))),
    h("div", { className: "bloco" }, itens.length ? h("ul", { className: "linhas" }, itens.map((i) => h("li", {}, h("span", { className: "cresce" }, h("strong", {}, i.nome), h("br"), h("span", { className: "fraco pequeno" }, i.categoria)), vence(i), h("span", { className: "qtd" }, qtd(i)),
      h("div", { className: "acoes" }, botao("Editar", () => editar(i), "leve"), botao("Tirar", () => confirmar(`Tirar ${i.nome} da despensa?`, "Tirar", async () => { await api("PATCH", `despensa/${i.id}`, { quantidade: 0 }); atualizar(); }), "leve")))))
      : h("div", { className: "vazio" }, h("p", {}, "A despensa está vazia. O que você cadastrar aqui é descontado da lista de mercado, e o que vence antes tem prioridade nas sugestões.")))];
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

// --- preferências
async function preferencias() {
  const [p, estado, precos, backups, atividade] = await Promise.all(["preferencias", "estado", "precos", "backups", "atividade"].map(ler));
  const linhas = (t) => t.split("\n").map((x) => x.trim()).filter(Boolean);
  const salvar = acao(async (e) => {
    const f = e.target.elements, orc = lerNum(f.orcamento.value), nums = [orc, lerNum(f.tempo.value), lerNum(f.porcoes.value)];
    if (nums.some(Number.isNaN)) throw new Error("Orçamento, tempo e porções precisam ser números.");
    await api("PATCH", "preferencias", { restricoes: linhas(f.restricoes.value), restricoes_confirmadas: f.confirmadas.checked, preferencias: f.preferencias.value, culinaria: f.culinaria.value,
      orcamento_centavos: orc == null ? null : Math.round(orc * 100), tempo_maximo_min: nums[1], porcoes: nums[2], inicio_semana: f.inicio.value, tipos: CAMPOS.tipos.filter((t) => f["tipo:" + t].checked),
      prepara_em_lote: f.lote.checked, essenciais: linhas(f.essenciais.value), ...(f.modelo && { modelo: f.modelo.value }) });
    await atualizar(); recado("Preferências salvas.");
  });
  const arquivo = h("input", { type: "file", accept: ".json,.csv,.txt", ariaLabel: "Arquivo do projeto original", onchange: acao(async (e) => {
    const a = e.target.files[0]; if (!a) return;
    const r = await api("POST", "importar", { nome: a.name, texto: await a.text() });
    await atualizar(); recado(`Importei: ${r.importado}. ${r.avisos.join(" ")}`);
  }) });
  const modelos = [...new Set([p.modelo || estado.ia.modelo, ...estado.ia.modelos])];
  return [cabeca("Preferências"), h("form", { onsubmit: salvar },
    h("div", { className: "painel" }, h("div", { className: "grupo" }, campo("Restrições e alergias, uma por linha", h("textarea", { name: "restricoes", value: p.restricoes.join("\n"), placeholder: "sem lactose\nalergia a amendoim" })),
      p.restricoes_nao_verificaveis.length > 0 && h("p", { className: "aviso pequeno" }, `O sistema não consegue conferir sozinho: ${p.restricoes_nao_verificaveis.join(", ")}.`),
      marca("Confirmo que esta lista está completa (vazia significa nenhuma restrição)", { name: "confirmadas", checked: p.restricoes_confirmadas }))),
    h("div", { className: "campos" }, campo("Preferências alimentares", entrada("preferencias", p.preferencias, { placeholder: "mais proteína, pouca fritura" })), campo("Culinárias de que gosta", entrada("culinaria", p.culinaria, { placeholder: "brasileira, italiana" }))),
    h("div", { className: "campos" }, campo("Orçamento semanal (R$)", entrada("orcamento", p.orcamento_centavos == null ? "" : (p.orcamento_centavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }), { inputMode: "decimal" })),
      campo("Tempo máximo (min)", entrada("tempo", p.tempo_maximo_min, { inputMode: "numeric" })), campo("Pessoas ou porções", entrada("porcoes", p.porcoes == null ? "" : num(p.porcoes), { inputMode: "decimal" })), campo("A semana começa", seletor("inicio", CAMPOS.dias, p.inicio_semana))),
    h("fieldset", {}, h("legend", { className: "pequeno fraco" }, "Refeições que quer planejar"), h("div", { className: "marcas" }, CAMPOS.tipos.map((t) => marca(maiuscula(t), { name: "tipo:" + t, checked: p.tipos.includes(t) })))),
    marca("Costumo preparar comida em lote no começo da semana", { name: "lote", checked: p.prepara_em_lote }),
    h("div", { className: "campos" }, campo("Itens básicos, sempre na lista de mercado", h("textarea", { name: "essenciais", value: p.essenciais.join("\n"), rows: 7 })), campo("Modelo da IA local", h("select", { name: "modelo" }, modelos.map((m) => h("option", { value: m, selected: m === estado.ia.modelo }, m))))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar preferências"))),
    h("section", {}, h("h3", {}, "Preços cadastrados"), precos.length ? h("ul", { className: "linhas" }, precos.map((x) => h("li", {}, h("span", { className: "cresce" }, x.nome), h("span", { className: "fraco pequeno" }, `desde ${dia(x.atualizado_em)}`), h("span", { className: "qtd" }, `${reais(x.centavos)} por ${qtd(x)}`),
      botao("Tirar", async () => { await api("DELETE", "precos?" + new URLSearchParams({ nome: x.nome, unidade: x.unidade })); atualizar(); }, "leve")))) : h("p", { className: "fraco" }, "Nenhum ainda. Cadastre ao editar um item da lista de mercado."),
      h("form", { className: "bloco", onsubmit: acao(async (e) => { const f = e.target.elements, v = lerNum(f.valor.value), q = lerNum(f.q.value); if (!(v >= 0 && q > 0)) throw new Error("Informe valor e quantidade."); await api("PUT", "precos", { nome: f.nome.value, centavos: Math.round(v * 100), quantidade: q, unidade: f.un.value }); atualizar(); }) },
        h("div", { className: "campos" }, campo("Produto", entrada("nome", "", { required: true })), campo("Valor em R$", entrada("valor", "", { required: true, inputMode: "decimal" })), campo("Por", entrada("q", "1", { inputMode: "decimal" })), campo("Unidade", seletor("un", CAMPOS.unidades, "kg")), h("button", {}, "Guardar preço")))),
    h("section", {}, h("h3", {}, "Seus dados"), h("p", { className: "fraco" }, "Há uma cópia automática por dia. Restaurar guarda antes o estado atual."),
      h("div", { className: "acoes bloco" }, botao("Fazer cópia agora", async () => { await api("POST", "backups"); await atualizar(); recado("Cópia feita."); }), h("a", { className: "botao", href: "/api/exportar", download: "" }, "Baixar tudo"),
        backups.length > 0 && h("select", { ariaLabel: "Restaurar uma cópia", className: "auto", onchange: (e) => { const n = e.target.value; e.target.value = ""; if (n) confirmar(`Voltar os dados para a cópia ${n}?`, "Restaurar", async () => { await api("POST", `backups/${n}/restaurar`); atualizar(); recado("Dados restaurados."); }); } },
          h("option", { value: "" }, "Restaurar uma cópia"), backups.map((b) => h("option", { value: b.nome }, b.nome.replace(".sqlite", ""))))),
      h("div", { className: "campos bloco" }, campo("Importar meal-planner-config.json, pantry-fridge.csv ou histórico .txt", arquivo))),
    h("section", {}, h("h3", {}, "Últimas mudanças"), h("ul", { className: "linhas" }, atividade.slice(0, 15).map((a) => h("li", {}, h("span", { className: "cresce" }, a.detalhe), h("span", { className: "fraco pequeno" }, `${a.origem}, ${new Date(a.quando).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`)))))];
}

// --- navegação
const ABAS = { semana: ["Semana", semana], sugestoes: ["Sugestões", sugestoes], receitas: ["Receitas", receitas], despensa: ["Despensa", despensa], compras: ["Compras", compras], historico: ["Histórico", historico], preferencias: ["Preferências", preferencias] };
const abaAtual = () => ABAS[location.hash.slice(1)] ? location.hash.slice(1) : "semana";
let pedidoAtual = 0;
async function mostrar(vista) {
  const meu = ++pedidoAtual;
  try {
    if (!CAMPOS) CAMPOS = await ler("opcoes-de-campos");
    const estado = await ler("estado");
    HOJE = estado.hoje;
    $("ia").textContent = estado.trabalhos.length ? "IA trabalhando" : estado.ia.disponivel ? "IA local pronta" : "IA local desligada";
    const conteudo = await vista();
    if (meu === pedidoAtual) tela.replaceChildren(...conteudo.flat(9).filter(Boolean));
  } catch (e) {
    if (meu === pedidoAtual) tela.replaceChildren(h("div", { className: "vazio" }, h("p", { className: "erro" }, e.message), botao("Tentar de novo", () => mostrar(vista))));
  }
}
const atualizar = () => mostrar(ABAS[abaAtual()][1]);
function navegar() {
  const atual = abaAtual();
  $("abas").replaceChildren(...Object.entries(ABAS).map(([id, [nome]]) => h("a", { href: "#" + id, "aria-current": id === atual ? "page" : null }, nome)));
  document.title = `${ABAS[atual][0]} | Alimentação`;
  if (janela.open) fechar();
  scrollTo(0, 0);
  return mostrar(ABAS[atual][1]);
}
addEventListener("hashchange", async () => { await navegar(); tela.focus({ preventScroll: true }); });
navegar();
