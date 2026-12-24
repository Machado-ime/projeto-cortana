import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Texto } from "../src/componentes/Texto";

const html = (texto: string) => renderToStaticMarkup(<Texto>{texto}</Texto>);

describe("texto da resposta", () => {
  it("mostra negrito, itálico, código e links", () => {
    expect(html("**forte** e *leve* com `cod`")).toBe("<p><strong>forte</strong> e <em>leve</em> com <code>cod</code></p>");
    expect(html("**com *itálico* dentro**")).toBe("<p><strong>com <em>itálico</em> dentro</strong></p>");
    expect(html("[site](https://a.br/x) https://b.br/y")).toMatch(/<a href="https:\/\/a.br\/x".*>site<\/a> <a href="https:\/\/b.br\/y"/);
  });
  it("não confunde conta, nome com traço baixo ou asterisco solto com itálico", () => {
    for (const t of ["2 * 3 * 4", "2*3*4", "arquivo_de_teste_1", "nota * no rodapé", "a_b e c_d"]) expect(html(t), t).toBe(`<p>${t}</p>`);
  });
  it("mostra listas dentro de listas", () => {
    expect(html("- a\n  - a1\n  - a2\n- b")).toBe("<ul><li>a<ul><li>a1</li><li>a2</li></ul></li><li>b</li></ul>");
    expect(html("3. x\n   - y\n4. z")).toBe('<ol start="3"><li>x<ul><li>y</li></ul></li><li>z</li></ol>');
    expect(html("- a\n1. b")).toBe('<ul><li>a</li></ul><ol start="1"><li>b</li></ol>');
    expect(html("  - recuada\n- menos")).toBe("<ul><li>recuada</li></ul><ul><li>menos</li></ul>");
  });
  it("mostra tabelas, mesmo com linha incompleta", () => {
    expect(html("Veja:\n| Dia | O quê |\n|---|:--|\n| 24 | **Ceia** |\n| 25 |\nFim")).toBe(
      '<p>Veja:</p><div class="tabela" tabindex="0"><table><thead><tr><th>Dia</th><th>O quê</th></tr></thead><tbody><tr><td>24</td><td><strong>Ceia</strong></td></tr><tr><td>25</td><td></td></tr></tbody></table></div><p>Fim</p>');
    expect(html("| só uma linha |")).toBe("<p>| só uma linha |</p>");
  });
  it("mostra título, risco e bloco de código", () => {
    expect(html("## Oi\n---\n```\n<b>\n```")).toMatch(/^<p class="titulo">Oi<\/p><hr\/><div class="codigo"><pre><code>&lt;b&gt;<\/code><\/pre>.*aria-label="Copiar"/);
  });
  it("nunca interpreta HTML nem endereço estranho", () => {
    expect(html('<img src=x onerror="a()">')).toBe("<p>&lt;img src=x onerror=&quot;a()&quot;&gt;</p>");
    expect(html("[x](javascript:a)")).toBe("<p>[x](javascript:a)</p>");
  });
  it("não trava com um texto malicioso", () => {
    const inicio = Date.now();
    for (const t of ["*".repeat(20_000), "_a".repeat(10_000), `|${"-|".repeat(10_000)}`, "**a".repeat(7_000), `${"- ".repeat(9_000)}x`, `- a${" ".repeat(20_000)}b`]) html(t);
    expect(Date.now() - inicio).toBeLessThan(2_000);
  });
});
