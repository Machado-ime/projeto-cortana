// A CONEXÃO com o Gateway. O protocolo em si (mensagens, desafio, tentativas de
// reconexão, prazos) é da biblioteca oficial @openclaw/gateway-client. Aqui só
// dizemos quem somos, o que pedimos e o que mostrar em cada situação.

import {
  ConnectErrorDetailCodes,
  GATEWAY_CLIENT_CAPS,
  GATEWAY_CLIENT_IDS,
  GATEWAY_CLIENT_MODES,
  GatewayBrowserDeviceAuthLifecycle,
  GatewayProtocolClient,
  PROTOCOL_VERSION,
  shouldPauseGatewayReconnect,
  type EventFrame,
  type GatewayBrowserDeviceAuthPlan,
  type GatewayProtocolSocket,
  type GatewayProtocolSocketHandlers,
  type HelloOk,
} from "@openclaw/gateway-client/browser";
import type { Cofre } from "./cofre";

export type EstadoConexao =
  | { tipo: "iniciando" }
  | { tipo: "sem-pareamento"; motivo?: string }
  | { tipo: "conectando" }
  | { tipo: "conectada"; versao: string; permissoes: string[] }
  | { tipo: "reconectando" }
  | { tipo: "aprovacao"; pedido: string }
  | { tipo: "bloqueada"; motivo: string };

// Só o necessário para conversar: ler e escrever. Sem administração, sem
// aprovar comandos e sem gerenciar outros dispositivos.
const PERMISSOES = ["operator.read", "operator.write"];
const PAPEL = "operator";
const CLIENTE = {
  id: GATEWAY_CLIENT_IDS.WEBCHAT_UI,
  displayName: "Cortana",
  version: "0.2.0",
  platform: "web",
  mode: GATEWAY_CLIENT_MODES.WEBCHAT,
};

type Opcoes = {
  url: string;
  cofre: Cofre;
  aoMudar: (estado: EstadoConexao) => void;
  aoConectar: () => void;
  aoEvento: (evento: EventFrame) => void;
  criarSocket?: (url: string) => WebSocket;
};

// Respostas que significam "a credencial guardada não serve mais".
const CREDENCIAL_PERDIDA = new Set<string>([
  ConnectErrorDetailCodes.AUTH_TOKEN_MISSING,
  ConnectErrorDetailCodes.AUTH_TOKEN_MISMATCH,
  ConnectErrorDetailCodes.AUTH_DEVICE_TOKEN_MISMATCH,
  ConnectErrorDetailCodes.AUTH_DEVICE_TOKEN_STALE,
  ConnectErrorDetailCodes.AUTH_DEVICE_TOKEN_LEGACY,
]);

function codigoDoErro(detalhes: unknown): string {
  return String((detalhes as { code?: unknown } | undefined)?.code ?? "");
}

export class Conexao {
  private cliente?: GatewayProtocolClient<GatewayBrowserDeviceAuthPlan>;
  private chaveDoGateway?: string; // só na memória, e só durante o pareamento
  private parada = false;
  private jaConectou = false;
  private ultimoSinal = 0;
  private intervaloSinal = 30_000;
  private vigia?: ReturnType<typeof setInterval>;
  private readonly autenticacao: GatewayBrowserDeviceAuthLifecycle;

  constructor(private readonly op: Opcoes) {
    this.autenticacao = new GatewayBrowserDeviceAuthLifecycle({
      loadIdentity: () => op.cofre.identidade(),
      tokenStore: op.cofre.credencial,
    });
  }

  /** Conecta se este navegador já foi pareado. Senão, pede o pareamento. */
  async iniciar(): Promise<void> {
    if (await this.op.cofre.temCredencial()) this.abrir();
    else if (!this.parada) this.op.aoMudar({ tipo: "sem-pareamento" });
  }

  /**
   * Pareia este navegador. A chave do Gateway prova que você é o dono; em troca
   * o Gateway emite uma credencial própria e limitada, e a chave é descartada.
   */
  parear(chaveDoGateway: string): void {
    this.chaveDoGateway = chaveDoGateway;
    this.abrir();
  }

  tentarDeNovo(): void {
    this.abrir();
  }

  parar(): void {
    this.parada = true;
    this.fechar();
  }

  async esquecerDispositivo(): Promise<void> {
    this.fechar();
    this.chaveDoGateway = undefined;
    await this.op.cofre.esvaziar();
    this.op.aoMudar({ tipo: "sem-pareamento" });
  }

  pedir<T>(metodo: string, parametros: unknown): Promise<T> {
    if (!this.cliente?.connected) return Promise.reject(new Error("Sem conexão com o Gateway."));
    return this.cliente.request<T>(metodo, parametros);
  }

  private fechar(): void {
    clearInterval(this.vigia);
    this.cliente?.stop();
    this.cliente = undefined;
  }

  private abrir(): void {
    if (this.parada) return;
    this.fechar();
    this.jaConectou = false;
    this.op.aoMudar({ tipo: "conectando" });

    const cliente: GatewayProtocolClient<GatewayBrowserDeviceAuthPlan> = new GatewayProtocolClient({
      createSocket: (ouvintes) => this.ligarSocket(ouvintes),
      createRequestId: () => crypto.randomUUID(),
      handshake: { mode: "require-challenge", timeoutMs: 10_000 },
      reconnect: { initialMs: 1_000, multiplier: 2, maxMs: 15_000 },

      // O Gateway manda um desafio; a biblioteca monta a resposta assinada.
      buildConnectPlan: ({ nonce, challengeTs }) =>
        this.autenticacao.buildPlan({
          client: CLIENTE,
          role: PAPEL,
          defaultScopes: PERMISSOES,
          token: this.chaveDoGateway,
          nonce,
          challengeTs,
        }),
      buildConnectParams: (plano) => ({
        minProtocol: PROTOCOL_VERSION,
        maxProtocol: PROTOCOL_VERSION,
        client: CLIENTE,
        role: PAPEL,
        scopes: plano.scopes,
        caps: [GATEWAY_CLIENT_CAPS.CHAT_ONLY_ASSISTANT_TEXT, GATEWAY_CLIENT_CAPS.SESSION_SCOPED_EVENTS],
        auth: plano.auth,
        device: plano.device,
        locale: "pt-BR",
      }),

      // Aceito: o cofre guarda a credencial deste dispositivo.
      onConnectHello: async (ola, { plan }) => {
        await this.autenticacao.acceptHello(ola, plan);
        this.chaveDoGateway = undefined;
      },
      onHello: (ola) => {
        if (this.cliente !== cliente) return;
        this.jaConectou = true;
        this.vigiar(ola);
        this.op.aoMudar({ tipo: "conectada", versao: ola.server.version, permissoes: ola.auth?.scopes ?? [] });
        this.op.aoConectar();
      },

      onConnectFailure: async (erro, { plan }) => {
        const parou = await this.tratarRecusa(erro.details, erro.message, plan);
        return { closeCode: 4000, closeReason: "conexao recusada", stop: parou, error: erro };
      },
      resolveClose: () => ({ retry: !this.parada, notify: true }),
      onReconnectScheduled: () => {
        if (this.cliente === cliente) {
          this.op.aoMudar(this.jaConectou ? { tipo: "reconectando" } : { tipo: "conectando" });
        }
      },
      onActivity: () => { this.ultimoSinal = Date.now(); },
      onEvent: (evento) => { if (this.cliente === cliente) this.op.aoEvento(evento); },
    });
    this.cliente = cliente;
    cliente.start();
  }

  /** Traduz a recusa do Gateway. Devolve true quando não adianta insistir. */
  private async tratarRecusa(
    detalhes: unknown, mensagem: string, plano: GatewayBrowserDeviceAuthPlan,
  ): Promise<boolean> {
    const codigo = codigoDoErro(detalhes);
    if (codigo === "PAIRING_REQUIRED") {
      const pedido = String((detalhes as { requestId?: unknown }).requestId ?? "");
      this.op.aoMudar({ tipo: "aprovacao", pedido });
      return true;
    }
    if (this.chaveDoGateway !== undefined && codigo === "AUTH_TOKEN_MISMATCH") {
      this.chaveDoGateway = undefined;
      this.op.aoMudar({ tipo: "sem-pareamento", motivo: "O Gateway não aceitou esta chave. Confira se copiou a linha inteira." });
      return true;
    }
    if (CREDENCIAL_PERDIDA.has(codigo)) {
      await this.autenticacao.clearStoredToken(plano);
      this.op.aoMudar({ tipo: "sem-pareamento", motivo: "O Gateway não reconhece mais este navegador. Pareie de novo." });
      return true;
    }
    if (shouldPauseGatewayReconnect({ details: detalhes })) {
      this.op.aoMudar({ tipo: "bloqueada", motivo: mensagem });
      return true;
    }
    return false;
  }

  /** O Gateway dá sinal de vida a cada 30 s. Se sumir, a conexão caiu calada. */
  private vigiar(ola: HelloOk): void {
    this.intervaloSinal = ola.policy.tickIntervalMs || 30_000;
    this.ultimoSinal = Date.now();
    clearInterval(this.vigia);
    this.vigia = setInterval(() => {
      if (this.cliente?.connected && Date.now() - this.ultimoSinal > this.intervaloSinal * 2.5) {
        this.cliente.closeSocket(4000, "sem sinal");
      }
    }, 10_000);
  }

  private ligarSocket(ouvintes: GatewayProtocolSocketHandlers): GatewayProtocolSocket {
    const ws = this.op.criarSocket?.(this.op.url) ?? new WebSocket(this.op.url);
    ws.onopen = () => ouvintes.open();
    ws.onmessage = (e) => ouvintes.message(String(e.data));
    ws.onclose = (e) => ouvintes.close(e.code, e.reason);
    ws.onerror = () => ouvintes.error(new Error("Falha na conexão com o Gateway."));
    return {
      isOpen: () => ws.readyState === WebSocket.OPEN,
      send: (dados) => ws.send(dados),
      close: (codigo, motivo) => ws.close(codigo, motivo),
    };
  }
}
