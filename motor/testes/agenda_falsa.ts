// UMA AGENDA INVENTADA para os testes: a agenda.py de verdade roda, mas lê um
// calendário daqui em vez de baixar o do Google.

import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DE_VERDADE = fileURLToPath(new URL("../../agenda/agenda.py", import.meta.url));

/** Põe a agenda.py de mentira na pasta de scripts do teste. CORTANA_AGENDA aponta para o calendário; vazio, a leitura falha. */
export function instalarAgendaFalsa(scripts: string): void {
  mkdirSync(`${scripts}agenda`, { recursive: true });
  writeFileSync(`${scripts}agenda/agenda.py`, `import io, os, runpy, tempfile, urllib.request
calendario = open(os.environ["CORTANA_AGENDA"], "rb").read()
class Resposta(io.BytesIO):
    def geturl(self): return "https://calendar.google.com/"
def abrir(*_, **__):
    if not calendario: raise TimeoutError
    return Resposta(calendario)
urllib.request.urlopen = abrir
with tempfile.NamedTemporaryFile("w") as endereco:
    endereco.write("https://calendar.google.com/calendar/ical/teste%40exemplo.com/private-inventado/basic.ics")
    endereco.flush()
    os.environ["CORTANA_AGENDA"] = endereco.name
    os.environ["CORTANA_AGENDA_GOOGLE"] = "/nao-existe"
    runpy.run_path(${JSON.stringify(DE_VERDADE)}, run_name="__main__")
`);
}

const junto = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

/** Cada linha: "14:00-15:30  Título  [Lugar]" ou "dia todo  Título". `emDias`: 0 é hoje, 1 é amanhã. */
export function calendario(linhas: string[], emDias = 0): string {
  const dia = (n: number) => { const d = new Date(); return junto(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
  return linhas.map((l, i) => {
    const [, de, ate, titulo, lugar] = /^(?:dia todo|(\d\d:\d\d)-(\d\d:\d\d)) {2}(.+?)(?: {2}\[(.+)\])?$/.exec(l) ?? [];
    if (!titulo) throw new Error(`Linha de agenda inválida: ${l}`);
    const h = (hora: string) => `T${hora.replace(":", "")}00`;
    const quando = de ? [`DTSTART:${dia(emDias)}${h(de)}`, `DTEND:${dia(emDias + (ate <= de ? 1 : 0))}${h(ate)}`] : [`DTSTART;VALUE=DATE:${dia(emDias)}`, `DTEND;VALUE=DATE:${dia(emDias + 1)}`];
    return ["BEGIN:VEVENT", `UID:${emDias}-${i}`, ...quando, `SUMMARY:${titulo}`, ...(lugar ? [`LOCATION:${lugar}`] : []), "END:VEVENT", ""].join("\n");
  }).join("");
}
export const emCalendario = (...eventos: string[]) => `BEGIN:VCALENDAR\n${eventos.join("")}END:VCALENDAR\n`;
