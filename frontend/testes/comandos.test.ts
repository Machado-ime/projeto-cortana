import { expect, test } from "vitest";
import { comandoDaTela } from "../src/motor/comandos";

const lido = (t: string) => { const c = comandoDaTela(t); return c && Object.values(c).join(" "); };

test("frase curta que a própria tela obedece, escrita ou falada", () => {
  for (const [frase, esperado] of [
    ["Abre as tarefas", "abrir tarefas"], ["Cortana, abra a lista de tarefas, por favor.", "abrir tarefas"], ["Cortando, abre o painel de tarefas", "abrir tarefas"], ["vai para projetos", "abrir projetos"],
    ["abre o sistema", "abrir sistema"], ["Abrir configurações", "abrir configuracoes"], ["abre as conversas anteriores", "abrir configuracoes"], ["abre a minha agenda", "abrir agenda"],
    ["abre a nutrição", "abrir nutricao"], ["abre os agentes", "abrir agentes"], ["me mostra o painel dos agentes", "abrir agentes"], ["fecha os agentes", "fechar"], ["me mostra a tela de projetos", "abrir projetos"], ["abre os avisos", "abrir avisos"],
    ["Fecha", "fechar"], ["fecha as tarefas", "fechar"], ["feche o painel", "fechar"], ["fechar isso", "fechar"],
    ["Desliga a voz", "voz false"], ["liga a voz", "voz true"], ["ativa a sua voz", "voz true"], ["fica muda", "voz false"], ["não fala mais", "voz false"],
    ["desligue o microfone", "escuta false"], ["liga a escuta", "escuta true"], ["para de me ouvir", "escuta false"],
    ["desliga o OpenProject", "openproject false"], ["liga o open project", "openproject true"],
    ["Para!", "parar"], ["pare de falar", "parar"], ["silêncio", "parar"], ["repete", "repetir"], ["Pode repetir o que você disse?", "repetir"], ["não ouvi", "repetir"],
    ["recolhe o chat", "conversa false"], ["Esconde a conversa, por favor", "conversa false"], ["fecha o chat", "conversa false"], ["abre o chat", "conversa true"], ["Cortana, mostra a conversa", "conversa true"],
    ["abre uma nova conversa", "nova"], ["nova conversa", "nova"], ["começa uma conversa nova", "nova"], ["Limpa a tela", "nova"],
  ]) expect(lido(frase), frase).toBe(esperado);
});

test("com qualquer palavra a mais, é assunto para ela", () => {
  for (const frase of ["", "Cortana", "fecha o dia", "vamos fechar o dia", "fecha a conta do banco", "abre a agenda de amanhã", "abre a tarefa do banco", "abre uma tarefa nova", "abre o constructor", "mostra as tarefas", "tarefas",
    "liga para o banco", "liga a voz do meu avô", "desliga o computador", "lembra de desligar o som", "para amanhã", "para de me lembrar disso", "repete toda segunda", "repete o treino amanhã", "não quero que você repita",
    "quero uma conversa com o professor", "abre a conversa de ontem", "recolhe o lixo", "fecha a conversa com o banco", "limpa a casa", "não fala mais disso com ninguém", "não abre as tarefas", "abre as tarefas e me diz qual é a mais urgente"]) expect(comandoDaTela(frase), frase).toBeUndefined();
});
