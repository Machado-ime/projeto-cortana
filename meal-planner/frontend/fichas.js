// As fichas: cada refeição escrita ou ditada espera aqui. Laranja falta aprovar; vermelha tem alimento sem cadastro; verde já conta.
import { $, CAMPOS, DENTRO, DIA, abrir, acao, api, assentar, botao, campo, dia, entrada, fechar, h, ler, lerNum, maiuscula, num, plural, recado, seletor } from "./base.js";
import { curto, escolherAlimento, formAlimento, nomeDaUnidade, nomeInteiro, opcoesDeMedida, resumo } from "./alimentos.js";

const juntar = (xs) => xs.length > 1 ? `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}` : xs[0];
const total = (f) => f.total && (f.total.faltam.kcal || f.total.faltam.proteina || f.total.faltam.gordura || !f.pronta ? "Pelo menos " : "") + resumo(f.total);

// --- ler a frase: demora alguns segundos, e dá para escrever a próxima enquanto isso
export const lendo = []; // o que o agente está lendo agora
/** Dentro da Cortana, quem lê é o agente. Fora dela, as regras do próprio programa. */
export async function criarFichas(texto, data, refeicao, aoMudar) {
  const minha = { texto };
  lendo.push(minha); aoMudar();
  try {
    const r = await api("POST", DENTRO ? "../agente" : "fichas", { texto, data, refeicao });
    if (r.aviso || r.notas.length) recado(r.aviso ?? r.notas.join(" "), !!r.aviso);
    return r;
  } finally { lendo.splice(lendo.indexOf(minha), 1); }
}

/** As que esperam, da mais nova para a mais velha. depois: o que fazer quando o dia muda. */
export function fichasQueEsperam(d, irPara, depois) {
  const caixa = h("section", { className: "fichas", ariaLabel: "Fichas esperando você" });
  const abertas = d.fichas.filter((f) => f.estado === "aguardando").reverse();
  const cartoes = new Map(abertas.map((f) => [f.id, cartao(f)]));
  caixa.append(...[...lendo].reverse().map((l) => h("article", { className: "ficha lendo", role: "status" }, h("p", {}, "Lendo a refeição"), h("p", { className: "fraco pequeno" }, l.texto))),
    ...cartoes.values(), ...d.esperando.map((x) => h("p", { className: "pequeno" }, `${plural(x.fichas, "ficha espera", "fichas esperam")} em ${dia(x.data)}. `, botao("Ver", () => irPara(x.data), "leve"))));

  /** Troca só o cartão que mudou, sem tirar o foco de quem está preenchendo. */
  function trocar(f) {
    const velho = cartoes.get(f.id), novo = cartao(f), foco = velho.contains(document.activeElement) ? document.activeElement : null;
    velho.replaceWith(novo); cartoes.set(f.id, novo);
    const mesmo = foco?.name && novo.querySelector(`[name="${foco.name}"]`);
    if (mesmo) { if (mesmo.tagName === "INPUT") mesmo.value = foco.value; mesmo.focus({ preventScroll: true }); } else if (foco) novo.focus({ preventScroll: true });
    assentar();
    return f;
  }
  const mudar = async (f, rota, corpo, metodo = "PATCH") => trocar(await api(metodo, `fichas/${f.id}${rota}`, corpo));

  function cartao(f) {
    const vermelha = f.cor === "vermelha";
    return h("article", { className: `ficha ${f.cor}`, tabIndex: -1, ariaLabel: `${f.nome}, ${vermelha ? "falta cadastrar" : "falta aprovar"}` },
      h("header", {}, h("button", { type: "button", className: "nome", title: "Mudar o nome, a refeição ou o dia", onclick: acao(() => editarFicha(f)) }, f.nome), h("span", { className: "selo" }, vermelha ? "Falta cadastrar" : "Falta aprovar"),
        h("span", { className: "fraco pequeno" }, maiuscula(f.refeicao))),
      vermelha && h("div", { className: "falta" }, h("p", {}, f.faltando.length > 1 ? `Não estão cadastrados: ${juntar(f.faltando)}.` : `Não está cadastrado: ${f.faltando[0]}.`, h("span", { className: "fraco pequeno" }, " Cadastre em Alimentos e recarregue, que eu procuro de novo.")),
        botao("Recarregar", async () => { const r = await mudar(f, "/recarregar", {}, "POST"); recado(r.cor === "vermelha" ? `Ainda não achei: ${juntar(r.faltando)}.` : "Achei tudo. Agora falta a sua aprovação.", r.cor === "vermelha"); })),
      h("ul", {}, f.itens.map((i) => linha(f, i))),
      f.total && h("p", { className: "valores" }, total(f) + "."),
      h("div", { className: "acoes" }, botao("Aprovar", () => aprovar(f), "principal", { disabled: vermelha, title: vermelha ? "Falta cadastrar um alimento" : null }),
        botao("Juntar alimento", () => escolherAlimento("Juntar à ficha", "", async (a) => { fechar(); await mudar(f, "/itens", { codigo: a.codigo }, "POST"); }), "leve"),
        botao("Excluir", async () => { await api("DELETE", `fichas/${f.id}`); await depois(); recado(`Excluí "${f.nome}".`, false, async () => { await api("POST", `fichas/${f.id}/reabrir`); await depois(); }); }, "leve")),
      f.texto && h("p", { className: "fraco pequeno dito" }, `“${f.texto}”`));
  }

  function linha(f, i) {
    const item = (corpo) => mudar(f, `/itens/${i.n}`, corpo), a = i.alimento;
    const usar = async (x) => { fechar(); await item({ codigo: x.codigo }); };
    const procurar = () => escolherAlimento(`O que é "${i.termo}"?`, i.termo, usar);
    const tirar = async () => { fechar(); await mudar(f, `/itens/${i.n}`, null, "DELETE"); };
    if (!a) return h("li", { className: "sem" }, h("strong", {}, maiuscula(i.termo)), h("div", { className: "acoes" }, botao("Cadastrar", () => formAlimento({ nome: maiuscula(i.termo) }, usar)), botao("Procurar", procurar, "leve"), botao("Tirar", tirar, "leve", { ariaLabel: `Tirar ${i.termo}` })));
    const nome = h("button", { type: "button", className: "nome", title: "Mudar", onclick: acao(() => editarItem()) }, nomeInteiro(a));
    const quanto = () => entrada(`q${f.id}-${i.n}`, i.quantidade == null ? "" : num(i.quantidade), { inputMode: "decimal", className: "curta", ariaLabel: `Quantidade de ${a.nome}` });
    const medida = (extra) => h("select", { name: `m${f.id}-${i.n}`, className: "auto", ariaLabel: `Medida de ${a.nome}`, ...extra }, !i.medida && h("option", { value: "" }, "escolha a medida"), opcoesDeMedida(a, i.medida));
    const lerQuanto = (q, m) => { const n = lerNum(q.value); if (!(n > 0)) throw new Error("Informe a quantidade em números."); return { quantidade: n, ...(m.value && { medida: m.value }) }; };
    function editarItem() {
      const q = quanto(), m = medida({ className: "" }), outros = i.outros.filter((o) => o.codigo !== a.codigo);
      abrir(h("h2", {}, nomeInteiro(a)), h("p", { className: "fraco" }, `Você disse “${i.texto}”.`), h("form", { onsubmit: acao(async () => { const corpo = lerQuanto(q, m); fechar(); await item(corpo); }) },
        h("div", { className: "campos" }, campo("Quantidade", q), campo("Medida", m)),
        h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"), botao("Tirar da ficha", tirar), botao("Cancelar", fechar))),
      h("div", {}, h("h3", {}, "É outro alimento?"), h("div", { className: "acoes" }, outros.map((o) => botao(nomeInteiro(o), () => usar(o))), botao("Procurar", procurar, "leve"))));
    }
    if (i.falta === "quantidade") {
      const q = quanto(), m = medida();
      q.onchange = acao(() => q.value.trim() ? item(lerQuanto(q, m)) : undefined);
      m.onchange = acao(() => m.value ? item({ medida: m.value }) : undefined);
      return h("li", { className: "sem" }, nome, h("span", { className: "aviso pequeno" }, i.pergunta), h("div", { className: "acoes" }, q, m,
        i.costume && botao(`Como da última vez: ${i.costume.texto}`, () => item({ quantidade: i.costume.quantidade, medida: i.costume.medida }))));
    }
    if (i.falta === "medida") {
      const dita = (i.pediu ?? "unidade").toLowerCase(), peso = entrada(`p${f.id}-${i.n}`, "", { inputMode: "decimal", className: "curta", ariaLabel: `Peso de 1 ${dita} em ${nomeDaUnidade(a)}` }), m = medida();
      m.onchange = acao(() => m.value ? item({ medida: m.value }) : undefined);
      return h("li", { className: "sem" }, nome, h("span", { className: "aviso pequeno" }, i.pergunta), h("form", { className: "acoes", onsubmit: acao(async () => {
        const n = lerNum(peso.value);
        if (!(n > 0)) throw new Error("Informe o peso em números.");
        await api("PUT", `alimentos/${encodeURIComponent(a.codigo)}/medidas`, { nome: dita, quantidade: n });
        await item({ medida: dita });
      }) }, peso, h("span", { className: "pequeno" }, nomeDaUnidade(a)), h("button", {}, "Guardar"), h("span", { className: "fraco pequeno" }, "ou"), m));
    }
    return h("li", {}, h("div", {}, nome, h("span", { className: "fraco pequeno" }, i.quanto), (i.pergunta || i.nota) && h("span", { className: "aviso pequeno" }, i.pergunta || i.nota)),
      h("span", { className: "valores" }, i.valores.kcal == null ? "sem valor" : `${curto(i.valores.kcal, "kcal")} kcal`));
  }

  const editarFicha = (f) => abrir(h("h2", {}, "Mudar a ficha"), h("form", { onsubmit: acao(async (e) => {
    const c = e.target.elements;
    const r = await api("PATCH", `fichas/${f.id}`, { nome: c.nome.value, refeicao: c.refeicao.value, data: c.data.value });
    fechar(); await (r.data === f.data ? trocar(r) : irPara(r.data));
  }) }, campo("Nome", entrada("nome", f.nome, { required: true, maxLength: 60 })), h("div", { className: "campos" }, campo("Refeição", seletor("refeicao", CAMPOS.tipos, f.refeicao)), campo("Dia", entrada("data", f.data, { type: "date", required: true, max: DIA }))),
    h("div", { className: "acoes" }, h("button", { className: "principal" }, "Salvar"), botao("Cancelar", fechar))));

  async function aprovar(f) {
    const falta = f.itens.find((i) => i.falta);
    if (falta) { cartoes.get(f.id).querySelector(`[name="${falta.falta === "medida" ? "p" : "q"}${f.id}-${falta.n}"]`)?.focus(); throw new Error(falta.pergunta); }
    const r = await api("POST", `fichas/${f.id}/aprovar`), t = r.total_do_dia;
    await depois();
    recado(`"${f.nome}" aprovada. ${r.data === DIA ? "Hoje" : `Em ${dia(r.data)}`}: ${t.faltam.kcal || t.faltam.proteina ? "pelo menos " : ""}${curto(t.kcal, "kcal")} kcal e ${curto(t.proteina)} g de proteína.`, false, async () => { await api("POST", `fichas/${f.id}/reabrir`); await depois(); });
  }
  return caixa;
}

/** A linha verde de uma ficha aprovada, em cima dos alimentos dela. */
export const fichaAprovada = (f, depois) => h("tr", { className: "aprovada" }, h("td", { colSpan: 4 }, h("span", { className: "selo" }, "Aprovada"), h("strong", {}, f.nome),
  botao("Reabrir", async () => { await api("POST", `fichas/${f.id}/reabrir`); await depois(); recado(`"${f.nome}" saiu da conta e espera a sua aprovação.`); }, "leve", { ariaLabel: `Reabrir ${f.nome}` })));

// --- ditar: o microfone e a transcrição são os da Cortana (frontend/src/componentes/Nutricao.tsx)
const ESTADOS = { permissao: "Permita o microfone no aviso do navegador", gravando: "Ouvindo. Toque em Terminar quando acabar", transcrevendo: "Escrevendo o que você disse" };
const pedir = (voz) => parent.postMessage({ voz }, location.origin);
let mostrarVoz = () => {}, receber = () => {}; // os da última tela desenhada
if (DENTRO) addEventListener("message", (e) => {
  if (e.origin !== location.origin || e.source !== parent || typeof e.data !== "object") return;
  if (e.data.ditado) receber(e.data.ditado); // vale mesmo que a pessoa tenha trocado de aba
  if (e.data.estado) mostrarVoz(e.data);
});
/** Só existe dentro da Cortana. entregar: recebe o que foi dito. */
export function ditado(entregar) {
  if (!DENTRO) return [];
  const aviso = h("p", { className: "pequeno", role: "status" }), microfone = botao("Ditar", () => pedir(microfone.ariaPressed === "true" ? "terminar" : "iniciar"), "ditar", { ariaPressed: "false" });
  const desistir = botao("Descartar", () => pedir("cancelar"), "leve", { hidden: true });
  receber = entregar;
  mostrarVoz = ({ estado, motivo }) => {
    const gravando = estado === "gravando";
    microfone.ariaPressed = String(gravando); microfone.textContent = gravando ? "Terminar" : "Ditar"; microfone.disabled = ["permissao", "transcrevendo"].includes(estado);
    desistir.hidden = !ESTADOS[estado]; aviso.textContent = motivo ?? ESTADOS[estado] ?? ""; aviso.classList.toggle("erro", !!motivo);
  };
  pedir("estado"); // a tela pode ter sido refeita no meio de uma gravação
  return [microfone, desistir, aviso];
}
