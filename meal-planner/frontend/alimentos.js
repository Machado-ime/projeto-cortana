// A tabela e os seus alimentos: procurar, ver, cadastrar e guardar medidas.
import { CAMPOS, DIA, abrir, acao, api, atualizar, botao, cabeca, campo, dia, entrada, fechar, h, ler, lerNum, maiuscula, num, plural, recado, seletor } from "./base.js";
import { campoFoto, foto } from "./fotos.js";
import { adicionada, refeicaoAgora } from "./registro.js";

/** "2 fatias (40 g)", como o servidor escreve. */
export function quantia(a, quantidade, medida) {
  const v = medir(a, quantidade, medida), [antes, ...depois] = medida.split(" de ");
  if (["g", "ml"].includes(medida)) return `${num(quantidade)} ${medida}`;
  const muitos = antes.split(" ").map((p) => p.endsWith("s") ? p : p.endsWith("ão") ? p.slice(0, -2) + "ões" : p.endsWith("m") ? p.slice(0, -1) + "ns" : /[rz]$/.test(p) ? p + "es" : p + "s").join(" ");
  return `${num(quantidade)} ${quantidade < 2 ? medida : [muitos, ...depois].join(" de ")}` + (v && !["un", "porção"].includes(a.unidade) ? ` (${num(v.base)} ${a.unidade})` : "");
}
/** Quanto dá na unidade do alimento, para mostrar antes de registrar. */
export function medir(a, quantidade, medida) {
  const m = a?.medidas.find((x) => x.nome === medida);
  return m && quantidade > 0 ? { base: quantidade * m.quantidade } : null;
}
const NOME_DA_UNIDADE = { un: "unidade", "porção": "porção" };
export const nomeDaUnidade = (a) => NOME_DA_UNIDADE[a.unidade] ?? a.unidade;
export const nomeInteiro = (a) => a.nome + (a.marca ? ` (${a.marca})` : "");
export const opcoesDeMedida = (a, atual) => a.medidas.map((m) => h("option", { value: m.nome, selected: m.nome === atual }, m.nome));
const caminho = (codigo) => "alimentos/" + encodeURIComponent(codigo);

const deOnde = (a) => a.tipo !== "seu" ? a.grupo : a.medidas.filter((m) => m.sua).map((m) => `1 ${m.nome} = ${num(m.quantidade)} ${nomeDaUnidade(a)}`).join(", ") || "Cadastrado por você";
const linhaDeAlimento = (a, f) => h("li", {}, h("div", { className: "cresce" }, h("button", { type: "button", className: "nome", onclick: acao(() => f(a)) }, nomeInteiro(a)), h("br"),
  h("span", { className: "fraco pequeno" }, [deOnde(a), a.favorito && "favorito"].filter(Boolean).join(", "))));

/** Lista que acompanha o que é digitado. semBusca: o que mostrar com o campo vazio. escrito: recebe o nome que não precisa ser um alimento da lista. */
export function buscador(termo, f, semBusca, rotulo = "Buscar alimento", { filtrar = () => true, cadastrar = true, escrito = null } = {}) {
  const lista = h("div");
  let vez = 0;
  const buscar = async (texto) => {
    const minha = ++vez, t = texto.trim();
    const achados = t ? (await ler("alimentos?" + new URLSearchParams({ busca: t }))).filter(filtrar) : null;
    if (minha !== vez) return;
    const comoEsta = achados && escrito && h("p", { className: "acoes escrito" }, botao(`Usar "${t}" como escrevi`, () => escrito(t), "", { ariaLabel: `Usar ${t} como escrevi, sem ligar a um alimento` }));
    lista.replaceChildren(...[comoEsta, achados == null ? await semBusca() : achados.length ? h("ul", { className: "linhas" }, achados.map((a) => linhaDeAlimento(a, f)))
      : h("div", { className: "vazio" }, h("p", {}, `Nada parecido com "${t}" na tabela.${cadastrar ? " Cadastre com o nome e a medida que você usa." : ""}`), cadastrar && botao("Cadastrar alimento", () => formAlimento({ nome: maiuscula(t) }, f), "principal"))].filter(Boolean));
  };
  const busca = entrada("busca", termo, { type: "search", maxLength: 120, oninput: (e) => buscar(e.target.value).catch((x) => recado(x.message, true)) });
  return [campo(rotulo, busca), lista, buscar(termo)];
}

export async function alimentos() {
  const meus = async () => {
    const [basicos, lista] = await Promise.all([ler("basicos"), ler("alimentos")]), resto = lista.filter((a) => !a.basico);
    const seus = resto.filter((a) => a.tipo === "seu"), outros = resto.filter((a) => a.tipo !== "seu");
    const linhas = (xs, classe = "linhas") => h("ul", { className: classe }, xs.map((a) => linhaDeAlimento(a, (x) => verAlimento(x.codigo))));
    const somar = () => escolherAlimento("Adicionar aos básicos", "", async (a) => { await api("PUT", `${caminho(a.codigo)}/basico`, { basico: true }); fechar(); atualizar(); recado(`${nomeInteiro(a)} está nos alimentos básicos.`); });
    return h("div", {}, h("section", {}, cabeca("Alimentos básicos", botao("Adicionar alimento", somar)),
      basicos.length ? linhas(basicos, "linhas basicos") : h("div", { className: "vazio" }, h("p", {}, "Junte aqui os alimentos simples que você mais usa."))),
    h("section", {}, h("h3", {}, "Seus alimentos"), seus.length ? linhas(seus) : h("p", { className: "fraco" }, "O que a tabela não tem, como um whey ou um iogurte de marca, entra aqui.")),
    outros.length > 0 && h("section", {}, h("h3", {}, "Favoritos da tabela"), linhas(outros)));
  };
  const [busca, lista, pronto] = buscador("", (a) => verAlimento(a.codigo), meus, "Buscar na tabela, nos seus alimentos e nas suas receitas");
  await pronto;
  return [cabeca("Alimentos", botao("Cadastrar alimento", () => formAlimento(null, (a) => { atualizar(); verAlimento(a.codigo); }), "principal")), busca, h("div", { className: "bloco" }, lista)];
}

/** Janela para escolher um alimento e devolver a f. */
export function escolherAlimento(titulo, termo, f) {
  const [busca, lista] = buscador(termo, f, async () => h("p", { className: "fraco" }, "Digite o nome do alimento."));
  abrir(h("h2", {}, titulo), busca, lista, h("div", { className: "acoes" }, botao("Cadastrar alimento", () => formAlimento({ nome: maiuscula(termo || "") }, f)), botao("Cancelar", fechar)));
  busca.querySelector("input").select();
}

/** Janela com tudo de um alimento. data e refeicao: onde "Adicionar" cria a ficha (hoje e a refeição desta hora, se não vierem). */
export async function verAlimento(codigo, data = DIA, refeicao = refeicaoAgora()) {
  const rever = () => verAlimento(codigo, data, refeicao);
  const a = await ler(caminho(codigo)), un = nomeDaUnidade(a), caseira = a.medidas[0];
  const quanto = entrada("quantidade", ["g", "ml"].includes(caseira.nome) ? "100" : "1", { inputMode: "decimal", required: true });
  const medida = h("select", { name: "medida" }, opcoesDeMedida(a, caseira.nome));
  const medidas = a.medidas.filter((m) => !["g", "ml", un].includes(m.nome));
  abrir(h("h2", {}, nomeInteiro(a)), a.foto && h("div", { className: "foto grande" }, foto(a)), h("p", { className: "fraco" }, [a.grupo, a.usos ? `anotado ${plural(a.usos, "vez", "vezes")}` : "ainda não anotado"].join(", ") + "."),
    !a.arquivado && h("form", { className: "painel", onsubmit: acao(async (e) => {
      const f = e.target.elements, r = await api("POST", "fichas/adicionar", { data: data === DIA ? null : data, codigo, quantidade: lerNum(f.quantidade.value) || 0, medida: f.medida.value, refeicao: f.refeicao.value });
      fechar(); await adicionada(r);
    }) }, h("div", { className: "campos" }, campo("Quantidade", quanto), campo("Medida", medida), campo("Refeição", seletor("refeicao", CAMPOS.tipos, refeicao))),
      h("div", { className: "acoes" }, h("button", { className: "principal" }, data === DIA ? "Adicionar a hoje" : `Adicionar a ${dia(data)}`))),
    h("div", {}, h("h3", {}, "Medidas"), medidas.length ? h("ul", { className: "linhas" }, medidas.map((m) => h("li", {}, h("span", { className: "cresce" }, maiuscula(m.nome), m.sua && h("span", { className: "fraco pequeno" }, " (sua)")), h("span", { className: "qtd" }, `${num(m.quantidade)} ${un}`),
      m.sua && botao("Tirar", async () => { await api("DELETE", `${caminho(codigo)}/medidas?` + new URLSearchParams({ nome: m.nome })); await rever(); }, "leve")))) : h("p", { className: "fraco" }, "Nenhuma medida caseira ainda."),
      h("form", { onsubmit: acao(async (e) => {
        const f = e.target.elements, q = lerNum(f.peso.value);
        if (!(q > 0)) throw new Error("Informe o peso em números.");
        await api("PUT", `${caminho(codigo)}/medidas`, { nome: f.nome.value, quantidade: q });
        await rever(); recado("Medida guardada.");
      }) }, h("div", { className: "campos" }, campo("Nova medida", entrada("nome", "", { required: true, maxLength: 40, placeholder: "minha concha" })), campo(`Quanto vale 1, em ${un}`, entrada("peso", "", { required: true, inputMode: "decimal" })), h("button", {}, "Guardar medida")))),
    h("p", { className: "fraco pequeno" }, a.tipo !== "receita" && `${a.fonte}.`, a.obs && ` ${a.obs}`),
    h("div", { className: "acoes" }, botao(a.favorito ? "Tirar dos favoritos" : "Pôr nos favoritos", async () => { await api("PUT", `${caminho(codigo)}/favorito`, { favorito: !a.favorito }); atualizar(); await rever(); }),
      a.tipo !== "receita" && botao(a.basico ? "Tirar dos básicos" : "Pôr nos básicos", async () => { await api("PUT", `${caminho(codigo)}/basico`, { basico: !a.basico }); atualizar(); await rever(); }),
      a.tipo === "seu" && botao("Editar", () => formAlimento(a, (x) => { atualizar(); verAlimento(x.codigo); })),
      a.tipo === "seu" && botao(a.arquivado ? "Recuperar" : "Arquivar", async () => { await api("POST", `${caminho(codigo)}/arquivar?arquivar=${!a.arquivado}`); fechar(); atualizar(); recado(a.arquivado ? "Alimento de volta na busca." : "Arquivado. O que você já anotou com ele continua."); }),
      a.tipo === "tabela" && botao("Criar a minha versão", () => formAlimento({ ...a, codigo: null }, (x) => { atualizar(); verAlimento(x.codigo); })),
      botao("Fechar", fechar)));
}

/** Cadastro: o nome e a medida bastam. a: alimento seu para editar, ou um ponto de partida sem código.
    O programa não conta nutrientes. Os que já estavam guardados ficam como estão, e a sua versão de um alimento da tabela leva os dele. */
export function formAlimento(a, depois) {
  const editar = a?.codigo ? a : null, imagem = campoFoto(editar);
  const guardados = !editar && a?.unidade ? { base: a.base, unidade: a.unidade, ...Object.fromEntries(CAMPOS.nutrientes.map((n) => [n, a[n]])) } : null;
  const medida = (f) => {
    const nome = f.medida.value.trim(), q = lerNum(f.peso.value);
    if (!nome && q == null) return {};
    if (!nome || !(q > 0)) throw new Error("Para guardar a medida, preencha o nome e quanto ela vale.");
    return { medidas: [{ nome, quantidade: q }] };
  };
  const pesa = h("span", {}), escolha = h("select", { name: "unidade", onchange: () => vale() }, [["g", "Em gramas"], ["ml", "Em ml"], ["un", "Por unidade"]].map(([v, t]) => h("option", { value: v }, t)));
  const vale = () => { pesa.textContent = `Quanto vale 1, em ${{ un: "unidades" }[a?.unidade ?? escolha.value] ?? a?.unidade ?? escolha.value}`; };
  vale();
  abrir(h("h2", {}, editar ? "Editar alimento" : "Cadastrar alimento"), h("form", { onsubmit: acao(async (e) => {
    const f = e.target.elements, d = { nome: f.nome.value, marca: f.marca.value, obs: f.obs.value, ...medida(f) };
    const un = f.unidade?.value; // só no cadastro: as medidas e o que já foi anotado estão nela
    const r = await (editar ? api("PATCH", caminho(a.codigo), d) : api("POST", "alimentos", { ...d, ...(guardados ?? { unidade: un, base: un === "un" ? 1 : 100 }) }));
    fechar(); await imagem.guardar(r.codigo);
    recado(`${nomeInteiro(r)} ${editar ? "atualizado" : "cadastrado"}.`);
    await depois(r);
  }) }, h("div", { className: "campos" }, campo("Nome", entrada("nome", a?.nome, { required: true, maxLength: 120, placeholder: "Whey de baunilha" })), campo("Marca (opcional)", entrada("marca", a?.marca, { maxLength: 60 }))), campo("O que é (opcional)", entrada("obs", a?.obs, { maxLength: 200, placeholder: "Barra de castanhas" })), imagem.no,
    !a?.unidade && campo("Como você mede", escolha),
    h("fieldset", {}, h("legend", {}, "Medida que você usa (opcional)"), h("div", { className: "campos" }, campo("Nome", entrada("medida", "", { maxLength: 40, placeholder: "scoop, pote, fatia" })), campo(pesa, entrada("peso", "", { inputMode: "decimal", placeholder: "30" })))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"), botao("Cancelar", fechar))));
}

/** Bloco da janela da receita: quanto ela pesa pronta, para dar para anotar em gramas. voltar: abre a receita de novo. */
export async function pesoDaReceita(id, voltar) {
  const { rende_g: peso } = await ler(`receitas/${id}/nutrientes`);
  return h("form", { className: "acoes", onsubmit: acao(async (e) => {
    const q = lerNum(e.target.elements.gramas.value);
    if (Number.isNaN(q) || q === 0) throw new Error("Informe o peso em números ou deixe em branco.");
    await api("PUT", `receitas/${id}/peso`, { gramas: q }); await voltar(); recado(q ? "Agora dá para anotar esta receita em gramas." : "Peso apagado.");
  }) }, campo("Peso dela pronta, em g (opcional, para anotar em gramas)", entrada("gramas", peso == null ? "" : num(peso), { inputMode: "decimal" })), h("button", {}, "Guardar peso"));
}
