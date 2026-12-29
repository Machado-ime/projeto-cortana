// O plano do dia, sem IA, com agenda, tarefas e projetos inventados.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { Aprovacoes } from "../aprovacoes.ts";
import { Dia } from "../dia.ts";
import { OpenProject } from "../openproject.ts";
import { ferramentasDoRoteiro, Roteiros, tituloDoPedido } from "../roteiro.ts";
import { criarMotor } from "../servidor.ts";

process.env.CORTANA_TAREFAS = `${mkdtempSync(`${tmpdir()}/roteiro-`)}/tarefas.json`;
writeFileSync(process.env.CORTANA_TAREFAS, JSON.stringify([{ numero: 3, descricao: "Relatório" }]));
Object.assign(process.env, { CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe" }); // nunca os dados de verdade
const HOJE = "2026-12-28", em = (h: number, m = 0, d = 28) => new Date(2026, 11, d, h, m);
const evento = (dia: string, inicio: string | null, fim: string | null, titulo: string, livre = !inicio) => ({ dia, inicio, fim, titulo, lugar: "", livre });
const AGENDA = [evento(HOJE, "10:00", "11:00", "Banca"), evento(HOJE, "15:00", "16:00", "Futebol na TV", true), evento(HOJE, "20:00", "21:00", "Judô"), evento(HOJE, null, null, "Recesso")];

const vencem = { texto: "Nada vence em 7 dias." };
async function ligar(agenda: () => unknown = () => AGENDA, agora = em(8)) {
  const pasta = `${mkdtempSync(`${tmpdir()}/roteiro-`)}/`, feitos: string[] = [];
  const rodar = (async (script: string, a: string[]) => { if (script.startsWith("agenda")) return JSON.stringify(agenda()); if (script.startsWith("vencimentos")) return vencem.texto; if (a[0] !== "listar") feitos.push(a.join(" ")); return "SEM PRAZO\n  [3] Relatório"; }) as never;
  const dia = new Dia(rodar);
  await dia.conferir(agora);
  return { r: new Roteiros(pasta, dia, rodar), dia, pasta, feitos, rodar };
}
const PASSO = { numero: 7, titulo: "Testar o motor", projeto: "Robô", tipo: "Tarefa", estado: "Novo", inicio: null, prazo: null, progresso: 0 };
const horas = (r: Roteiros, agora = em(8)) => r.ver(agora)[0].blocos.map((b) => `${b.de}-${b.ate} ${b.titulo}`);

test("encaixa em volta da agenda e do almoço, com a hora pedida respeitada", async () => {
  const { r } = await ligar();
  await r.propor({ dia: HOJE, foco: "Entregar", itens: [{ titulo: "Relatório", minutos: 120, tarefa: 3, passo: "Abrir o arquivo" }, { titulo: "Ler", minutos: 60 }, { titulo: "Compras", minutos: 30, hora: "17:00" }] }, em(8));
  // 2 h antes da banca, mas com a folga de 10 minutos o resto só cabe depois do almoço; o que está livre na agenda não bloqueia.
  assert.deepEqual(horas(r), ["08:00-10:00 Relatório", "10:00-11:00 Banca", "11:00-12:00 Ler", "15:00-16:00 Futebol na TV", "17:00-17:30 Compras", "20:00-21:00 Judô"]);
  const [v] = r.ver(em(8));
  assert.deepEqual([v.estado, v.blocos[0].tipo, v.blocos[1].tipo, v.avisos], ["proposta", "tarefa", "compromisso", ["Dia inteiro: Recesso"]]);
  assert.match(r.descrever(HOJE, em(8)), /^Foco: Entregar\n08:00 às 10:00: Relatório\. Começar por: Abrir o arquivo\n10:00 às 11:00: Banca \(agenda\)/);
});

test("o que não cabe é dito, e hora ocupada ou passada não é aceita", async () => {
  const { r } = await ligar();
  const p = await r.propor({ dia: HOJE, itens: [{ titulo: "Maratona", minutos: 300 }, { titulo: "Ligar", minutos: 30, hora: "10:30" }, { titulo: "Correr", minutos: 30, hora: "06:00" }, { titulo: "Ler", minutos: 30 }] }, em(8));
  assert.deepEqual(p.blocos.map((b) => `${b.de} ${b.titulo}`), ["08:00 Ler", "14:00 Maratona"]);
  assert.match(JSON.stringify(p.fora), /Ligar.*às 10:30 já há outra coisa.*Correr.*já passou/);
  await assert.rejects(r.propor({ dia: HOJE, itens: [{ titulo: "X", minutos: 30, tarefa: 99 }] }, em(8)), /Não existe tarefa/);
  await assert.rejects(r.propor({ dia: HOJE, itens: [{ titulo: "X", minutos: 60, hora: "20:30" }] }, em(8)), /Nada coube/);
});

test("aprovar, fazer, mover, tirar; a tarefa da lista acompanha", async () => {
  const { r, feitos, pasta, dia, rodar } = await ligar();
  await r.propor({ dia: HOJE, itens: [{ titulo: "Outro nome", minutos: 60, tarefa: 3 }, { titulo: "Ler", minutos: 30 }] }, em(8));
  const [a, b] = r.ver(em(8))[0].blocos.filter((x) => x.tipo !== "compromisso");
  await assert.rejects(r.agir(HOJE, "feito", { id: a.id }, em(8)), /Aprove o plano antes/);
  await r.agir(HOJE, "aprovar", {}, em(8));
  await r.agir(HOJE, "feito", { id: a.id }, em(9)); await r.agir(HOJE, "feito", { id: a.id }, em(9));
  assert.deepEqual(feitos, ["concluir 3"]); // clique repetido não age duas vezes
  await assert.rejects(r.agir(HOJE, "mover", { id: b.id, de: "19:45" }, em(9)), /já há outra coisa/);
  await assert.rejects(r.agir(HOJE, "mover", { id: b.id, de: "23:45" }, em(9)), /meia-noite/);
  await r.agir(HOJE, "mover", { id: b.id, de: "23:30" }, em(9));
  assert.equal(r.ver(em(9))[0].blocos.at(-1)!.ate, "24:00");
  // Um plano novo no meio do dia não apaga o que já foi feito, e tudo sobrevive a um reinício.
  await r.propor({ dia: HOJE, itens: [{ titulo: "Estudar", minutos: 60 }] }, em(14));
  assert.equal(r.ver(em(14))[0].substitui, true);
  await r.agir(HOJE, "aprovar", {}, em(14));
  const outro = new Roteiros(pasta, dia, rodar);
  assert.match(outro.emTexto(em(14)), /^Plano aprovado de hoje: 08:00-09:00 Relatório \(feito\); 14:00-15:00 Estudar\.$/);
  await outro.agir(HOJE, "tirar", { id: a.id }, em(14));
  assert.match(outro.placar(em(20)), /fez 0 de 1 itens planejados, em 1 dia\.\n\nFicaram:\n- seg 28\/12: Estudar/);
  await assert.rejects(outro.agir("2026-01-01", "aprovar"), /não existe mais/);
});

test("fazer hoje: entra no primeiro horário livre, uma vez só, sem passar pelo Claude", async () => {
  const { r } = await ligar();
  await r.lerProjetos({ abertas: async () => [PASSO] }, em(8));
  await r.incluir(HOJE, { minutos: 60, projeto: 7 }, em(8));
  await r.incluir(HOJE, { minutos: 30, tarefa: 3 }, em(8));
  // Com 10 minutos de folga entre um e outro, e sem plano pedido antes: já nasce aprovado.
  assert.deepEqual([horas(r).slice(0, 3), r.ver(em(8))[0].estado, r.ver(em(8))[0].blocos[0].projeto], [["08:00-09:00 Testar o motor", "09:10-09:40 Relatório", "10:00-11:00 Banca"], "aprovado", 7]);
  assert.equal(new Set(r.ver(em(8))[0].blocos.map((b) => b.id)).size, r.ver(em(8))[0].blocos.length);
  await assert.rejects(r.incluir(HOJE, { minutos: 60, tarefa: 3 }, em(8)), /já está no plano/);
  await assert.rejects(r.incluir(HOJE, { minutos: 60, projeto: 99 }, em(8)), /Não achei/);
  await assert.rejects(r.incluir("2026-12-30", { minutos: 60, projeto: 7 }, em(8)), /hoje e amanhã/);
  await assert.rejects(r.incluir(HOJE, { minutos: 300, tarefa: 3 }, em(21)), /já está|Não coube/);
  // Com uma proposta esperando, é nela que entra.
  await r.propor({ dia: "2026-12-29", itens: [{ titulo: "Ler", minutos: 60 }] }, em(8));
  await r.incluir("2026-12-29", { minutos: 60, projeto: 7 }, em(8));
  assert.deepEqual([r.ver(em(8))[1].estado, r.ver(em(8))[1].blocos.map((b) => b.de)], ["proposta", ["08:00", "09:10"]]);
});

test("a tarefa mudou na lista: o plano de hoje acompanha", async () => {
  const { r } = await ligar();
  await r.incluir(HOJE, { minutos: 30, tarefa: 3 }, em(8));
  await r.incluir("2026-12-29", { minutos: 30, tarefa: 3 }, em(8));
  const meus = () => r.ver(em(8)).map((x) => x.blocos.filter((b) => b.tarefa === 3).map((b) => `${b.titulo}${b.feito ? " feito" : ""}`));
  r.acompanhar(3, { titulo: "Relatório final" }, em(8));
  r.acompanhar(3, { feito: true }, em(8));
  assert.deepEqual(meus(), [["Relatório final feito"], ["Relatório final"]]);
  r.acompanhar(3, { feito: false }, em(8));
  r.acompanhar(3, { apagada: true }, em(8));
  assert.deepEqual(meus(), [[], []]);
});

test("compromisso novo por cima vira conflito, e sem agenda isso é dito", async () => {
  let agenda = AGENDA;
  const { r, dia } = await ligar(() => agenda);
  await r.propor({ dia: HOJE, itens: [{ titulo: "Ler", minutos: 60, passo: "Capítulo 2" }] }, em(8));
  await r.agir(HOJE, "aprovar", {}, em(8));
  assert.equal(r.ver(em(8))[0].blocos[0].conflito, undefined);
  assert.deepEqual(dia.resumo(em(8, 1), r.aFazer(em(8, 1))), { lido: true, atual: { titulo: "Ler", ate: em(9).getTime() }, proximo: { titulo: "Banca", de: em(10).getTime() } });
  assert.deepEqual([r.comecando(em(7, 59)).length, r.comecando(em(8, 1))[0].texto, r.comecando(em(8, 1))[0].ate, r.comecando(em(8, 5)).length], [0, "Agora, até 09:00: Ler. Comece por: Capítulo 2", em(9).getTime(), 0]);
  agenda = [...AGENDA, evento(HOJE, "08:30", "09:30", "Reunião")];
  await dia.conferir(em(8, 10));
  assert.equal(r.ver(em(8, 10))[0].blocos[0].conflito, true);
  assert.match(r.ver(em(12))[0].avisos[0], /agenda não foi lida/);
});

test("a proposta sem resposta anda com o relógio, menos a hora que ele escolheu", async () => {
  const { r } = await ligar();
  await r.propor({ dia: HOJE, itens: [{ titulo: "Relatório", minutos: 60, tarefa: 3, passo: "Abrir" }, { titulo: "Ler", minutos: 30 }, { titulo: "Compras", minutos: 30, hora: "17:00" }] }, em(8));
  assert.equal(r.renovar(em(8, 5)), false); // ainda dá para começar
  assert.equal(r.renovar(em(8, 20)), true);
  assert.deepEqual(horas(r, em(8, 20)).filter((h) => /Rel|Ler|Comp/.test(h)), ["08:20-09:20 Relatório", "09:30-10:00 Ler", "17:00-17:30 Compras"]);
  assert.deepEqual([r.renovar(em(8, 21)), r.ver(em(8, 21))[0].blocos[0].passo, r.ver(em(8, 21))[0].blocos[0].tarefa], [false, "Abrir", 3]);
  assert.equal(r.renovar(em(8, 50)), false); // sem a agenda na mão, não mexe
});

test("no fim do dia, o que não cabe mais sai da proposta, e a proposta vazia some", async () => {
  const { r, dia } = await ligar();
  await r.propor({ dia: HOJE, itens: [{ titulo: "Estudar", minutos: 90 }, { titulo: "Ler", minutos: 30 }] }, em(8));
  await dia.conferir(em(18, 40));
  r.renovar(em(18, 40));
  assert.deepEqual([horas(r, em(18, 40)).slice(-2), r.ver(em(18, 40))[0].fora], [["18:40-19:10 Ler", "20:00-21:00 Judô"], [{ titulo: "Estudar", motivo: "precisa de 1 h 30 min; o maior espaço livre é de 1 h 20 min" }]]);
  await dia.conferir(em(21, 45));
  assert.deepEqual([r.renovar(em(21, 45)), r.ver(em(21, 45))], [true, []]);
});

test("reajustar: só o que passou ou bateu com a agenda muda, e o que não cabe fica à vista", async () => {
  let agenda = AGENDA;
  const { r, dia } = await ligar(() => agenda);
  await r.propor({ dia: HOJE, itens: [{ titulo: "Relatório", minutos: 60 }, { titulo: "Ler", minutos: 60, hora: "14:00" }, { titulo: "Treinar", minutos: 60, hora: "17:00" }] }, em(8));
  await assert.rejects(r.agir(HOJE, "reajustar", {}, em(8)), /Responda à proposta/);
  await r.agir(HOJE, "aprovar", {}, em(8));
  agenda = [...AGENDA, evento(HOJE, "14:30", "15:30", "Reunião")];
  await dia.conferir(em(11), true);
  assert.deepEqual(r.passou(em(11)), ["Relatório"]);
  await r.agir(HOJE, "reajustar", {}, em(11));
  assert.deepEqual(horas(r, em(11)).filter((h) => /Rel|Ler|Tre/.test(h)), ["11:00-12:00 Relatório", "15:30-16:30 Ler", "17:00-18:00 Treinar"]);
  assert.deepEqual(r.passou(em(11)), []);
  await dia.conferir(em(21, 30), true);
  await assert.rejects(r.agir(HOJE, "reajustar", {}, em(21, 30)), /Leve para amanhã/);
  assert.equal(r.passou(em(21, 30)).length, 3);
});

test("levar: vai para amanhã uma vez só, sai de hoje, e o que ficou de ontem ainda aparece", async () => {
  const { r, feitos, dia } = await ligar();
  await r.propor({ dia: HOJE, itens: [{ titulo: "Relatório", minutos: 60, tarefa: 3, passo: "Abrir" }, { titulo: "Ler", minutos: 30 }, { titulo: "Correr", minutos: 30 }] }, em(8));
  const [a, b, c] = r.ver(em(8))[0].blocos.filter((x) => x.tipo !== "compromisso"), AMANHA = "2026-12-29", DEPOIS = "2026-12-30";
  await assert.rejects(r.agir(HOJE, "levar", { id: a.id, para: AMANHA }, em(8)), /Aprove/);
  await r.agir(HOJE, "aprovar", {}, em(8));
  for (const para of [HOJE, DEPOIS, undefined]) await assert.rejects(r.agir(HOJE, "levar", { id: a.id, para }, em(21)), /hoje ou amanhã/);
  await r.agir(HOJE, "levar", { id: a.id, para: AMANHA }, em(21));
  const [hoje, amanha] = r.ver(em(21));
  assert.deepEqual([hoje.blocos.find((x) => x.id === a.id)?.levado, amanha.blocos.map((x) => `${x.de}-${x.ate} ${x.titulo} ${x.passo} ${x.tarefa}`)], [true, ["08:00-09:00 Relatório Abrir 3"]]);
  assert.match(await r.dados(AMANHA, em(21)), /FICOU DO PLANO DE seg 28\/12\/2026 ==\n- Ler\n- Correr\n\n[\s\S]*08:00 às 09:00: Relatório\. Começar por: Abrir \(adiado 1 vez\)/);
  assert.deepEqual([r.passou(em(21)), /Relatório/.test(r.emTexto(em(21))), feitos], [["Ler", "Correr"], false, []]);
  assert.match(r.placar(em(21)), /fez 0 de 2/); // o levado conta no dia para onde foi
  // O dia seguinte começa com o que não foi resolvido, por último na lista.
  await dia.conferir(em(8, 0, 29), true);
  const manha = r.ver(em(8, 0, 29));
  assert.deepEqual(manha.map((x) => [x.dia, x.estado]), [[AMANHA, "aprovado"], [HOJE, "aprovado"]]);
  await r.agir(HOJE, "feito", { id: b.id }, em(8, 0, 29));
  await r.agir(HOJE, "levar", { id: c.id, para: AMANHA }, em(8, 0, 29));
  assert.deepEqual(r.ver(em(8, 0, 29)).map((x) => x.blocos.map((y) => y.titulo)), [["Relatório", "Correr"]]);
  // Só itens soltos não valem como um dia pensado: ela ainda pode propor.
  assert.match(await r.dados(AMANHA, em(8, 0, 29)), /aprovado, mas só com itens soltos/);
  assert.deepEqual(r.ver(em(8, 0, 29)).length, 1);
});

test("os dados trazem o que ficou, os projetos guardados e nada de refeição inventada", async () => {
  const { r } = await ligar();
  assert.match(await r.dados(HOJE, em(8)), /\[3\] Relatório\n\n== PROJETOS \(OpenProject\) ==\nAinda não foram lidos/);
  vencem.texto = "[1] Luz (seg 28/12/2026, mensal): vence hoje";
  let leituras = 0;
  const op = { abertas: async () => { leituras++; return [PASSO]; } };
  await r.lerProjetos(op, em(8)); await r.lerProjetos(op, em(8, 5));
  assert.equal(leituras, 1);
  await r.lerProjetos({ ...op, mudouEm: em(8, 4).getTime() }, em(8, 5)); // mudou pela conversa: não espera
  await r.lerProjetos({ ...op, mudouEm: em(8, 4).getTime() }, em(8, 6));
  await r.lerProjetos(op, em(8, 7), true); // vai ser desligado
  assert.equal(leituras, 3);
  assert.equal(r.proximosPassos(em(8, 7)), "### Próximo passo de cada projeto\n\n- Robô: Testar o motor\n\nComo estavam no OpenProject em seg 28/12/2026.");
  await r.propor({ dia: HOJE, itens: [{ titulo: "Ler", minutos: 60 }] }, em(8));
  await r.agir(HOJE, "aprovar", {}, em(8));
  const texto = await r.dados("2026-12-29", em(8));
  assert.match(texto, /PLANO DE ter 29\/12\/2026[\s\S]*Nenhum compromisso[\s\S]*08:00-23:00 \(15 h\)[\s\S]*\[3\] Relatório[\s\S]*VENCIMENTOS EM 7 DIAS ==\n\[1\] Luz[\s\S]*#7 Testar o motor \(Tarefa, Novo, sem prazo, projeto Robô\)[\s\S]*FICOU DO PLANO DE seg 28\/12\/2026 ==\n- Ler[\s\S]*não proponha pratos/);
});

test("pela conversa: aprovar grava, negar descarta, corrigir ou não responder deixa a proposta esperando", async () => {
  const { r } = await ligar(undefined, new Date());
  const responder = async (acao: any) => ({ content: [{ type: "text" as const, text: await acao() }] });
  const estados: string[] = [];
  for (const resposta of ["corrigir: mais tarde", "negado", "aprovado", undefined] as const) {
    const a: Aprovacoes = new Aprovacoes(() => { for (const p of a.lista()) queueMicrotask(() => a.encerrar(p.id, resposta!)); });
    a.semUsuario = !resposta;
    const montar = ferramentasDoRoteiro(r, a, () => {})(responder as never)[1];
    const saida = (await montar.handler({ dia: "amanha", itens: [{ titulo: "Ler", minutos: 30 }] } as never, {})).content[0] as { text: string };
    estados.push(`${saida.text.split(/[:,.]/)[0]} | ${r.ver()[0]?.estado}`);
  }
  assert.deepEqual(estados, ["NADA FOI ALTERADO | proposta", "NADA FOI ALTERADO | undefined", "PLANO APROVADO | aprovado", "PROPOSTA GUARDADA | proposta"]);
});

test("no motor: a proposta chega à tela, e o clique aprova pela pergunta aberta ou direto", async () => {
  const m = criarMotor({ portas: [5192], dados: `${mkdtempSync(`${tmpdir()}/roteiro-`)}/`, motor: (() => { throw new Error("não deveria chamar o Claude"); }) as never, transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }) });
  await m.ligar();
  try {
    const amanha = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA");
    const clicar = (dados: unknown) => fetch("http://localhost:5192/motor/roteiro", { method: "POST", headers: { origin: "http://localhost:5192", "content-type": "application/json" }, body: JSON.stringify(dados) }).then((r) => r.status);
    await m.roteiros.propor({ dia: amanha, itens: [{ titulo: "Ler", minutos: 30 }, { titulo: "Lavar", minutos: 30 }] });
    const [{ estado, blocos }] = m.estado().roteiros;
    assert.deepEqual([estado, blocos.map((b) => b.titulo)], ["proposta", ["Ler", "Lavar"]]);
    assert.deepEqual([await clicar({ dia: amanha, acao: "apagar" }), await clicar({ dia: "2020-01-01", acao: "aprovar" }), await clicar({ dia: "__proto__", acao: "aprovar" })], [400, 409, 409]);
    assert.equal(await clicar({ dia: amanha, acao: "tirar", id: blocos[1].id }), 200);
    const pergunta = m.aprovacoes.pedir(tituloDoPedido(amanha), "plano");
    assert.deepEqual([await clicar({ dia: amanha, acao: "aprovar" }), await pergunta, m.estado().roteiros[0].estado], [200, "aprovado", "proposta"]); // quem perguntou é que grava
    assert.deepEqual([await clicar({ dia: amanha, acao: "aprovar" }), m.estado().roteiros[0].estado, m.estado().roteiros[0].blocos.length], [200, "aprovado", 1]);
  } finally { m.desligar(); }
});
