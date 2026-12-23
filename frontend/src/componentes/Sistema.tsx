import { useEffect, useState } from "react";
import { duracao, nomeDoPrograma, tamanho, uso, velocidade, type Leitura } from "../motor/sistema";
import type { Cortana } from "../usarCortana";

/** Recebe os números enquanto o painel está aberto e a aba, visível. */
function usarSistema(): { leitura?: Leitura; falha?: string } {
  const [agora, setAgora] = useState<{ leitura?: Leitura; falha?: string }>({});
  useEffect(() => {
    let linha: EventSource | undefined;
    const conferir = () => {
      if (document.hidden) { linha?.close(); linha = undefined; return; }
      if (linha) return;
      linha = new EventSource("/motor/sistema");
      linha.onmessage = (e) => setAgora(JSON.parse(e.data));
      linha.onerror = () => setAgora({ falha: "A Cortana não está enviando os dados do computador." });
    };
    conferir();
    document.addEventListener("visibilitychange", conferir);
    return () => { document.removeEventListener("visibilitychange", conferir); linha?.close(); };
  }, []);
  return agora;
}

function Medidor({ nome, valor, detalhe, alto }: { nome: string; valor: number; detalhe: string; alto?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(valor)));
  return (
    <div className={alto ? "medidor alto" : "medidor"}>
      <span>{nome}{alto && <em>{alto}</em>}</span><strong>{v}%</strong>
      <div className="trilho" role="meter" aria-label={nome} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${v}%` }} /></div>
      <small>{detalhe}</small>
    </div>
  );
}

export function Sistema({ cortana }: { cortana: Cortana }) {
  const { leitura: l, falha } = usarSistema();
  return (
    <div className="sistema">
      {falha && <p role="alert">{falha} Feche e abra este painel para tentar de novo.</p>}
      {!l && !falha && <p role="status">Lendo o computador. Leva alguns segundos.</p>}
      {l && (
        <>
          <h3>Computador <small>{l.sistema.replace("Microsoft ", "")}</small></h3>
          <Medidor nome="Processador" valor={l.cpu} alto={l.cpu >= 90 ? "no limite" : undefined} detalhe={`${l.processador.replace(/\((R|TM)\)/g, "")}, ${l.nucleos} núcleos lógicos`} />
          <Medidor nome="Memória" valor={uso(l.memoria)} alto={uso(l.memoria) >= 90 ? "quase cheia" : undefined} detalhe={`${tamanho(l.memoria.livre)} livres de ${tamanho(l.memoria.total)}`} />
          {l.discos.map((d) => (
            <Medidor key={d.letra} nome={`Armazenamento ${d.letra}`} valor={uso(d)} alto={uso(d) >= 90 ? "quase cheio" : undefined} detalhe={`${tamanho(d.livre)} livres de ${tamanho(d.total)}`} />
          ))}
          {l.bateria && <Medidor nome="Bateria" valor={l.bateria.carga} alto={l.bateria.carga <= 20 && !l.bateria.tomada ? "baixa" : undefined} detalhe={l.bateria.tomada ? "Na tomada" : "Fora da tomada"} />}
          <dl>
            <dt>Internet</dt><dd>recebendo {velocidade(l.rede.desce)}, enviando {velocidade(l.rede.sobe)}</dd>
            <dt>Disco</dt><dd>{Math.round(l.atividadeDoDisco)}% do tempo ocupado</dd>
            <dt>Ligado há</dt><dd>{duracao(l.ligadoHa)}</dd>
          </dl>
          {l.programas.length > 0 && (
            <>
              <h3>Quem mais usa memória</h3>
              <dl className="programas">{l.programas.map((p) => <div key={p.nome}><dt>{nomeDoPrograma(p.nome)}</dt><dd>{tamanho(p.memoria)}</dd></div>)}</dl>
            </>
          )}
        </>
      )}
      <h3>Cortana <small>dentro do Ubuntu</small></h3>
      <dl>
        {l?.ubuntu && <><dt>Memória</dt><dd>{tamanho(l.ubuntu.total - l.ubuntu.livre)} em uso, de até {tamanho(l.ubuntu.total)} que o Ubuntu pode pegar do Windows</dd></>}
        <dt>Motor</dt><dd>{cortana.conexao === "conectada" ? "no ar, neste computador" : "sem conexão"}</dd>
        <dt>Modelo</dt><dd>{cortana.conversa.modelo || "desconhecido"}</dd>
        <dt>Conta</dt><dd>login do seu plano do Claude</dd>
        <dt>Mudanças</dt><dd>só com o seu clique em Aprovar</dd>
      </dl>
    </div>
  );
}
