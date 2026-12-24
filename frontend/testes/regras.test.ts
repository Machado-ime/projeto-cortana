import { describe, expect, it } from "vitest";
import { motivoDaRecusa } from "../src/motor/anexo";
import { abreAGoogleAgenda, avancar, comandoBarrado, conversaVazia, nomeDaAtividade, paraRepetir, semMarcas, semNumero, sobreOPedido, sugestoes, tituloDoDia, ultimaFalhou, type EstadoDoMotor, type Mensagem } from "../src/motor/conversa";
import { duracao, nomeDoModelo, nomeDoPrograma, tamanho, uso, velocidade } from "../src/motor/sistema";

const estado = (e: Partial<EstadoDoMotor> = {}): EstadoDoMotor => ({ mensagens: [], execucao: null, pedidos: [], avisos: [], modelo: "m", ...e });

describe("conversa", () => {
  it("só deixa passar os comandos das Skills", () => {
    for (const livre of ["oi", "e/ou", "/google_calendar Tenho algo amanhã?", " /google-calendar-daily-brief", "/tarefas\nlistar", "/noticias", "/pesquisa_com_fontes x"]) {
      expect(comandoBarrado(livre), livre).toBe(false);
    }
    for (const barrado of ["/", "/reset", "/new", "/exec ask=off", "/google_calendarx", "/tarefas:x", "/ google_calendar"]) {
      expect(comandoBarrado(barrado), barrado).toBe(true);
    }
  });
  it("troca a mensagem a caminho pela gravada, sem duplicar", () => {
    let c = avancar(conversaVazia, { tipo: "enviar", chave: "a1", texto: "oi", hora: 1 });
    expect(c.pendentes).toHaveLength(1);
    c = avancar(c, { tipo: "estado", estado: estado({ mensagens: [{ id: "a1", de: "voce", texto: "oi", hora: 1 }] }) });
    expect([c.pendentes.length, c.mensagens.length]).toEqual([0, 1]);
    expect(avancar(c, { tipo: "enviar", chave: "a1", texto: "oi", hora: 1 }).pendentes).toHaveLength(0);
  });
  it("mantém a mensagem que falhou até tentar de novo ou descartar", () => {
    let c = avancar(conversaVazia, { tipo: "enviar", chave: "a1", texto: "oi", hora: 1 });
    c = avancar(c, { tipo: "envio-falhou", chave: "a1", erro: "sem rede" });
    c = avancar(c, { tipo: "estado", estado: estado() });
    expect(c.pendentes[0].erro).toBe("sem rede");
    expect(avancar(c, { tipo: "enviar", chave: "a1", texto: "oi", hora: 2 }).pendentes).toEqual([{ chave: "a1", texto: "oi", hora: 2, espera: true }]);
    expect(avancar(c, { tipo: "descartar", chave: "a1" }).pendentes).toEqual([]);
  });
  it("espera a vez na fila, sai, e volta para a fila quando a rede falha", () => {
    const fila = (x: typeof c) => x.pendentes.map((p) => [p.chave, !!p.espera, p.vezes ?? 0, p.erro]);
    let c = avancar(avancar(conversaVazia, { tipo: "enviar", chave: "a1", texto: "oi", hora: 1 }), { tipo: "enviar", chave: "a2", texto: "e aí", hora: 2 });
    c = avancar(c, { tipo: "saiu", chave: "a1" });
    expect(fila(c)).toEqual([["a1", false, 0, undefined], ["a2", true, 0, undefined]]);
    c = avancar(c, { tipo: "envio-falhou", chave: "a1", erro: "sem rede", espera: true });
    expect(fila(c)).toEqual([["a1", true, 1, undefined], ["a2", true, 0, undefined]]); // continua na frente
    c = avancar(avancar(c, { tipo: "saiu", chave: "a1" }), { tipo: "envio-falhou", chave: "a1", erro: "recusada" });
    expect(fila(c)[0]).toEqual(["a1", false, 1, "recusada"]);
  });
  it("recebe só as mensagens novas, e as que já tem continuam sendo as mesmas", () => {
    const m = (id: string): Mensagem => ({ id, de: "cortana", texto: id, hora: 1 });
    const cheia = avancar(conversaVazia, { tipo: "estado", estado: estado({ mensagens: ["a", "b", "c"].map(m) }) });
    const depois = avancar(cheia, { tipo: "estado", estado: estado({ manter: [1, 2], mensagens: [m("d")] }) }); // a "a" saiu da janela, e a "c" foi trocada
    expect(depois.mensagens.map((x) => x.id)).toEqual(["b", "d"]);
    expect(depois.mensagens[0]).toBe(cheia.mensagens[1]);
    expect(avancar(cheia, { tipo: "estado", estado: estado({ manter: [0, 0] }) }).mensagens).toEqual([]); // conversa nova
    expect("manter" in depois).toBe(false);
  });
  it("copia sem as marcas, e separa os dias pelo nome", () => {
    expect(semMarcas("## Hoje\n\n- **Aula** às 8h\n- [site](https://a.br/x)\n```js\nlet a = 1;\n```\n`fim` 2 ** 3")).toBe("Hoje\n\n- Aula às 8h\n- site (https://a.br/x)\nlet a = 1;\nfim 2 ** 3");
    const dia = (a: number, m: number, d: number) => tituloDoDia(new Date(a, m - 1, d, 23, 50).getTime(), new Date(2027, 0, 1, 0, 5));
    expect([dia(2027, 1, 1), dia(2026, 12, 31), dia(2026, 12, 29)]).toEqual(["Hoje", "Ontem", "Terça-feira, 29 de dezembro de 2026"]);
    expect(tituloDoDia(new Date(2026, 11, 21).getTime(), new Date(2026, 11, 24))).toBe("Segunda-feira, 21 de dezembro");
  });
  it("à noite, sugere o dia de amanhã", () => {
    const nomes = (h: number) => sugestoes(new Date(2026, 11, 24, h)).slice(0, 2).map((s) => s.texto);
    expect([nomes(10), nomes(20)]).toEqual([["O que eu tenho hoje?", "Me organiza"], ["O que eu tenho amanhã?", "Me organiza para amanhã"]]);
  });
  it("com um pedido aberto, entende o sim, o não e a correção", () => {
    for (const sim of ["sim", "Pode!", "ok", "isso mesmo", "Beleza."]) expect(sobreOPedido(sim), sim).toBe("sim");
    for (const nao of ["não", "Nao", "cancela", "deixa pra lá"]) expect(sobreOPedido(nao), nao).toBe("nao");
    for (const outra of ["é para sexta", "sim, mas às 15h", "não é hoje, é amanhã", ""]) expect(sobreOPedido(outra), outra).toBe("corrigir");
  });
  it("no cartão de aprovação, o número da tarefa não aparece", () => {
    expect(["[3] Relatório", "Concluir: [12] Ler [4] artigos", "Criar: Revisar [1]", "Tarefa: x"].map(semNumero)).toEqual(["Relatório", "Concluir: Ler [4] artigos", "Criar: Revisar [1]", "Tarefa: x"]);
  });
  it("tentar de novo leva o mesmo arquivo", () => {
    const extras = { anexo: { nome: "a.pdf", dados: "eA==" } };
    let c = avancar(conversaVazia, { tipo: "enviar", chave: "a1", texto: "oi", hora: 1, extras });
    c = avancar(c, { tipo: "envio-falhou", chave: "a1", erro: "sem rede" });
    expect(c.pendentes[0].extras).toEqual(extras);
  });
  it("recusa antes de enviar o arquivo que não serve", () => {
    const motivo = (name: string, size = 10, type = "") => motivoDaRecusa({ name, size, type }), MB = 1024 * 1024;
    for (const name of ["a.pdf", "notas.md", "A.TXT"]) expect(motivo(name), name).toBeUndefined();
    expect([motivo("foto", 12 * MB, "image/jpeg"), motivo("figurinha.webp", 10, "image/webp")]).toEqual([undefined, undefined]); // a foto grande é reduzida antes de sair
    expect([motivo("a.docx"), motivo("a.pdf", 10 * MB + 1), motivo("a.png", 51 * MB, "image/png"), motivo("a.pdf", 0)].map((x) => /Só dá|10 MB|50 MB|vazio/.exec(x!)?.[0])).toEqual(["Só dá", "10 MB", "50 MB", "vazio"]);
  });
  it("pedaço atrasado não reabre uma resposta encerrada", () => {
    let c = avancar(conversaVazia, { tipo: "estado", estado: estado({ execucao: { id: "r1", texto: "", atividade: "" } }) });
    c = avancar(c, { tipo: "parcial", execucao: { id: "r1", texto: "Ol", atividade: "" } });
    expect(c.execucao?.texto).toBe("Ol");
    c = avancar(c, { tipo: "estado", estado: estado() });
    expect(avancar(c, { tipo: "parcial", execucao: { id: "r1", texto: "Olá", atividade: "" } }).execucao).toBeNull();
  });
  it("um lembrete não parece uma resposta que falhou", () => {
    const m = (id: string, de: "cortana" | "aviso") => ({ id, de, texto: "", hora: 1 });
    const lembrete = m("tarefa-1-2026-12-22T15:00", "aviso");
    expect([[], [m("a", "cortana"), lembrete], [m("b", "aviso")], [m("b", "aviso"), lembrete]].map(ultimaFalhou)).toEqual([false, false, true, true]);
  });
  it("só a última pergunta que falhou pode ser repetida", () => {
    const m = (id: string, de: "voce" | "cortana" | "aviso", falha?: string) => ({ id, de, texto: "", hora: 1, falha });
    expect(paraRepetir([m("p", "voce"), m("c", "cortana", "claude"), m("a", "aviso", "claude")])).toBe("p");
    expect(paraRepetir([m("p", "voce"), m("a", "aviso", "claude"), m("tarefa-1-2026-12-22T15:00", "aviso")])).toBe("p");
    for (const nao of [[], [m("p", "voce"), m("c", "cortana")], [m("p", "voce"), m("a", "aviso", "claude"), m("q", "voce")], [m("a", "aviso")]]) expect(paraRepetir(nao)).toBeUndefined();
  });
  it("o botão do compromisso só abre a Google Agenda", () => {
    expect(abreAGoogleAgenda("https://calendar.google.com/calendar/render?action=TEMPLATE")).toBe(true);
    for (const ruim of ["https://calendar.google.com.malvado.com/calendar/render?x", "http://calendar.google.com/calendar/render?x", "javascript:alert(1)", "https://calendar.google.com@malvado.com/calendar/render?x", ""]) {
      expect(abreAGoogleAgenda(ruim), ruim).toBe(false);
    }
  });
  it("diz em português o que está fazendo", () => {
    expect(["", "ler_agenda", "get_week_plan", "Pesquisando na web: x"].map(nomeDaAtividade)).toEqual(["Pensando", "Lendo a agenda", "Consultando o Meal Planner", "Pesquisando na web: x"]);
  });
});

describe("sistema", () => {
  it("mostra os números do computador do jeito que se lê", () => {
    expect([510220636160, 1149005820, 410955776].map(tamanho)).toEqual(["475 GB", "1,1 GB", "392 MB"]);
    expect([1130, 3 * 1024 ** 2].map(velocidade)).toEqual(["1 KB/s", "3 MB/s"]);
    expect([1066197, 90000, 5400, 59].map(duracao)).toEqual(["12 dias e 8 h", "1 dia e 1 h", "1 h 30 min", "0 min"]);
    expect([uso({ total: 200, livre: 50 }), uso({ total: 0, livre: 0 })]).toEqual([75, 0]);
    expect(["vmmemWSL", "Notion"].map(nomeDoPrograma)).toEqual(["Ubuntu, com a Cortana", "Notion"]);
  });
  it("diz o nome do modelo, e um que não conhece fica como veio", () => {
    expect(["claude-nome-4-2", "claude-nome-4-2-20260101", "claude-outro-6", "claude-nome-4-2[1m]", "outro", ""].map(nomeDoModelo)).toEqual(["Claude Nome 4.2", "Claude Nome 4.2", "Claude Outro 6", "Claude Nome 4.2", "outro", ""]);
  });
});

describe("acesso de fora", () => {
  it("sem autorização, a conversa sai da tela", () => {
    const cheia = avancar(conversaVazia, { tipo: "estado", estado: estado({ mensagens: [{ id: "a1", de: "voce", texto: "oi", hora: 1 }] }) });
    expect(avancar(cheia, { tipo: "sair" })).toEqual(conversaVazia);
  });
});
