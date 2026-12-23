import { describe, expect, it } from "vitest";
import { conversaVazia, ultimaFalhou, type Conversa } from "../src/motor/conversa";
import { linhaDoDia, novidades, renovacao } from "../src/motor/novidades";

const c = (e: Partial<Conversa> = {}): Conversa => ({ ...conversaVazia, carregada: true, ...e });
const aviso = { id: "compromisso-1", tipo: "compromisso" as const, texto: "Daqui a 15 min: Banca", hora: 1 };
const em = (h: number, m = 0, dia = 23) => new Date(2026, 11, dia, h, m);

describe("novidades para quem está em outra janela", () => {
  it("avisa uma vez, e o que já estava na tela ao abrir não conta", () => {
    expect(novidades(conversaVazia, c({ avisos: [aviso] }))).toEqual([]);
    expect(novidades(c(), c({ avisos: [aviso] }))).toEqual([{ id: "compromisso-1", titulo: "Cortana", texto: "Daqui a 15 min: Banca" }]);
    expect(novidades(c({ avisos: [aviso] }), c({ avisos: [aviso] }))).toEqual([]);
    expect(novidades(c(), c({ avisos: [{ ...aviso, tipo: "email" }] }))).toEqual([]);
  });
  it("não mostra o conteúdo da resposta nem o detalhe do pedido", () => {
    const pedido = { id: "p1", titulo: "Adicionar tarefa", detalhe: "consulta médica", expira: 1 };
    const texto = JSON.stringify([
      ...novidades(c({ execucao: { id: "r1", texto: "segredo", atividade: "" } }), c({ mensagens: [{ id: "m", de: "cortana", texto: "segredo", hora: 1 }] })),
      ...novidades(c(), c({ pedidos: [pedido] }))]);
    expect(texto).toMatch(/resposta está pronta.*Adicionar tarefa/);
    expect(texto).not.toMatch(/segredo|consulta/);
  });
  it("conta quando a resposta falha", () => {
    expect(novidades(c({ execucao: { id: "r1", texto: "", atividade: "" } }), c({ mensagens: [{ id: "m", de: "aviso", texto: "x", hora: 1 }] }))[0].texto).toMatch(/não terminou/);
    expect(ultimaFalhou([{ id: "compromisso-1", de: "aviso", texto: "", hora: 1 }, { id: "plano-semana-1", de: "aviso", texto: "", hora: 1 }])).toBe(false);
  });
});

describe("linha do dia", () => {
  it("diz o que acontece agora, o próximo e quanto falta", () => {
    const proximo = { titulo: "Judô", de: em(20).getTime() };
    expect(linhaDoDia({ lido: true, proximo }, em(18, 25))).toBe("Próximo: Judô, às 20:00, em 1 h 35 min");
    expect(linhaDoDia({ lido: true, atual: { titulo: "Banca", ate: em(19).getTime() }, proximo }, em(18, 25))).toBe("Agora: Banca, até 19:00");
    expect(linhaDoDia({ lido: true, proximo }, em(23, 50, 22))).toBe("Próximo: Judô, amanhã, às 20:00");
    expect(linhaDoDia({ lido: true, proximo }, em(9, 0, 20))).toMatch(/^Próximo: Judô, qua\.?, 23\/12, às 20:00$/);
  });
  it("sem leitura, não parece dia livre", () => {
    expect(linhaDoDia({ lido: false }, em(9))).toBe("Agenda ainda não lida");
    expect(linhaDoDia({ lido: true }, em(9))).toBe("Sem compromissos nos próximos 7 dias");
    expect(linhaDoDia(undefined, em(9))).toBe("");
  });
  it("diz quando o plano renova", () => {
    expect(renovacao(em(21, 30).getTime(), em(18))).toBe("Renova às 21:30");
    expect(renovacao(em(22, 0, 25).getTime(), em(18))).toMatch(/^Renova sex\.?, 25\/12, às 22:00$/);
  });
});
