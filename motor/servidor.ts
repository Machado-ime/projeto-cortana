// O MOTOR DA CORTANA: serve o HUD, recebe as mensagens, chama o Claude pelo
// Agent SDK (com o login do plano) e devolve texto, andamento e aprovações.
// Só atende neste computador. Roda como serviço de usuário ("cortana").

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import { atender, Whisper } from "../frontend/servidor/transcricao.ts";
import { Aprovacoes } from "./aprovacoes.ts";
import { Avisos } from "./avisos.ts";
import { emTexto, ferramentasDeCompromissos, type Compromisso } from "./compromissos.ts";
import { atenderFala, Fala } from "./fala.ts";
import { ambiente, criarGuardaDoMealPlanner, criarServidorDeFerramentas, GUIAS, MEAL, nossa, RAIZ, SO_LEITURA_DA_MANHA } from "./ferramentas.ts";
import { ATIVIDADES, ferramentasDeLembretes } from "./lembretes.ts";
import { Memoria } from "./memoria.ts";
import { pesquisar } from "./pesquisa.ts";
import { Despertador } from "./resumo.ts";

const AQUI = fileURLToPath(new URL(".", import.meta.url));
const MODELO = process.env.CORTANA_MODELO || "claude-sonnet-5-5";
const LIMITE = 20_000; // caracteres por mensagem
const DESCANSO = 4 * 3_600_000; // depois disso, o Claude recomeça com um resumo da conversa
const MAXIMO_DE_PEDIDOS = 30; // por sessão do Claude, para o contexto não crescer sem fim

export type Mensagem = { id: string; de: "voce" | "cortana" | "aviso"; texto: string; hora: number; compromisso?: Compromisso };
type Conversa = { sessao?: string; pedidos?: number; mensagens: Mensagem[] };

export const FERRAMENTAS_AUTOMATICAS = SO_LEITURA_DA_MANHA;
const PEDIDO_DA_MANHA = "[Guia: resumo-da-manha]\nFaça o resumo da manhã. (Pedido automático: responda só com o resumo; se algo falhar, diga o que falhou.)";

/** "/tarefas texto" escolhe um guia. Devolve undefined se o comando não existe. */
export function traduzirComando(texto: string): string | undefined {
  const m = /^\/(\S*)\s*([\s\S]*)$/.exec(texto);
  if (!m) return texto;
  const guia = m[1].replaceAll("_", "-");
  return (GUIAS as readonly string[]).includes(guia) ? `[Guia: ${guia}]\n${m[2] || "Use este guia agora."}` : undefined;
}

/** O que a nova sessão do Claude recebe da conversa que já está na tela. */
export function contexto(mensagens: Mensagem[]): string {
  const ultimas = mensagens.filter((m) => m.de !== "aviso").slice(-10);
  if (!ultimas.length) return "";
  const linhas = ultimas.map((m) => `${m.de === "voce" ? "Usuário" : "Cortana"} (${new Date(m.hora).toLocaleString("pt-BR")}): ${m.texto.slice(0, 1_200)}`);
  return `[Fim da conversa anterior, só para contexto; os dados podem estar velhos]\n${linhas.join("\n")}\n[Mensagem nova]\n`;
}

export function criarMotor({
  portas = [5173, 5190], dados = join(process.env.CORTANA_DADOS || join(homedir(), ".local/share/cortana"), "/"),
  motor = query, mealPlanner = `${RAIZ}meal-planner`, whisper = new Whisper() as Pick<Whisper, "transcrever"> & Partial<Whisper>, site = `${RAIZ}frontend/dist/`,
  fala = new Fala() as Pick<Fala, "sintetizar"> & Partial<Fala>,
} = {}) {
  const arquivo = `${dados}conversa.json`;
  const area = `${dados}area/`; // pasta vazia onde o Claude abre
  mkdirSync(area, { recursive: true, mode: 0o700 });
  let conversa: Conversa = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf-8")) : { mensagens: [] };

  const telas = new Set<ServerResponse>();
  let parcial = "", atividade = "", execucao = "";
  let atual: AbortController | undefined;
  let relogioParcial: ReturnType<typeof setTimeout> | undefined;

  const estado = () => ({ mensagens: conversa.mensagens.slice(-300), execucao: atual ? { id: execucao, texto: parcial, atividade } : null, pedidos: aprovacoes.lista(), avisos: avisos.naoLidos(), modelo: MODELO });
  const mandar = (tipo: string, d: unknown) => { for (const t of telas) t.write(`event: ${tipo}\ndata: ${JSON.stringify(d)}\n\n`); };
  const avisar = () => mandar("estado", estado());
  // O texto chega em pedacinhos; a tela recebe no máximo uns 12 avisos por segundo.
  const avisarParcial = () => {
    relogioParcial ??= setTimeout(() => {
      relogioParcial = undefined;
      if (atual) mandar("parcial", { id: execucao, texto: parcial, atividade });
    }, 80);
  };
  const aprovacoes = new Aprovacoes(avisar);
  const memoria = new Memoria(`${dados}perfil.md`, aprovacoes);
  const guardaMeal = criarGuardaDoMealPlanner(aprovacoes);
  const despertador = new Despertador(`${dados}resumo.json`);

  // Além do sino, o aviso fica na conversa, para ser visto sem abrir nada.
  const avisos = new Avisos(`${dados}avisos.json`, (a) => {
    if (!conversa.mensagens.some((m) => m.id === a.id)) guardar({ id: a.id, de: "aviso", texto: a.texto });
  });

  function guardar(...novas: (Omit<Mensagem, "id" | "hora"> & { id?: string })[]) {
    for (const n of novas) conversa.mensagens.push({ id: randomUUID(), hora: Date.now(), ...n });
    writeFileSync(`${arquivo}.tmp`, JSON.stringify(conversa), { mode: 0o600 });
    renameSync(`${arquivo}.tmp`, arquivo);
    avisar();
  }

  // As travas comuns: nenhuma configuração, conector, plugin ou memória do Claude
  // Code, e nenhuma chave de API no ambiente, só o login do plano.
  const base = (): Options => ({
    model: MODELO, cwd: area, permissionMode: "dontAsk", settingSources: [], strictMcpConfig: true,
    env: { ...ambiente(), ENABLE_CLAUDEAI_MCP_SERVERS: "false", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
  });

  function opcoes(controle: AbortController, automatico: boolean): Options {
    const perfil = memoria.linhas().map((l, i) => `${i + 1}. ${l}`).join("\n") || "(vazio)";
    const investigar = (pergunta: string) => {
      atividade = `Pesquisando na web: ${pergunta.slice(0, 200)}`;
      avisarParcial();
      return pesquisar(pergunta, base(), motor, controle);
    };
    const temMeal = !automatico && existsSync(`${mealPlanner}/.venv/bin/python`);
    return {
      ...base(), abortController: controle, resume: conversa.sessao, includePartialMessages: true, maxTurns: 25,
      systemPrompt: `${readFileSync(`${AQUI}instrucoes.md`, "utf-8")}\n# Perfil do usuário\n\n${perfil}\n`,
      tools: [], // nenhuma ferramenta nativa
      allowedTools: automatico ? SO_LEITURA_DA_MANHA : ["mcp__cortana__*", `${MEAL}*`],
      mcpServers: {
        cortana: criarServidorDeFerramentas(aprovacoes, memoria, investigar, (responder) => [
          ...ferramentasDeLembretes(aprovacoes)(responder),
          ...ferramentasDeCompromissos((compromisso) => {
            if (!controle.signal.aborted) guardar({ de: "cortana", texto: emTexto(compromisso), compromisso });
          })(responder),
        ]),
        ...(temMeal && { "meal-planner": { command: `${mealPlanner}/.venv/bin/python`, args: ["-m", "ponte_mcp.servidor"], env: { PYTHONPATH: mealPlanner }, alwaysLoad: true, timeout: 60_000 } }),
      },
      hooks: guardaMeal,
    };
  }

  async function conversar(texto: string, automatico = false): Promise<boolean> {
    const controle = new AbortController();
    atual = controle;
    execucao = randomUUID();
    parcial = atividade = "";
    aprovacoes.semUsuario = automatico;
    const ultima = conversa.mensagens.filter((m) => m.de !== "aviso").at(automatico ? -1 : -2)?.hora ?? 0;
    if (Date.now() - ultima > DESCANSO || (conversa.pedidos ?? 0) >= MAXIMO_DE_PEDIDOS) conversa.sessao = undefined;
    const anterior = conversa.sessao ? "" : contexto(automatico ? conversa.mensagens : conversa.mensagens.slice(0, -1));
    if (!conversa.sessao) conversa.pedidos = 0;
    avisar();
    const agora = new Date().toLocaleString("pt-BR", { dateStyle: "full", timeStyle: "short" });
    let certo = false;
    try {
      let final = "";
      for await (const m of motor({ prompt: `${anterior}[Agora: ${agora}]\n\n${texto}`, options: opcoes(controle, automatico) })) {
        if (controle.signal.aborted) break; // o Claude ainda leva uns 2 s para fechar
        if (m.type === "system" && m.subtype === "init") {
          conversa.sessao = m.session_id;
          const estranhas = m.tools.filter((t) => !nossa(t));
          console.log(`sessão ${m.session_id} | chave: ${m.apiKeySource} | ${m.tools.length} ferramentas | ${m.mcp_servers.map((s) => `${s.name}: ${s.status}`).join(", ")}`);
          if (estranhas.length) throw new Error(`parei por segurança, porque apareceram ferramentas inesperadas (${estranhas.join(", ")}).`);
        } else if (m.type === "stream_event" && !m.parent_tool_use_id) {
          const e = m.event;
          if (e.type === "content_block_delta" && e.delta.type === "text_delta") { parcial += e.delta.text; atividade = ""; avisarParcial(); }
          if (e.type === "content_block_start" && e.content_block.type === "tool_use") {
            atividade = e.content_block.name.replace(/^mcp__(cortana|meal-planner)__/, "");
            atividade = ATIVIDADES[atividade] ?? atividade;
            if (parcial) parcial = `${parcial.trimEnd()}\n\n`;
            avisarParcial();
          }
        } else if (m.type === "result") {
          console.log(`${m.num_turns} turnos | ${Math.round(m.duration_ms / 1000)} s | equivalente em API: US$ ${m.total_cost_usd.toFixed(4)}`);
          if (m.subtype !== "success") throw new Error(`o Claude parou antes de terminar (${m.subtype}).`);
          if (m.is_error) throw new Error(m.result);
          final = m.result;
        }
      }
      if (controle.signal.aborted) throw new Error("interrompida");
      conversa.pedidos = (conversa.pedidos ?? 0) + 1;
      atual = undefined;
      certo = true;
      guardar({ de: "cortana", texto: final.trim() || parcial.trim() || "(sem resposta)" });
    } catch (erro) {
      atual = undefined;
      const interrompida = controle.signal.aborted;
      if (!interrompida) console.error(erro);
      conversa.sessao = undefined; // a próxima começa limpa, com o contexto da tela
      guardar(...(parcial.trim() ? [{ de: "cortana" as const, texto: parcial.trim() }] : []), {
        de: "aviso", texto: interrompida ? "Resposta interrompida. Se você tinha aprovado uma mudança, confira se ela foi feita."
          : `${automatico ? "O resumo da manhã falhou" : "Não consegui responder"}: ${(erro as Error).message}`,
      });
    } finally {
      controle.abort();
      aprovacoes.cancelarTodos();
      aprovacoes.semUsuario = false;
      parcial = atividade = "";
    }
    return certo;
  }

  function receber(id: string, texto: string, traduzido = texto): Promise<boolean> {
    conversa.mensagens.push({ id, de: "voce", texto, hora: Date.now() });
    guardar();
    return conversar(traduzido);
  }

  async function conferirResumo(agora = new Date()): Promise<void> {
    if (atual || !despertador.deve(agora)) return;
    despertador.comecou(agora);
    if (await conversar(PEDIDO_DA_MANHA, true)) despertador.terminou();
  }

  // ---------- as páginas e os pedidos ----------
  const TIPOS: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm" };
  const voz = atender(whisper as Whisper);
  const falar = atenderFala(fala, (id) => conversa.mensagens.find((m) => m.id === id && m.de === "cortana")?.texto);

  function pagina(caminho: string, res: ServerResponse) {
    const nome = normalize(decodeURIComponent(caminho === "/" ? "/index.html" : caminho));
    const alvo = join(site, nome);
    if (!alvo.startsWith(site) || !TIPOS[extname(alvo)] || !existsSync(alvo)) return void res.writeHead(caminho === "/" ? 503 : 404, { "content-type": "text/plain; charset=utf-8" }).end(caminho === "/" ? "Falta montar a tela: rode npm start em frontend/." : "Não encontrado.");
    res.writeHead(200, {
      "content-type": TIPOS[extname(alvo)], "cache-control": nome.startsWith("/assets/") ? "max-age=31536000, immutable" : "no-cache",
      "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    }).end(readFileSync(alvo));
  }

  async function corpo(req: IncomingMessage): Promise<Record<string, unknown>> {
    let texto = "";
    req.setEncoding("utf-8");
    for await (const parte of req) if ((texto += parte).length > LIMITE * 6) throw new Error("grande demais");
    const d = JSON.parse(texto);
    if (!d || typeof d !== "object") throw new Error("formato");
    return d;
  }

  async function pedido(req: IncomingMessage, res: ServerResponse) {
    const fim = (codigo: number, erro?: string) => void res.writeHead(codigo, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(erro ? { erro } : {}));
    // Recusa outros sites: nome de computador trocado e pedidos de outra origem.
    const porta = req.socket.localPort;
    const { host = "", origin } = req.headers;
    if (![`localhost:${porta}`, `127.0.0.1:${porta}`].includes(host) || (origin && origin !== `http://${host}`)) return fim(403, "Pedido recusado.");
    const caminho = (req.url ?? "/").split("?")[0];
    if (caminho === "/voz/fala") return falar(req, res);
    if (caminho.startsWith("/voz/")) return void voz(req as never, res, () => fim(404));
    if (req.method === "GET" && caminho === "/motor/eventos") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      res.write(`event: estado\ndata: ${JSON.stringify(estado())}\n\n`);
      telas.add(res);
      req.on("close", () => telas.delete(res));
      // Deixa a transcrição pronta enquanto a tela está sendo aberta.
      whisper.ligar?.().then(() => whisper.descansar?.()).catch((e: Error) => console.warn(`Voz: ${e.message}`));
      return;
    }
    if (req.method === "GET") return pagina(caminho, res);
    if (req.method !== "POST" || !origin || req.headers["content-type"] !== "application/json") return fim(404, "Pedido recusado.");
    const d = await corpo(req);
    switch (caminho) {
      case "/motor/mensagem": {
        const texto = typeof d.texto === "string" ? d.texto.trim() : "";
        const id = String(d.id);
        if (!texto || texto.length > LIMITE || !/^[\w-]{8,64}$/.test(id)) return fim(400, "Mensagem vazia ou longa demais.");
        if (conversa.mensagens.some((m) => m.id === id)) return fim(200); // já recebida: repetir não duplica
        if (atual) return fim(409, "Espere a resposta atual terminar.");
        const traduzido = traduzirComando(texto);
        if (traduzido === undefined) return fim(400, "Esse comando com / não existe.");
        void receber(id, texto, traduzido);
        return fim(202);
      }
      case "/motor/decisao": {
        if (typeof d.aprovar !== "boolean") return fim(400, "Pedido inválido.");
        return aprovacoes.encerrar(String(d.id), d.aprovar ? "aprovado" : "negado") ? fim(200) : fim(410, "Esse pedido não vale mais.");
      }
      case "/motor/aviso": { // o clique já é a aprovação
        const { id, acao, minutos = 10 } = d;
        if ((acao !== "lido" && acao !== "concluir" && acao !== "adiar") || !Number.isInteger(minutos) || (minutos as number) < 1 || (minutos as number) > 1440) return fim(400, "Pedido inválido.");
        try {
          if (!await avisos.responder(String(id), acao, minutos as number)) return fim(410, "Esse aviso já foi respondido.");
        } catch (erro) { return fim(409, (erro as Error).message); }
        avisar();
        return fim(200);
      }
      case "/motor/parar":
        if (atual) {
          aprovacoes.semUsuario = true; // nada novo é pedido enquanto ela fecha
          aprovacoes.cancelarTodos();
          atual.abort();
          atividade = "Interrompendo";
          avisar();
        }
        return fim(200);
      case "/motor/nova":
        if (atual) return fim(409, "Pare a resposta atual primeiro.");
        if (existsSync(arquivo)) renameSync(arquivo, `${dados}conversa-${Date.now()}.json`); // guarda a antiga
        conversa = { mensagens: [] };
        guardar();
        return fim(200);
      default: return fim(404, "Pedido recusado.");
    }
  }

  const servidores = portas.map(() => createServer((req, res) => {
    pedido(req, res).catch(() => { if (!res.headersSent) res.writeHead(400, { "content-type": "application/json" }).end('{"erro":"Pedido inválido."}'); });
  }));
  let relogio: ReturnType<typeof setInterval> | undefined;

  return {
    estado, aprovacoes, avisos, memoria, conferirResumo, receber,
    /** Abre as portas. Porta ocupada não derruba o motor: ele tenta de novo a cada 5 s. */
    ligar() {
      relogio = setInterval(() => { void conferirResumo(); void avisos.conferir(); }, 30_000);
      return Promise.all(servidores.map((s, i) => new Promise<void>((ok) => {
        const abrir = () => s.listen(portas[i], "127.0.0.1");
        let avisei = false;
        s.on("listening", () => { console.log(`Cortana em http://localhost:${portas[i]}`); ok(); });
        s.on("error", (e: NodeJS.ErrnoException) => {
          if (e.code !== "EADDRINUSE") throw e;
          if (!avisei) console.warn(`A porta ${portas[i]} está ocupada por outro programa. Continuo tentando.`);
          avisei = true;
          ok();
          setTimeout(abrir, 5_000).unref();
        });
        abrir();
      })));
    },
    desligar() {
      clearInterval(relogio);
      atual?.abort();
      whisper.desligar?.();
      fala.desligar?.();
      for (const s of servidores) { s.closeAllConnections(); s.close(); }
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const m = criarMotor();
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(s, () => { m.desligar(); process.exit(0); });
  await m.ligar();
}
