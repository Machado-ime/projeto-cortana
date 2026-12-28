// A SAÚDE NO CENTRO DA TELA: os sinais vitais, o sono e o movimento, cada um comparado com o seu costume.
// Lê do motor (motor/saude.ts), sem IA. Não dá diagnóstico nem diz o que é normal para os outros.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { DE_FORA } from "../configuracao";
import { comUnidade, escrever, MEDIDAS, mudancas, nuncaVieram, ORDEM, parou, resumir, type Medida, type Resumo, type SaudeNaTela } from "../motor/saude";
import type { Exames as DadosDosExames } from "../motor/exames";
import { diaEHora, duracao, maiuscula, nomeDoDia, porExtenso } from "../motor/tarefas";
import { buscar, type Cortana } from "../usarCortana";
import { Exames } from "./Exames";
import { Relogio } from "./Relogio";
import { Batimentos, Fio, Historia, Noite, Tabela, TabelaDasHoras } from "./Grafico";

function usarSaude({ conexao }: Cortana) {
  const [lida, setLida] = useState<SaudeNaTela>();
  const [falha, setFalha] = useState<string>();
  const [exames, setExames] = useState<DadosDosExames | null>();
  const [falhaDosExames, setFalhaDosExames] = useState<string>();
  const ler = useCallback(() => {
    void buscar<SaudeNaTela>("saude").then((s) => { setLida(s); setFalha(undefined); }, (e: Error) => setFalha(e.message));
    void buscar<DadosDosExames | null>("exames").then((x) => { setExames(x); setFalhaDosExames(undefined); }, (e: Error) => setFalhaDosExames(e.message));
  }, []);
  const exemplo = !!lida?.origem.exemplo;
  useEffect(() => {
    if (conexao !== "conectada") return;
    ler();
    const relogio = setInterval(() => { if (!document.hidden) ler(); }, (exemplo ? 1 : 10) * 60_000); // os inventados saem logo que chega a primeira medida
    return () => clearInterval(relogio);
  }, [conexao, ler, exemplo]);
  return { lida, falha, ler, exames, falhaDosExames };
}

function lugarEmTexto(r: Resumo, nunca: boolean): string {
  if (nunca) return "Ainda não chegou";
  if (r.valor === undefined) return MEDIDAS[r.medida].avulsa ? "Não mediu neste dia" : "Sem medida neste dia";
  if (r.parcial) return "Até agora";
  if (!r.lugar) return "Poucas medidas para comparar";
  return r.lugar === "dentro" ? "No seu costume" : `${maiuscula(r.lugar)} do costume`;
}

export function Saude({ cortana, esfera, estado, aoFechar }: { cortana: Cortana; esfera: ReactNode; estado: ReactNode; aoFechar: () => void }) {
  const { lida, falha, ler, exames, falhaDosExames } = usarSaude(cortana);
  const [quantos, setQuantos] = useState(30);
  const [escolhida, setEscolhida] = useState<string>(); // sem escolha, é hoje, também depois da meia-noite
  const [medida, setMedida] = useState<Medida>("repouso");
  const [aba, setAba] = useState<"relogio" | "exames">(); // sem escolha, os exames, que são reais, vêm antes dos números de exemplo
  const [ligando, setLigando] = useState(false);
  const dias = lida?.dias ?? [], janela = dias.slice(-quantos), hoje = dias.at(-1)?.data ?? "";
  const n = janela.findIndex((d) => d.data === escolhida), i = n < 0 ? janela.length - 1 : n, dia = janela[i];
  const escolher = (data?: string) => setEscolhida(data === hoje ? undefined : data);
  const resumos = dia ? ORDEM.map((m) => resumir(dias, m, dia.data)) : [], mudou = mudancas(resumos), nunca = nuncaVieram(dias);
  const temExames = !!exames || !!falhaDosExames, nosExames = temExames && (aba ?? (lida?.origem.exemplo ? "exames" : "relogio")) === "exames";
  const ligar = !DE_FORA && <button type="button" className="discreto" aria-expanded={ligando} onClick={() => setLigando(!ligando)}>{ligando ? "Esconder" : lida?.origem.exemplo ? "Ligar o relógio" : "Relógio e telefone"}</button>;
  return (
    <section className="saude" aria-label="Saúde">
      <header>
        {esfera}
        <div><h2>Saúde</h2><div className="estado">{estado}</div></div>
        <button type="button" className="discreto" onClick={aoFechar}>Fechar</button>
      </header>
      {cortana.conversa.pedidos.length > 0 && <p className="espera">Há um pedido esperando a sua aprovação na conversa. <button type="button" className="discreto" onClick={aoFechar}>Ver</button></p>}
      {temExames && <div className="abas" role="group" aria-label="O que ver">{([["relogio", "Relógio"], ["exames", "Exames"]] as const).map(([a, nome]) => <button key={a} type="button" className="discreto" aria-pressed={(a === "exames") === nosExames} onClick={() => setAba(a)}>{nome}</button>)}</div>}
      {nosExames && falhaDosExames && <p className="alerta" role="alert">{falhaDosExames} <button type="button" className="discreto" onClick={ler}>Tentar de novo</button></p>}
      {nosExames && exames && <div className="corpo" tabIndex={0}><Exames exames={exames} /></div>}
      {!nosExames && falha && <p className="alerta" role="alert">{falha} <button type="button" className="discreto" onClick={ler}>Tentar de novo</button></p>}
      {!nosExames && !lida && !falha && <p role="status">Lendo os dados.</p>}
      {!nosExames && lida?.origem.exemplo && <p className="exemplo"><strong>Dados de exemplo.</strong> Números inventados: ainda não chegou nenhuma medida do seu relógio. {DE_FORA ? "Para ligá-lo, use a tela do computador." : ligar}</p>}
      {!nosExames && lida && parou(lida.origem) && <p className="alerta" role="alert">O telefone não manda nada desde {diaEHora(lida.origem.recebido!)}. Nele, veja se o Tailscale está ligado, abra o Life Dashboard e toque em Sync Now.</p>}
      {!nosExames && lida && dia && (
        <div className="corpo" tabIndex={0}>
          {ligando && !DE_FORA && <Relogio aoMudar={ler} />}
          <div className="quando">
            <button type="button" className="discreto" aria-label="Dia anterior" disabled={i <= 0} onClick={() => escolher(janela[i - 1].data)}>‹</button>
            <button type="button" className="discreto" aria-label="Dia seguinte" disabled={dia.data === hoje} onClick={() => escolher(janela[i + 1].data)}>›</button>
            <h3>{maiuscula(nomeDoDia(dia.data, hoje))}<small>{porExtenso(dia.data)}</small></h3>
            <div role="group" aria-label="Período">{[7, 30].map((q) => <button key={q} type="button" className="discreto" aria-pressed={quantos === q} onClick={() => setQuantos(q)}>{q} dias</button>)}</div>
          </div>

          <section className="mudou" aria-label="O que saiu do costume">
            {mudou.length > 0
              ? <><h4>Fora do seu costume neste dia</h4><ul>{mudou.map((t) => <li key={t}>{t}</li>)}</ul></>
              : <p>{resumos.some((r) => r.lugar) ? "Nada fora do seu costume neste dia." : "Não há medidas para comparar neste dia."}</p>}
          </section>

          <div className="medidas" role="group" aria-label="Escolha a medida do gráfico">
            {resumos.map((r) => (
              <button key={r.medida} type="button" aria-pressed={medida === r.medida} className={r.lugar && r.lugar !== "dentro" ? "fora" : undefined} onClick={() => setMedida(r.medida)}>
                <span>{MEDIDAS[r.medida].nome}</span>
                <strong>{r.valor === undefined ? "–" : escrever(r.medida, r.valor, r.minima)}{r.valor !== undefined && MEDIDAS[r.medida].unidade && <small>{MEDIDAS[r.medida].unidade}</small>}</strong>
                <Fio janela={janela} medida={r.medida} />
                <em>{lugarEmTexto(r, nunca.includes(r.medida))}</em>
              </button>
            ))}
          </div>

          <section aria-label={MEDIDAS[medida].nome}>
            <h4>{MEDIDAS[medida].nome} <small>{MEDIDAS[medida].explica}</small></h4>
            <Historia dias={dias} janela={janela} medida={medida} data={dia.data} aoEscolher={escolher} />
          </section>

          <div className="dupla">
            <section aria-label="Batimentos do dia"><h4>Batimentos no dia <small>menor e maior de cada hora, em bpm</small></h4><Batimentos dia={dia} /></section>
            <section aria-label="A noite"><h4>A noite <small>{dia.sono ? `${comUnidade("sono", dia.valores.sono ?? 0)} dormindo` : ""}</small></h4><Noite sono={dia.sono} semFases={dia.valores.sono !== undefined} /></section>
          </div>

          <section aria-label="Treinos">
            <h4>Treinos</h4>
            {dia.treinos.length ? <ul className="treinos">{dia.treinos.map((t, n) => <li key={n}><strong>{t.nome}</strong> às {t.de}, {[duracao(t.minutos), t.kcal && `${t.kcal} kcal`, t.media && `média de ${t.media} bpm`].filter(Boolean).join(", ")}</li>)}</ul> : <p className="fraco">Nenhum treino neste dia.</p>}
          </section>

          <details><summary>Ver os números em tabela</summary><Tabela janela={janela} />{dia.batimentos.length > 0 && <TabelaDasHoras dia={dia} />}</details>
          <p className="fraco">Origem: {lida.origem.nome}{lida.origem.recebido ? `. Última chegada ${diaEHora(lida.origem.recebido)}` : `, lido ${diaEHora(lida.origem.em)}`}. O costume vem dos seus 28 dias anteriores. É só uma comparação com as suas próprias semanas, não um diagnóstico. Estes dados não vão para o Claude.</p>
          {!lida.origem.exemplo && ligar && <p>{ligar}</p>}
        </div>
      )}
    </section>
  );
}
