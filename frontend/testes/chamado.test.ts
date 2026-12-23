import { describe, expect, it } from "vitest";
import { Atencao, tirarChamado, Turno } from "../src/voz/chamado";

describe("chamada pelo nome", () => {
  it("tira o nome e deixa só a pergunta", () => {
    expect(tirarChamado("Cortana, que horas são?")).toBe("Que horas são?");
    expect(tirarChamado("Ei, Cortana! o que tenho amanhã?")).toBe("O que tenho amanhã?");
    expect(tirarChamado("Corta na, abre a agenda.")).toBe("Abre a agenda.");
    expect(tirarChamado("Cortona, bom dia.")).toBe("Bom dia.");
    expect(tirarChamado("Cortana.")).toBe("");
  });
  it("sem o nome no começo, foi engano", () => {
    for (const t of ["", "Amanhã tem aula de cálculo.", "Banana é bom.", "A cortina rasgou.", "Ele estava cortando a grama.", "Corta a banana na metade.", "Quarta-feira eu vou.", "um dois três quatro cinco seis sete Cortana"]) expect(tirarChamado(t)).toBeUndefined();
  });
  it("uma nota alta isolada não chama", () => {
    const a = new Atencao();
    expect([0.99, 0.1, 0.99, 0.99].map((n) => a.chamou(n))).toEqual([false, false, false, true]);
  });
  it("encerra depois da pergunta e desiste se ninguém falar", () => {
    const rodar = (falas: number[]) => { const t = new Turno(); return falas.map((f) => t.passo(f)).findIndex((r) => r !== "segue"); };
    const fala = Array(10).fill(0.9), quieto = Array(80).fill(0.01);
    expect(rodar([...quieto.slice(0, 20), ...fala, ...quieto])).toBe(20 + 10 + 14 - 1);
    expect(rodar([...fala, ...quieto.slice(0, 10), ...fala, ...quieto])).toBe(10 + 10 + 10 + 14 - 1); // pausa curta não corta
    const t = new Turno();
    expect(quieto.map((f) => t.passo(f)).indexOf("nada")).toBe(74);
  });
});
