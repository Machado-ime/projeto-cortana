import { describe, expect, it } from "vitest";
import { criarCofre } from "../src/gateway/cofre";
import { avancar, conversaVazia, execucaoAtiva, execucoesVisiveis, type Conversa, type EventoChat } from "../src/gateway/conversa";
import { gavetaDeMemoria } from "./memoria";

describe("cofre", () => {
  const quem = { clientId: "webchat-ui", role: "operator" };
  it("devolve a credencial, sem guardá-la em texto aberto", async () => {
    const gaveta = gavetaDeMemoria();
    const cofre = criarCofre(gaveta);
    const { deviceId } = await cofre.identidade();
    await cofre.credencial.store({ ...quem, deviceId, token: "SEGREDO-123", scopes: ["operator.read"] });
    expect(await cofre.credencial.load({ ...quem, deviceId })).toEqual({ token: "SEGREDO-123", scopes: ["operator.read"] });
    const { cifrado } = gaveta.dados.get("credencial") as { cifrado: ArrayBuffer };
    expect(new TextDecoder().decode(cifrado)).not.toContain("SEGREDO");
    const { privada } = gaveta.dados.get("identidade") as { privada: CryptoKey };
    expect(privada.extractable).toBe(false);
  });
  it("mantém a mesma identidade até ser esvaziado", async () => {
    const gaveta = gavetaDeMemoria();
    const a = (await criarCofre(gaveta).identidade()).deviceId;
    expect((await criarCofre(gaveta).identidade()).deviceId).toBe(a);
    await criarCofre(gaveta).esvaziar();
    expect((await criarCofre(gaveta).identidade()).deviceId).not.toBe(a);
  });
});

describe("conversa", () => {
  const chat = (c: Conversa, evento: Partial<EventoChat>) =>
    avancar(c, { tipo: "chat", evento: { runId: "r1", seq: 0, state: "delta", ...evento } });
  const bloco = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] });

  it("junta os pedaços da resposta na ordem e ignora repetidos", () => {
    let c = chat(conversaVazia, { seq: 1, state: "status", phase: "starting_model" });
    expect(execucaoAtiva(c)?.situacao).toBe("processando");
    c = chat(c, { seq: 2, deltaText: "Olá", message: bloco("Olá") });
    c = chat(c, { seq: 3, deltaText: " mundo" });
    c = chat(c, { seq: 3, deltaText: " mundo" });
    expect(execucaoAtiva(c)).toMatchObject({ situacao: "respondendo", texto: "Olá mundo" });
    c = chat(c, { seq: 4, deltaText: "Novo", replace: true, message: bloco("Novo") });
    expect(execucaoAtiva(c)?.texto).toBe("Novo");
  });
  it("não reabre uma resposta encerrada", () => {
    let c = chat(conversaVazia, { seq: 1, state: "final", message: bloco("Fim") });
    c = chat(c, { seq: 2, deltaText: "x", message: bloco("x") });
    expect(execucaoAtiva(c)).toBeUndefined();
    expect(c.execucoes[0].texto).toBe("Fim");
  });
  it("troca o provisório pelo gravado, sem duplicar", () => {
    let c = avancar(conversaVazia, { tipo: "enviar", chave: "r1", texto: "oi", hora: 1 });
    c = chat(c, { seq: 1, state: "final", message: bloco("Olá!") });
    expect([c.pendentes.length, execucoesVisiveis(c).length]).toEqual([1, 1]);
    c = avancar(c, { tipo: "historico", reconexao: false, resposta: { messages: [
      { role: "user", content: "oi", idempotencyKey: "r1:user", __openclaw: { id: "a" } },
      { role: "toolResult", content: "interno" },
      { ...bloco("Olá!"), __openclaw: { id: "b", runId: "r1" } },
    ] } });
    expect(c.historico.map((m) => m.texto)).toEqual(["oi", "Olá!"]);
    expect([c.pendentes.length, execucoesVisiveis(c).length]).toEqual([0, 0]);
  });
  it("depois de uma queda, só continua o que o Gateway confirma", () => {
    const c = chat(conversaVazia, { seq: 1, deltaText: "a", message: bloco("a") });
    const parada = avancar(c, { tipo: "historico", reconexao: true, resposta: { messages: [], sessionInfo: { hasActiveRun: false } } });
    expect(execucaoAtiva(parada)).toBeUndefined();
    const viva = avancar(c, { tipo: "historico", reconexao: true, resposta: {
      messages: [], sessionInfo: { hasActiveRun: true }, inFlightRun: { runId: "r1", text: "a b c" } } });
    expect(execucaoAtiva(viva)?.texto).toBe("a b c");
  });
  it("encerra a resposta que o Gateway diz não existir mais, mas poupa a que começou depois da pergunta", () => {
    const c = chat(conversaVazia, { seq: 1, deltaText: "a", message: bloco("a") });
    const resposta = { messages: [], sessionInfo: { hasActiveRun: false } };
    expect(execucaoAtiva(avancar(c, { tipo: "historico", reconexao: false, emCurso: "r1", resposta }))).toBeUndefined();
    expect(execucaoAtiva(avancar(c, { tipo: "historico", reconexao: false, emCurso: undefined, resposta }))?.id).toBe("r1");
  });
});
