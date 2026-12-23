import { describe, expect, it } from "vitest";
import { motivoDaRecusa } from "../src/motor/anexo";
import { abreAGoogleAgenda, avancar, comandoBarrado, conversaVazia, nomeDaAtividade, paraRepetir, ultimaFalhou, type EstadoDoMotor } from "../src/motor/conversa";
import { duracao, nomeDoPrograma, tamanho, uso, velocidade } from "../src/motor/sistema";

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
    expect(avancar(c, { tipo: "enviar", chave: "a1", texto: "oi", hora: 2 }).pendentes).toEqual([{ chave: "a1", texto: "oi", hora: 2 }]);
    expect(avancar(c, { tipo: "descartar", chave: "a1" }).pendentes).toEqual([]);
  });
  it("tentar de novo leva o mesmo arquivo", () => {
    const extras = { anexo: { nome: "a.pdf", dados: "eA==" } };
    let c = avancar(conversaVazia, { tipo: "enviar", chave: "a1", texto: "oi", hora: 1, extras });
    c = avancar(c, { tipo: "envio-falhou", chave: "a1", erro: "sem rede" });
    expect(c.pendentes[0].extras).toEqual(extras);
  });
  it("recusa antes de enviar o arquivo que não serve", () => {
    for (const name of ["a.pdf", "Foto.JPG", "a.jpeg", "a.png", "notas.md", "a.txt"]) expect(motivoDaRecusa({ name, size: 10 }), name).toBeUndefined();
    expect(motivoDaRecusa({ name: "a.docx", size: 10 })).toMatch(/Só dá/);
    expect(motivoDaRecusa({ name: "a.pdf", size: 10 * 1024 * 1024 + 1 })).toMatch(/10 MB/);
    expect(motivoDaRecusa({ name: "a.pdf", size: 0 })).toMatch(/vazio/);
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
});

describe("acesso de fora", () => {
  it("sem autorização, a conversa sai da tela", () => {
    const cheia = avancar(conversaVazia, { tipo: "estado", estado: estado({ mensagens: [{ id: "a1", de: "voce", texto: "oi", hora: 1 }] }) });
    expect(avancar(cheia, { tipo: "sair" })).toEqual(conversaVazia);
  });
});
