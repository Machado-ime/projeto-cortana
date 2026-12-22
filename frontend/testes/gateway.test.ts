// Teste contra um Gateway de verdade, separado do seu. Só roda quando
// CORTANA_GATEWAY_TESTE e CORTANA_CHAVE_TESTE estão definidos.
import { inspect } from "node:util";
import { WebSocket as Ws } from "ws";
import { afterAll, describe, expect, it, vi } from "vitest";
import { criarCofre } from "../src/gateway/cofre";
import { Conexao, type EstadoConexao } from "../src/gateway/conexao";
import { avancar, conversaVazia, execucaoAtiva, execucoesVisiveis, type EventoChat, type RespostaHistorico } from "../src/gateway/conversa";
import { gavetaDeMemoria } from "./memoria";

const url = process.env.CORTANA_GATEWAY_TESTE ?? "";
const chave = process.env.CORTANA_CHAVE_TESTE ?? "";
const sessao = `agent:main:teste-${Date.now()}`;
const gaveta = gavetaDeMemoria();

function montar() {
  const estados: EstadoConexao[] = [];
  const sockets: Ws[] = [];
  let conversa = conversaVazia;
  const conexao = new Conexao({
    url, cofre: criarCofre(gaveta),
    aoMudar: (e) => estados.push(e),
    aoConectar: () => {},
    aoEvento: (ev) => {
      const p = ev.payload as EventoChat & { sessionKey?: string };
      if (ev.event === "chat" && p.sessionKey === sessao) conversa = avancar(conversa, { tipo: "chat", evento: p });
    },
    criarSocket: (u) => {
      const ws = new Ws(u, { headers: { Origin: "http://localhost:5173" } });
      sockets.push(ws);
      return ws as unknown as WebSocket;
    },
  });
  const carregar = async (reconexao = false) => {
    const resposta = await conexao.pedir<RespostaHistorico>("chat.history", { sessionKey: sessao, limit: 100 });
    conversa = avancar(conversa, { tipo: "historico", resposta, reconexao });
  };
  const enviar = (texto: string) => {
    const pedido = crypto.randomUUID();
    return conexao.pedir<{ runId: string }>("chat.send", { sessionKey: sessao, message: texto, idempotencyKey: pedido });
  };
  return { conexao, estados, sockets, carregar, enviar, ver: () => conversa, ultimo: () => estados.at(-1)?.tipo };
}

describe.skipIf(!url)("Gateway de teste", { timeout: 40_000 }, () => {
  const a = montar();
  afterAll(() => a.conexao.parar());
  const ate = (f: () => void) => vi.waitFor(f, { timeout: 25_000, interval: 50 });

  it("pede pareamento, pareia e recebe só leitura e escrita", async () => {
    await a.conexao.iniciar();
    expect(a.ultimo()).toBe("sem-pareamento");
    a.conexao.parear("chave-errada");
    await ate(() => expect(a.estados.at(-1)).toMatchObject({ tipo: "sem-pareamento", motivo: expect.stringMatching(/chave/) }));
    a.conexao.parear(chave);
    await ate(() => expect(a.ultimo()).toBe("conectada"));
    expect(inspect(a.conexao, { depth: 8 })).not.toContain(chave); // a chave foi descartada
    expect(a.estados.at(-1)).toMatchObject({ permissoes: ["operator.read", "operator.write"] });
    await expect(a.conexao.pedir("device.pair.list", {})).rejects.toThrow(/scope/);
    await a.conexao.pedir("sessions.messages.subscribe", { key: sessao });
  });

  it("recebe a resposta em partes e depois a encontra no histórico", async () => {
    await a.enviar("oi");
    await ate(() => expect(execucaoAtiva(a.ver())?.situacao).toBe("respondendo"));
    await ate(() => expect(a.ver().execucoes.at(-1)?.situacao).toBe("concluida"));
    await a.carregar();
    expect(a.ver().historico.map((m) => m.autor)).toEqual(["voce", "cortana"]);
    expect(execucoesVisiveis(a.ver())).toEqual([]);
  });

  it("mostra o erro do modelo", async () => {
    await a.enviar("FALHAR");
    await ate(() => expect(a.ver().execucoes.at(-1)).toMatchObject({ situacao: "erro" }));
    await a.carregar();
    expect(a.ver().historico.at(-1)?.autor).toBe("aviso");
  });

  it("recupera a resposta em andamento depois de uma queda e a cancela", async () => {
    const { runId } = await a.enviar("LONGA");
    await ate(() => expect(execucaoAtiva(a.ver())?.texto).toContain("parte 3"));
    a.sockets.at(-1)!.terminate();
    await ate(() => expect(a.ultimo()).toBe("reconectando"));
    await ate(() => expect(a.ultimo()).toBe("conectada"));
    await a.conexao.pedir("sessions.messages.subscribe", { key: sessao });
    await a.carregar(true);
    const antes = execucaoAtiva(a.ver())!.texto.length;
    await ate(() => expect(execucaoAtiva(a.ver())!.texto.length).toBeGreaterThan(antes + 10));
    expect(execucaoAtiva(a.ver())!.texto).toMatch(/^parte 0 parte 1 parte 2 parte 3 parte 4 /);
    await a.conexao.pedir("chat.abort", { sessionKey: sessao, runId });
    await ate(() => expect(a.ver().execucoes.at(-1)?.situacao).toBe("cancelada"));
    await ate(async () => { await a.carregar(); expect(execucoesVisiveis(a.ver())).toEqual([]); });
  });

  it("abre de novo com o cofre, sem pedir a chave", async () => {
    const b = montar();
    await b.conexao.iniciar();
    await ate(() => expect(b.ultimo()).toBe("conectada"));
    b.conexao.parar();
  });
});
