// O calendário da aba Semana: ontem, hoje e os cinco dias seguintes, com as fichas do Registro resumidas. Um clique amplia a ficha.
import { $, abrir, api, atualizar, botao, diaCurto, fechar, h, ir, ler, maiuscula, recado, somar } from "./base.js";
import { foto, miniatura } from "./fotos.js";
import { verNoRegistro } from "./registro.js";

const SITUACAO = { amarela: "Falta confirmar", laranja: "O dia passou, falta confirmar", vermelha: "Falta cadastrar", verde: "Confirmada" };

/** partes: monta ingredientes, modo de preparo e o resto de uma receita; fica em app.js. */
export async function calendario(partes) {
  const { hoje, dias } = await ler("calendario");
  const nomeDoDia = (d) => d === hoje ? "Hoje" : d === somar(hoje, -1) ? "Ontem" : maiuscula(diaCurto(d, { weekday: "long" }).replace("-feira", ""));
  const situacao = (f) => f.id ? SITUACAO[f.cor] : "Já conta"; // anotado sem ficha
  const cartao = (f) => {
    const fotos = f.itens.filter((i) => i.foto);
    const b = botao([h("span", { className: "fraco pequeno" }, maiuscula(f.refeicao)), fotos.length > 0 && h("span", { className: "fotos" }, fotos.slice(0, 3).map(miniatura)), h("span", { className: "titulo" }, f.nome), f.comprar?.length > 0 && h("span", { className: "aviso pequeno" }, `Falta comprar ${f.comprar.length}`)],
      () => ampliar(f, b), `resumo ${f.cor}`, { ariaLabel: `${maiuscula(f.refeicao)}: ${f.nome}. ${situacao(f)}. Ampliar` });
    return h("li", {}, b);
  };
  return h("div", { className: "calendario", tabIndex: 0, role: "group", ariaLabel: "Ontem, hoje e os próximos cinco dias" }, dias.map((d) => h("section", { className: d.data === hoje ? "hoje" : "" },
    h("h3", {}, botao([nomeDoDia(d.data), h("span", { className: "fraco pequeno" }, diaCurto(d.data, { day: "numeric", month: "numeric" }))], () => verNoRegistro(d.data), "nome", { title: "Abrir este dia no Registro" })),
    d.fichas.length ? h("ul", {}, d.fichas.map(cartao)) : h("p", { className: "fraco pequeno" }, "Sem fichas"))));

  async function ampliar(f, de) {
    const receitas = await Promise.all(f.itens.map((i) => i.codigo?.startsWith("receita:") ? ler(`receitas/${i.codigo.slice(8)}`).catch(() => null) : null));
    const varios = f.itens.length > 1, cedo = f.data > hoje, espera = ["amarela", "laranja"].includes(f.cor);
    const item = (i, r) => h("section", { className: "ampliado" }, varios && h("h3", {}, i.nome), h("p", { className: "fraco" }, i.quanto),
      r ? partes({ ...r, codigo: i.codigo, foto: i.foto }) : i.foto && h("div", { className: "foto grande" }, foto(i)));
    const confirmar = async () => {
      await api("POST", `fichas/${f.id}/aprovar`);
      fechar(); await atualizar();
      recado(`"${f.nome}" confirmada.`, false, async () => { await api("POST", `fichas/${f.id}/reabrir`); await atualizar(); });
    };
    abrir(h("h2", { tabIndex: -1, autofocus: true }, f.nome), h("p", { className: `estado ${f.cor}` }, h("span", { className: "selo" }, situacao(f)), `${maiuscula(f.refeicao)}, ${nomeDoDia(f.data).toLowerCase()}, ${diaCurto(f.data, { day: "numeric", month: "numeric" })}`),
      f.itens.map((i, k) => item(i, receitas[k])), f.comprar?.length > 0 && h("p", { className: "aviso" }, `Falta comprar: ${f.comprar.join(", ")}. `, botao("Ver Compras", () => { fechar(); ir("compras"); }, "leve")), espera && cedo && h("p", { className: "fraco pequeno" }, "Dá para confirmar quando o dia chegar."),
      h("div", { className: "acoes" }, espera && !cedo && f.pronta && botao("Confirmar", confirmar, "principal"), botao("Abrir no Registro", () => { fechar(); verNoRegistro(f.data); }), botao("Fechar", fechar)));
    crescer(de);
  }
}

/** A janela sai do tamanho e do lugar do cartão clicado. */
function crescer(de) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const janela = $("janela"), a = de.getBoundingClientRect(), b = janela.getBoundingClientRect();
  janela.animate([{ transformOrigin: "0 0", transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, opacity: .4 }, { transformOrigin: "0 0", transform: "none", opacity: 1 }],
    { duration: 260, easing: "cubic-bezier(.2, .8, .3, 1)" });
}
