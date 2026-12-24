import { describe, expect, it } from "vitest";
import { agoraEDepois, duracao, lerFrase, maisDias, montarDia, nomeDoDia, podeMarcar, porProjeto, sobras, type Bloco, type DiaNaTela, type Passo, type Roteiro, type Tarefa } from "../src/motor/tarefas";

const HOJE = "2026-12-23"; // quarta
const tarefa = (numero: number, mais: Partial<Tarefa> = {}): Tarefa => ({ numero, descricao: `T${numero}`, feita: false, prazo: null, volta: null, lembrete: null, repete: null, dias: null, ultimas: [], ...mais });
const dados = (tarefas: DiaNaTela["tarefas"], compromissos: DiaNaTela["agenda"]["compromissos"] = []): DiaNaTela => ({ hoje: HOJE, agenda: { em: 1, compromissos }, tarefas });
const bloco = (id: string, de: string, ate: string, mais: Partial<Bloco> = {}): Bloco => ({ id, de, ate, titulo: id, tipo: "tarefa", ...mais });
const plano = (blocos: Bloco[], estado: Roteiro["estado"] = "aprovado"): Roteiro => ({ dia: HOJE, estado, blocos, fora: [], avisos: [] });
const numeros = (t: Tarefa[]) => t.map((x) => x.numero);

describe("o dia montado", () => {
  it("atrasada e de hoje na lista, com hora na linha do tempo, o resto em outras", () => {
    const d = montarDia(dados([tarefa(1, { prazo: HOJE }), tarefa(2, { prazo: "2026-12-20" }), tarefa(3, { prazo: HOJE, lembrete: `${HOJE}T15:00` }), tarefa(4), tarefa(5, { prazo: "2026-12-30" }), tarefa(6, { feita: true, prazo: "2026-12-30" })],
      [{ dia: HOJE, de: "14:00", ate: "16:00", titulo: "Aula" }, { dia: HOJE, de: "00:00", ate: "24:00", titulo: "Recesso", diaTodo: true, livre: true }, { dia: "2026-12-24", de: "09:00", ate: "10:00", titulo: "Amanhã" }]), [], HOJE);
    expect([numeros(d.lista), d.linha.map((m) => `${m.de} ${m.titulo}`), d.diaTodo, numeros(d.outras), [d.feitas, d.total]])
      .toEqual([[2, 1, 6], ["14:00 Aula", "15:00 T3"], ["Recesso"], [5, 4], [1, 4]]);
  });
  it("a feita fica no lugar em que estava", () => {
    expect(numeros(montarDia(dados([tarefa(1, { prazo: HOJE }), tarefa(2, { prazo: "2026-12-20", feita: true })]), [], HOJE).lista)).toEqual([2, 1]);
  });
  it("o que vence entra no dia dele; o que já venceu, em hoje", () => {
    const v = (numero: number, data: string, resolvido = false) => ({ numero, nome: `V${numero}`, data, repete: null, resolvido });
    const d = { ...dados([tarefa(1, { prazo: HOJE })]), vencimentos: [v(1, "2026-12-20"), v(2, HOJE, true), v(3, "2026-12-25")] };
    const em = (dia: string) => { const m = montarDia(d, [], dia); return [m.vencem.map((x) => x.numero), m.feitas, m.total]; };
    expect([em(HOJE), em("2026-12-24"), em("2026-12-25")]).toEqual([[[1, 2], 1, 3], [[], 0, 0], [[3], 0, 1]]);
    expect(montarDia({ ...d, vencimentos: { falha: "danificado" } }, [], HOJE).vencem).toEqual([]);
    expect(montarDia(dados([]), [], HOJE).vencem).toEqual([]); // motor antigo, sem vencimentos
  });
  it("o lugar do compromisso sai do título", () => {
    const [a, b] = montarDia(dados([], [{ dia: HOJE, de: "08:00", ate: "09:00", titulo: "Aula [Sala 214]" }, { dia: HOJE, de: "10:00", ate: "11:00", titulo: "Prova [2] final" }]), [], HOJE).linha;
    expect([a.titulo, a.lugar, b.titulo, b.lugar]).toEqual(["Aula", "Sala 214", "Prova [2] final", undefined]);
  });
  it("tarefa com horário no plano aprovado não aparece duas vezes; na proposta, sim", () => {
    const lista = dados([tarefa(1, { prazo: HOJE }), tarefa(2, { prazo: HOJE })]), blocos = [bloco("a", "08:00", "09:00", { tarefa: 1, feito: true })];
    const aprovado = montarDia(lista, [plano(blocos)], HOJE);
    expect([numeros(aprovado.lista), aprovado.feitas, aprovado.total]).toEqual([[2], 1, 2]);
    const proposta = montarDia(lista, [plano(blocos, "proposta")], HOJE);
    expect([numeros(proposta.lista), proposta.feitas, proposta.total]).toEqual([[1, 2], 0, 2]); // o que ainda não foi aprovado não conta
  });
  it("a que se repete cai nos dias dela, e só a vez de agora pode ser marcada", () => {
    const seg_qua = tarefa(1, { prazo: HOJE, repete: "seg e qua", dias: [0, 2] }), feita = tarefa(2, { feita: true, prazo: HOJE, volta: "2026-12-25", repete: "sex", dias: [4] }), mes = tarefa(3, { prazo: "2026-12-26", repete: "todo mês, dia 26" });
    const em = (dia: string) => numeros(montarDia(dados([seg_qua, feita, mes]), [], dia).repetem);
    expect([em(HOJE), em("2026-12-24"), em("2026-12-25"), em("2026-12-26"), em("2026-12-28")]).toEqual([[1, 2], [], [2], [3], [1]]);
    expect([podeMarcar(seg_qua, HOJE, HOJE), podeMarcar(seg_qua, "2026-12-28", HOJE), podeMarcar(mes, "2026-12-26", HOJE), podeMarcar(feita, "2026-12-25", HOJE)]).toEqual([true, false, true, false]);
    expect(numeros(montarDia(dados([tarefa(9, { prazo: "2026-12-25", repete: "sex", dias: [4] })]), [], HOJE).outras)).toEqual([9]);
  });
  it("a rotina com hora entra na linha do tempo em todos os dias dela, mesmo já feita", () => {
    const ingles = tarefa(1, { feita: true, prazo: HOJE, volta: "2026-12-24", lembrete: "2026-12-24T18:30", repete: "todo dia", dias: [0, 1, 2, 3, 4, 5, 6] });
    const em = (dia: string) => { const d = montarDia(dados([ingles]), [], dia); return [d.linha.map((m) => `${m.de} ${m.titulo} ${m.feito}`), numeros(d.repetem)]; };
    expect(em(HOJE)).toEqual([["18:30 T1 true"], []]);
    expect(em("2026-12-27")[0]).toHaveLength(1);
  });
  it("sem lista lida, a agenda e o plano continuam", () => {
    const d = montarDia(dados({ falha: "danificada" }, [{ dia: HOJE, de: "14:00", ate: "16:00", titulo: "Aula" }]), [plano([bloco("a", "08:00", "09:00")])], HOJE);
    expect([d.linha.length, d.lista, d.total]).toEqual([2, [], 1]);
  });
  it("agora e depois pulam o que está feito ou livre", () => {
    const { linha } = montarDia(dados([], [{ dia: HOJE, de: "08:00", ate: "12:00", titulo: "TV", livre: true }, { dia: HOJE, de: "20:00", ate: "21:00", titulo: "Judô" }]), [plano([bloco("a", "08:00", "09:00", { feito: true }), bloco("b", "09:30", "10:30")])], HOJE);
    const em = (h: number, m = 0) => { const r = agoraEDepois(linha, h * 60 + m); return [r.agora?.titulo, r.depois?.titulo]; };
    expect([em(8, 30), em(10), em(12), em(20), em(21)]).toEqual([[undefined, "b"], ["b", "Judô"], [undefined, "Judô"], ["Judô", undefined], [undefined, undefined]]);
  });
  it("o que sobrou: de manhã, o do último plano; à noite, também o de hoje", () => {
    const ontem: Roteiro = { ...plano([bloco("Ler", "08:00", "09:00", { tipo: "outro" }), bloco("b", "09:00", "10:00", { tarefa: 1 }), bloco("c", "10:00", "11:00", { tarefa: 2 }), bloco("d", "11:00", "12:00", { tipo: "projeto", projeto: 7 }), bloco("e", "12:00", "13:00", { feito: true }), bloco("f", "13:00", "14:00", { levado: true }), bloco("g", "14:00", "15:00", { tarefa: 3 })]), dia: "2026-12-22" };
    const hoje = plano([bloco("h", "08:00", "09:00", { tarefa: 3 }), bloco("i", "21:00", "22:00", { tipo: "outro" }), bloco("j", "09:00", "10:00", { tarefa: 4, levado: true })]);
    // A 2 já foi feita, o passo 7 já foi fechado e a 3 já está no plano de hoje: não são mais sobras.
    const d = { ...dados([tarefa(1), tarefa(2, { feita: true, prazo: HOJE }), tarefa(3, { prazo: HOJE }), tarefa(4, { prazo: HOJE }), tarefa(5, { prazo: "2026-12-20" }), tarefa(6, { prazo: "2026-12-30" })]), projetos: { em: 1, tarefas: [] } };
    const em = (h: number) => { const s = sobras(d, [hoje, ontem], h * 60); return [s.para, s.itens.map((x) => x.titulo)]; };
    expect(em(9)).toEqual([HOJE, ["Ler", "b"]]);
    expect(em(20)).toEqual(["2026-12-24", ["h", "Ler", "b", "T5"]]);
    expect(sobras(d, [{ ...hoje, estado: "proposta" }], 20 * 60).itens.map((x) => x.titulo)).toEqual(["T5", "T3", "T4"]);
    const d2 = montarDia(d, [hoje], HOJE);
    expect([d2.linha.map((m) => m.titulo), numeros(d2.lista)]).toEqual([["h", "i"], [5, 2]]); // o levado some de hoje
  });
  it("dias e durações por extenso", () => {
    expect([maisDias("2026-12-31", 1), nomeDoDia("2026-12-22", HOJE), nomeDoDia(HOJE, HOJE), nomeDoDia("2026-12-24", HOJE), nomeDoDia("2026-12-25", HOJE), nomeDoDia("2027-01-02", HOJE)]).toEqual(["2027-01-01", "ontem", "hoje", "amanhã", "sex 25/12", "sáb 02/01/2027"]);
    expect([duracao(45), duracao(60), duracao(90), duracao(0)]).toEqual(["45 min", "1 h", "1 h 30 min", "0 min"]);
  });
});

describe("próximos passos", () => {
  const passo = (numero: number, projeto: string, mais: Partial<Passo> = {}): Passo => ({ numero, titulo: `P${numero}`, projeto, tipo: "Tarefa", estado: "Novo", inicio: null, prazo: null, progresso: 0, ...mais });
  it("o prazo perto vem antes, depois o que já começou; fase não é passo", () => {
    const r = porProjeto([passo(1, "Robô"), passo(2, "Robô", { progresso: 40 }), passo(3, "Robô", { prazo: "2026-12-26" }), passo(4, "Robô", { contem: true, prazo: "2026-12-24" }), passo(5, "Casa", { inicio: "2027-02-01" }), passo(6, "Casa", { estado: "Em execução" })], HOJE);
    expect(r.map((g) => [g.nome, g.passos.map((p) => p.numero), g.mais])).toEqual([["Robô", [3, 2], 1], ["Casa", [6, 5], 0]]);
  });
});

describe("o que você digita", () => {
  const agora = new Date(2026, 11, 23, 15, 0);
  const ler = (texto: string, aberto = HOJE) => { const f = lerFrase(texto, aberto, agora); return [f.descricao, f.dia, f.hora, f.repete].filter((x) => x !== undefined).join(" | "); };
  it("dia e hora no fim da frase", () => {
    for (const [frase, esperado] of [
      ["Comprar pão", `Comprar pão | ${HOJE}`],
      ["Dentista sexta 14h", "Dentista | 2026-12-25 | 14:00"],
      ["Dentista às 14:30 na sexta-feira", "Dentista | 2026-12-25 | 14:30"],
      ["Entregar o relatório até 10/01", "Entregar o relatório | 2027-01-10"],
      ["Pagar a conta dia 5", "Pagar a conta | 2027-01-05"],
      ["Ligar para a Ana amanhã ao meio-dia", "Ligar para a Ana | 2026-12-24 | 12:00"],
      ["Prova quarta", "Prova | 2026-12-30"], // hoje é quarta: vale a que vem
      ["Ligar 9h", "Ligar | 2026-12-24 | 09:00"], // já passou das 9h
      ["Ligar 16h", `Ligar | ${HOJE} | 16:00`],
      ["Viajar 02/01/2027", "Viajar | 2027-01-02"],
      ["Aula das 16h às 17h30", `Aula das 16h às 17h30 | ${HOJE} | 16:00`], // um período: avisa no começo
      ["Reunião sexta das 8 às 10h", "Reunião das 8 às 10h | 2026-12-25 | 08:00"],
      ["Prova 14:00 - 15:30 amanhã", "Prova 14:00 - 15:30 | 2026-12-24 | 14:00"],
      ["Plantão 22h-24h", `Plantão 22h-24h | ${HOJE} | 22:00`],
      ["Ler o capítulo 3 às 17h", `Ler o capítulo 3 | ${HOJE} | 17:00`],
    ]) expect(ler(frase), frase).toBe(esperado);
    expect(ler("Comprar pão", "2026-12-26")).toBe("Comprar pão | 2026-12-26");
  });
  it("o que se repete começa na primeira vez que cai", () => {
    for (const [frase, esperado] of [
      ["Estudar controle todo dia às 19h", `Estudar controle | ${HOJE} | 19:00 | todo dia`],
      ["Estudar todo dia 9h", "Estudar | 2026-12-24 | 09:00 | todo dia"],
      ["Treinar seg, qua e sex", `Treinar | ${HOJE} | seg, qua e sex`],
      ["Judô toda terça e quinta 20h", "Judô | 2026-12-24 | 20:00 | terca e quinta"],
      ["Lavar roupa todo sábado", "Lavar roupa | 2026-12-26 | sabado"],
      ["Revisar os e-mails dias úteis", `Revisar os e-mails | ${HOJE} | dias úteis`],
      ["Pagar o aluguel todo mês dia 5", "Pagar o aluguel | 2027-01-05 | todo mês"],
    ]) expect(ler(frase), frase).toBe(esperado);
  });
  it("não tira da tarefa o que faz parte dela", () => {
    for (const frase of ["Estudar para a prova de sexta", "Preparar a reunião das 14h", "Estudar 2h", "sexta", "Ler as páginas 30", "Comprar o jornal de domingo", "Rever 31/02", "Pôr 25:00", "Voltar das 15h às 14h", "Estudar de 2 a 3h"]) expect(ler(frase), frase).toBe(`${frase} | ${HOJE}`);
    expect(lerFrase("Dentista sexta 14h", HOJE, agora, ["hora"])).toEqual({ descricao: "Dentista sexta 14h", dia: HOJE, hora: undefined, repete: undefined, lido: [] });
  });
});
