import { describe, expect, it, test } from "vitest";
import { Atencao, tirarChamado, Turno, encerraConversa, pedeAvisos } from "../src/voz/chamado";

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
  it("duas notas altas seguidas são uma chamada forte; uma nota isolada, fraca", () => {
    const rodar = (...notas: number[]) => { const a = new Atencao(); return notas.map((n) => a.chamou(n)).filter(Boolean); };
    expect(rodar(0.35, 0.1, 0.99, 0.99, 0, 0, 0, 0)).toEqual(["forte"]);
    expect(rodar(0.35, 0.1, 0.1, 0.1, 0, 0)).toEqual(["fraca"]);
    expect(rodar(0.25, 0.25, 0.25, 0.25, 0.25)).toEqual([]);
    expect(tirarChamado("Cortina nova para a sala.", false)).toBeUndefined();
    expect(tirarChamado("Cortana, bom dia.", false)).toBe("Bom dia.");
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

test("chamado: 'Cortando' no começo é o nome mal ouvido; no meio, é a palavra", () => {
  expect(tirarChamado("Cortando, que horas são?")).toBe("Que horas são?");
  expect(tirarChamado("Ei, cortina, abre a agenda.")).toBe("Abre a agenda.");
  expect(tirarChamado("Eikortana, abre a agenda.")).toBe("Abre a agenda.");
  expect(tirarChamado("Eik Cortana me lembra da reunião.")).toBe("Me lembra da reunião.");
  expect(tirarChamado("Estou cortando a grama.")).toBeUndefined();
  expect(tirarChamado("Fecha a cortina, por favor.")).toBeUndefined();
});

test("conversa contínua: despedida encerra, pergunta segue", () => {
  for (const t of ["Obrigado.", "Só isso, obrigada!", "Não, obrigado", "Tchau, Cortana.", "Nada não.", "Valeu!"]) expect(encerraConversa(t), t).toBe(true);
  for (const t of ["E amanhã?", "Não tenho nada amanhã?", "Só isso que eu tenho hoje?", "Obrigado por lembrar, conclua a tarefa.", "Sim."]) expect(encerraConversa(t), t).toBe(false);
});

test("avisos: pedir em voz alta, e frases curtas só com o sinal aceso", () => {
  for (const t of ["O que foi?", "Pode falar.", "O que você quer me dizer?", "O que é que você quer me contar?", "Quais são os avisos?"]) expect(pedeAvisos(t, true), t).toBe(true);
  expect(pedeAvisos("Leia meus avisos", false)).toBe(true);
  for (const t of ["O que foi?", "Pode falar."]) expect(pedeAvisos(t, false), t).toBe(false);
  expect(pedeAvisos("O que você tem na agenda de amanhã?", true)).toBe(false);
});

test("sequência: espera mais e não descarta o começo da fala", () => {
  const so = (n: number) => { const t = new Turno(true); let i = 0; while (t.passo(0) === "segue") i++; return i >= n; };
  expect(so(99)).toBe(true);
  const t = new Turno(true);
  for (const v of [1, 1, 1]) expect(t.passo(v)).toBe("segue");
  let fim = ""; for (let i = 0; i < 14; i++) fim = t.passo(0);
  expect(fim).toBe("fim");
});
