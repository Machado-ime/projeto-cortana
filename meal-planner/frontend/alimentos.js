// A tabela e os seus alimentos: procurar, ver, cadastrar pelo rótulo e guardar medidas.
import { CAMPOS, DIA, abrir, acao, api, atualizar, botao, cabeca, campo, dia, entrada, fechar, h, ler, lerNum, maiuscula, num, plural, recado, seletor } from "./base.js";
import { campoFoto, foto } from "./fotos.js";
import { feito, refeicaoAgora } from "./registro.js";

export const NUTRIENTES = { kcal: ["Calorias", "kcal"], proteina: ["Proteína", "g"], gordura: ["Gordura", "g"], carboidrato: ["Carboidrato", "g"], fibra: ["Fibra", "g"] };
/** Calorias sem casa decimal; o resto com uma, enquanto for menor que 10. */
export const curto = (v, n) => v.toLocaleString("pt-BR", { maximumFractionDigits: n !== "kcal" && v < 9.95 ? 1 : 0 });
export const comUnidade = (v, n) => v == null ? "sem valor" : `${curto(v, n)} ${NUTRIENTES[n][1]}`;
/** "131 kcal, 12 g de proteína, 8,6 g de gordura" */
export const resumo = (v) => ["kcal", "proteina", "gordura"].map((n) => v[n] == null ? `${NUTRIENTES[n][0].toLowerCase()} sem valor` : comUnidade(v[n], n) + (n === "kcal" ? "" : ` de ${NUTRIENTES[n][0].toLowerCase()}`)).join(", ");
/** "2 fatias (40 g)", como o servidor escreve. */
export function quantia(a, quantidade, medida) {
  const v = medir(a, quantidade, medida), [antes, ...depois] = medida.split(" de ");
  if (["g", "ml"].includes(medida)) return `${num(quantidade)} ${medida}`;
  const muitos = antes.split(" ").map((p) => p.endsWith("s") ? p : p.endsWith("ão") ? p.slice(0, -2) + "ões" : p.endsWith("m") ? p.slice(0, -1) + "ns" : /[rz]$/.test(p) ? p + "es" : p + "s").join(" ");
  return `${num(quantidade)} ${quantidade < 2 ? medida : [muitos, ...depois].join(" de ")}` + (v && !["un", "porção"].includes(a.unidade) ? ` (${curto(v.base)} ${a.unidade})` : "");
}
/** A mesma regra de três do servidor, só para mostrar antes de registrar. */
export function medir(a, quantidade, medida) {
  const m = a?.medidas.find((x) => x.nome === medida);
  if (!m || !(quantidade > 0)) return null;
  const base = quantidade * m.quantidade;
  return { base, ...Object.fromEntries(CAMPOS.nutrientes.map((n) => [n, a[n] == null ? null : a[n] * base / a.base])) };
}
const NOME_DA_UNIDADE = { un: "unidade", "porção": "porção" };
export const nomeDaUnidade = (a) => NOME_DA_UNIDADE[a.unidade] ?? a.unidade;
const porBase = (a) => `${num(a.base)} ${nomeDaUnidade(a)}`;
export const nomeInteiro = (a) => a.nome + (a.marca ? ` (${a.marca})` : "");
export const opcoesDeMedida = (a, atual) => a.medidas.map((m) => h("option", { value: m.nome, selected: m.nome === atual }, m.nome));
const caminho = (codigo) => "alimentos/" + encodeURIComponent(codigo);

const deOnde = (a) => a.tipo !== "seu" ? a.grupo : a.medidas.filter((m) => m.sua).map((m) => `1 ${m.nome} = ${num(m.quantidade)} ${nomeDaUnidade(a)}`).join(", ") || "Cadastrado por você";
const linhaDeAlimento = (a, f) => h("li", {}, h("div", { className: "cresce" }, h("button", { type: "button", className: "nome", onclick: acao(() => f(a)) }, nomeInteiro(a)), h("br"),
  h("span", { className: "fraco pequeno" }, [deOnde(a), a.favorito && "favorito"].filter(Boolean).join(", "))), h("span", { className: "fraco pequeno" }, `${resumo(a)} em ${porBase(a)}`));

/** Lista que acompanha o que é digitado. semBusca: o que mostrar com o campo vazio. */
export function buscador(termo, f, semBusca, rotulo = "Buscar alimento", { filtrar = () => true, cadastrar = true } = {}) {
  const lista = h("div");
  let vez = 0;
  const buscar = async (texto) => {
    const minha = ++vez, t = texto.trim();
    const achados = t ? (await ler("alimentos?" + new URLSearchParams({ busca: t }))).filter(filtrar) : null;
    if (minha !== vez) return;
    lista.replaceChildren(achados == null ? await semBusca() : achados.length ? h("ul", { className: "linhas" }, achados.map((a) => linhaDeAlimento(a, f)))
      : h("div", { className: "vazio" }, h("p", {}, `Nada parecido com "${t}" na tabela.${cadastrar ? " Cadastre com os valores do rótulo." : ""}`), cadastrar && botao("Cadastrar alimento", () => formAlimento({ nome: maiuscula(t) }, f), "principal")));
  };
  const busca = entrada("busca", termo, { type: "search", maxLength: 120, oninput: (e) => buscar(e.target.value).catch((x) => recado(x.message, true)) });
  return [campo(rotulo, busca), lista, buscar(termo)];
}

export async function alimentos() {
  const meus = async () => {
    const lista = await ler("alimentos"), seus = lista.filter((a) => a.tipo === "seu"), outros = lista.filter((a) => a.tipo !== "seu");
    const parte = (titulo, xs) => xs.length > 0 && h("section", {}, h("h3", {}, titulo), h("ul", { className: "linhas" }, xs.map((a) => linhaDeAlimento(a, (x) => verAlimento(x.codigo)))));
    return h("div", {}, parte("Seus alimentos", seus) || h("div", { className: "vazio" }, h("p", {}, "Você ainda não cadastrou nenhum alimento. O que a tabela não tem, como um whey ou um iogurte de marca, entra aqui com os valores do rótulo.")), parte("Favoritos da tabela", outros));
  };
  const [busca, lista, pronto] = buscador("", (a) => verAlimento(a.codigo), meus, "Buscar na tabela, nos seus alimentos e nas suas receitas");
  await pronto;
  return [cabeca("Alimentos", botao("Cadastrar alimento", () => formAlimento(null, (a) => { atualizar(); verAlimento(a.codigo); }), "principal")), busca, h("div", { className: "bloco" }, lista)];
}

/** Área da aba Receitas com os alimentos básicos. */
export async function alimentosBasicos() {
  const xs = await ler("basicos");
  const somar = () => escolherAlimento("Adicionar aos básicos", "", async (a) => { await api("PUT", `${caminho(a.codigo)}/basico`, { basico: true }); fechar(); atualizar(); recado(`${nomeInteiro(a)} está nos alimentos básicos.`); });
  return h("section", {}, cabeca("Alimentos básicos", botao("Adicionar alimento", somar)),
    xs.length ? h("ul", { className: "linhas basicos" }, xs.map((a) => linhaDeAlimento(a, (x) => verAlimento(x.codigo)))) : h("div", { className: "vazio" }, h("p", {}, "Junte aqui os alimentos simples que você mais usa. Toque em um deles para registrar.")));
}

/** Janela para escolher um alimento e devolver a f. */
export function escolherAlimento(titulo, termo, f) {
  const [busca, lista] = buscador(termo, f, async () => h("p", { className: "fraco" }, "Digite o nome do alimento."));
  abrir(h("h2", {}, titulo), busca, lista, h("div", { className: "acoes" }, botao("Cadastrar alimento", () => formAlimento({ nome: maiuscula(termo || "") }, f)), botao("Cancelar", fechar)));
  busca.querySelector("input").select();
}

/** Janela com tudo de um alimento. data e refeicao: onde "Registrar" anota (hoje e a refeição desta hora, se não vierem). */
export async function verAlimento(codigo, data = DIA, refeicao = refeicaoAgora()) {
  const rever = () => verAlimento(codigo, data, refeicao);
  const a = await ler(caminho(codigo)), un = nomeDaUnidade(a), caseira = a.medidas[0];
  const quanto = entrada("quantidade", ["g", "ml"].includes(caseira.nome) ? "100" : "1", { inputMode: "decimal", required: true });
  const medida = h("select", { name: "medida" }, opcoesDeMedida(a, caseira.nome)), previa = h("p", { className: "fraco", role: "status" });
  const calcular = () => { const v = medir(a, lerNum(quanto.value), medida.value); previa.textContent = v ? resumo(v) + "." : ""; };
  quanto.oninput = medida.onchange = calcular;
  calcular();
  const medidas = a.medidas.filter((m) => !["g", "ml", un].includes(m.nome));
  abrir(h("h2", {}, nomeInteiro(a)), a.foto && h("div", { className: "foto grande" }, foto(a)), h("p", { className: "fraco" }, [a.grupo, a.usos ? `anotado ${plural(a.usos, "vez", "vezes")}` : "ainda não anotado"].join(", ") + "."),
    h("table", { className: "tabela" }, h("thead", {}, h("tr", {}, h("th", {}, "Nutriente"), h("th", {}, `Em ${porBase(a)}`))),
      h("tbody", {}, CAMPOS.nutrientes.map((n) => h("tr", {}, h("th", { scope: "row" }, NUTRIENTES[n][0]), h("td", { className: a[n] == null ? "aviso" : "" }, (a.minimos.includes(n) ? "pelo menos " : "") + comUnidade(a[n], n)))))),
    !a.arquivado && h("form", { className: "painel", onsubmit: acao(async (e) => {
      const f = e.target.elements, r = await api("POST", "registro", { data: data === DIA ? null : data, itens: [{ codigo, quantidade: lerNum(f.quantidade.value) || 0, medida: f.medida.value, refeicao: f.refeicao.value }] });
      fechar(); await feito(r);
    }) }, h("div", { className: "campos" }, campo("Quantidade", quanto), campo("Medida", medida), campo("Refeição", seletor("refeicao", CAMPOS.tipos, refeicao))), previa,
      h("div", { className: "acoes" }, h("button", { className: "principal" }, data === DIA ? "Registrar hoje" : `Registrar em ${dia(data)}`))),
    h("div", {}, h("h3", {}, "Medidas"), medidas.length ? h("ul", { className: "linhas" }, medidas.map((m) => h("li", {}, h("span", { className: "cresce" }, maiuscula(m.nome), m.sua && h("span", { className: "fraco pequeno" }, " (sua)")), h("span", { className: "qtd" }, `${num(m.quantidade)} ${un}`),
      m.sua && botao("Tirar", async () => { await api("DELETE", `${caminho(codigo)}/medidas?` + new URLSearchParams({ nome: m.nome })); await rever(); }, "leve")))) : h("p", { className: "fraco" }, "Nenhuma medida caseira ainda."),
      h("form", { onsubmit: acao(async (e) => {
        const f = e.target.elements, q = lerNum(f.peso.value);
        if (!(q > 0)) throw new Error("Informe o peso em números.");
        await api("PUT", `${caminho(codigo)}/medidas`, { nome: f.nome.value, quantidade: q });
        await rever(); recado("Medida guardada.");
      }) }, h("div", { className: "campos" }, campo("Nova medida", entrada("nome", "", { required: true, maxLength: 40, placeholder: "minha concha" })), campo(`Quanto vale 1, em ${un}`, entrada("peso", "", { required: true, inputMode: "decimal" })), h("button", {}, "Guardar medida")))),
    h("p", { className: "fraco pequeno" }, a.fonte + ".", a.referencia && ` O IBGE usou os valores de: ${a.referencia}.`, a.obs && ` ${a.obs}`),
    h("div", { className: "acoes" }, botao(a.favorito ? "Tirar dos favoritos" : "Pôr nos favoritos", async () => { await api("PUT", `${caminho(codigo)}/favorito`, { favorito: !a.favorito }); atualizar(); await rever(); }),
      a.tipo !== "receita" && botao(a.basico ? "Tirar dos básicos" : "Pôr nos básicos", async () => { await api("PUT", `${caminho(codigo)}/basico`, { basico: !a.basico }); atualizar(); await rever(); }),
      a.tipo === "seu" && botao("Editar", () => formAlimento(a, (x) => { atualizar(); verAlimento(x.codigo); })),
      a.tipo === "seu" && botao(a.arquivado ? "Recuperar" : "Arquivar", async () => { await api("POST", `${caminho(codigo)}/arquivar?arquivar=${!a.arquivado}`); fechar(); atualizar(); recado(a.arquivado ? "Alimento de volta na busca." : "Arquivado. O que você já anotou com ele continua."); }),
      a.tipo === "tabela" && botao("Criar a minha versão", () => formAlimento({ ...a, codigo: null }, (x) => { atualizar(); verAlimento(x.codigo); })),
      botao("Fechar", fechar)));
}

/** Cadastro pelo rótulo. a: alimento seu para editar, ou um ponto de partida sem código. */
export function formAlimento(a, depois) {
  const editar = a?.codigo ? a : null, imagem = campoFoto(editar), avisos = h("div", { role: "status" });
  const nutriente = (n) => campo(`${NUTRIENTES[n][0]} (${NUTRIENTES[n][1]})`, entrada(n, a?.[n] == null ? "" : num(a[n]), { inputMode: "decimal" }));
  const rotulo = (f) => {
    const d = { nome: f.nome.value, marca: f.marca.value, obs: f.obs.value, base: lerNum(f.base.value), unidade: f.unidade.value, ...Object.fromEntries(CAMPOS.nutrientes.map((n) => [n, lerNum(f[n].value)])) };
    if ([d.base, ...CAMPOS.nutrientes.map((n) => d[n])].some(Number.isNaN) || !(d.base > 0)) throw new Error("Os valores precisam ser números, como 12,5. Deixe em branco o que o rótulo não traz.");
    return d;
  };
  const medida = (f) => {
    const nome = f.medida.value.trim(), q = lerNum(f.peso.value);
    if (!nome && q == null) return {};
    if (!nome || q != null && !(q > 0)) throw new Error("Para guardar a medida, preencha o nome e quanto ela vale.");
    return { medidas: [{ nome, quantidade: q ?? lerNum(f.base.value) }] };
  };
  const conferir = async (e) => {
    const f = e.currentTarget.elements;
    try { avisos.replaceChildren(...(await api("POST", "alimentos/conferir", { ...rotulo(f), nome: "x" })).map((t) => h("p", { className: "aviso pequeno" }, t))); } catch { avisos.replaceChildren(); }
  };
  abrir(h("h2", {}, editar ? "Editar alimento" : "Cadastrar alimento"), h("form", { onchange: conferir, onsubmit: acao(async (e) => {
    const f = e.target.elements, d = { ...rotulo(f), ...medida(f) };
    const r = await (editar ? api("PATCH", caminho(a.codigo), { ...d, corrigir: !!f.corrigir?.checked }) : api("POST", "alimentos", d));
    fechar(); await imagem.guardar(r.codigo);
    recado(`${nomeInteiro(r)} ${editar ? "atualizado" : "cadastrado"}.` + (r.corrigidos ? ` Corrigi ${plural(r.corrigidos, "anotação antiga", "anotações antigas")}.` : ""));
    await depois(r);
  }) }, h("div", { className: "campos" }, campo("Nome", entrada("nome", a?.nome, { required: true, maxLength: 120, placeholder: "Whey de baunilha" })), campo("Marca (opcional)", entrada("marca", a?.marca, { maxLength: 60 }))), campo("O que é (opcional)", entrada("obs", a?.obs, { maxLength: 200, placeholder: "Barra de castanhas" })), imagem.no,
    h("fieldset", {}, h("legend", {}, "Valores do rótulo"), h("p", { className: "fraco pequeno" }, "Copie a coluna da porção ou a de 100 g e diga aqui a que quantidade ela se refere. O que o rótulo não traz fica em branco: não conta como zero."),
      h("div", { className: "campos" }, campo("Valores para", entrada("base", num(a?.base ?? 100), { required: true, inputMode: "decimal" })),
        campo("Unidade", h("select", { name: "unidade" }, [["g", "g"], ["ml", "ml"], ["un", "unidade"]].map(([v, t]) => h("option", { value: v, selected: v === a?.unidade }, t))))),
      h("div", { className: "campos" }, CAMPOS.nutrientes.map(nutriente))),
    h("fieldset", {}, h("legend", {}, "Medida que você usa (opcional)"), h("div", { className: "campos" }, campo("Nome", entrada("medida", "", { maxLength: 40, placeholder: "scoop, pote, fatia" })), campo("Quanto vale 1", entrada("peso", "", { inputMode: "decimal", placeholder: "a porção acima" })))),
    editar && a.usos > 0 && h("label", { className: "marca" }, h("input", { type: "checkbox", name: "corrigir" }), h("span", {}, `Corrigir também o que já anotei com ele (${plural(a.usos, "vez", "vezes")})`)),
    avisos, h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"), botao("Cancelar", fechar))));
}

/** Bloco da janela da receita: nutrientes por porção e a que alimento cada ingrediente foi ligado. voltar: abre a receita de novo depois de uma troca. */
export async function nutrientesDaReceita(id, voltar) {
  const caixa = h("div"), aplicar = (r) => {
    const falta = Object.keys(r.total.faltam).length > 0, problemas = r.ingredientes.filter((i) => i.problema && !i.tempero);
    const trocar = (i) => escolherAlimento(`O que é "${i.nome}"?`, i.nome, async (a) => { await api("PUT", `receitas/${id}/ingrediente`, { nome: i.nome, codigo: a.codigo }); await voltar(); recado(`"${i.nome}" agora conta como ${a.nome}.`); });
    const pesar = (i) => h("form", { className: "acoes", onsubmit: acao(async (e) => {
      const q = lerNum(e.target.elements.peso.value);
      if (!(q > 0)) throw new Error("Informe o peso em números.");
      await api("PUT", `${caminho(i.codigo)}/medidas`, { nome: i.medida, quantidade: q });
      aplicar(await ler(`receitas/${id}/nutrientes`));
    }) }, h("span", { className: "pequeno" }, `1 ${i.medida} pesa`), entrada("peso", "", { inputMode: "decimal", className: "curta", ariaLabel: `Peso de 1 ${i.medida} de ${i.nome} em ${i.unidade}` }), h("span", { className: "pequeno" }, i.unidade), h("button", { className: "leve" }, "Guardar"));
    caixa.replaceChildren(...[h("h3", {}, "Nutrientes por porção"),
      h("p", {}, (falta ? "Pelo menos " : "") + resumo(r.por_porcao) + "."),
      problemas.length > 0 && h("p", { className: "aviso pequeno" }, `Ficou de fora da conta: ${problemas.map((i) => i.nome).join(", ")}. Resolva abaixo.`),
      h("details", { open: problemas.length > 0 }, h("summary", {}, "Conferir ingrediente por ingrediente"), h("ul", { className: "linhas" }, r.ingredientes.map((i) => h("li", {}, h("div", { className: "cresce" }, `${i.texto} de ${i.nome}`, h("br"),
        h("span", { className: (i.problema && !i.tempero ? "aviso" : "fraco") + " pequeno" }, [i.alimento, i.nota, i.problema].filter(Boolean).join(", ")), i.medida && pesar(i)),
        !i.problema && h("span", { className: "fraco pequeno" }, comUnidade(i.kcal, "kcal")), !i.escolhido && botao(i.codigo ? "Trocar" : "Escolher", () => trocar(i), "leve"))))),
      h("form", { className: "acoes", onsubmit: acao(async (e) => {
        const q = lerNum(e.target.elements.gramas.value);
        if (Number.isNaN(q) || q === 0) throw new Error("Informe o peso em números ou deixe em branco.");
        aplicar(await api("PUT", `receitas/${id}/peso`, { gramas: q })); recado(q ? "Agora dá para anotar esta receita em gramas." : "Peso apagado.");
      }) }, campo("Peso dela pronta, em g (opcional, para anotar em gramas)", entrada("gramas", r.rende_g == null ? "" : num(r.rende_g), { inputMode: "decimal" })), h("button", {}, "Guardar peso"))].filter(Boolean));
  };
  aplicar(await ler(`receitas/${id}/nutrientes`));
  return caixa;
}
