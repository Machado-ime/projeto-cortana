// As fotos dos alimentos: mostrar, escolher no aparelho e reduzir antes de enviar.
import { api, atualizar, botao, h, recado } from "./base.js";

const rota = (codigo) => "fotos/" + encodeURIComponent(codigo);
const vazia = () => h("p", { className: "sem-foto" }, "Sem foto ainda");
export const foto = (a) => a?.foto ? h("img", { src: `api/${rota(a.codigo)}?v=${encodeURIComponent(a.foto)}`, alt: a.foto_alt ?? "", loading: "lazy" }) : vazia();

/** A foto pequena ao lado do nome. Só enfeita: quem não tem foto fica só com o nome. */
export const miniatura = (a) => a?.foto && h("span", { className: "miniatura" }, foto({ ...a, foto_alt: "" }));

/** Campo de foto de um formulário. guardar(codigo) envia o que mudou, depois que o alimento já foi salvo. */
export function campoFoto(a) {
  const quadro = h("div", { className: "foto" }, foto(a)), LADO = 1000;
  let nova; // undefined: não mexeu; null: tirou; senão, a imagem
  const escolher = h("input", { type: "file", accept: "image/*", ariaLabel: "Escolher foto", onchange: async () => {
    const arquivo = escolher.files[0];
    if (!arquivo) return;
    try {
      const b = await createImageBitmap(arquivo), escala = Math.min(1, LADO / Math.max(b.width, b.height));
      const tela = h("canvas", { width: Math.round(b.width * escala), height: Math.round(b.height * escala) }), c = tela.getContext("2d");
      c.fillStyle = "#fff"; c.fillRect(0, 0, tela.width, tela.height); // PNG transparente
      c.drawImage(b, 0, 0, tela.width, tela.height);
      nova = await new Promise((r) => tela.toBlob(r, "image/jpeg", 0.8));
      quadro.replaceChildren(tela); tirar.hidden = false;
    } catch { escolher.value = ""; recado("Não consegui abrir essa foto. Use uma em JPG ou PNG.", true); }
  } });
  const tirar = botao("Tirar foto", () => { nova = null; escolher.value = ""; quadro.replaceChildren(vazia()); tirar.hidden = true; }, "leve");
  tirar.hidden = !a?.foto;
  return {
    no: h("div", { className: "com-foto" }, quadro, h("div", { className: "campo" }, h("label", {}, "Foto (opcional)", escolher), h("div", {}, tirar))),
    async guardar(codigo) {
      if (nova === undefined || nova === null && !a?.foto) return;
      try { await api(nova ? "PUT" : "DELETE", rota(codigo), nova); } catch (e) { atualizar(); throw new Error(`Salvei, mas sem a foto: ${e.message}`); }
    },
  };
}
