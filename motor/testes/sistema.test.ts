// O painel Sistema, sem PowerShell: um programa inventado faz o papel do Windows.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { memoriaDoUbuntu, ROTEIRO, Sistema, type Noticia } from "../sistema.ts";

const pasta = mkdtempSync(`${tmpdir()}/sistema-`);
const vivo = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const ate = async (certo: () => boolean) => { for (let i = 0; i < 200 && !certo(); i++) await new Promise((ok) => setTimeout(ok, 20)); assert.ok(certo()); };

test("lê só enquanto alguém olha, com um programa só para todas as telas", async () => {
  const s = new Sistema({ comando: ["sh", "-c", `echo $$ >> ${pasta}/pids; while :; do echo '{"cpu":12}'; echo lixo; sleep 0.05; done`], descanso: 60 });
  await new Promise((ok) => setTimeout(ok, 50));
  assert.ok(!existsSync(`${pasta}/pids`));
  const a: Noticia[] = [], b: Noticia[] = [];
  const fecharA = s.assistir((n) => a.push(n)), fecharB = s.assistir((n) => b.push(n));
  await ate(() => a.length > 1 && b.length > 1);
  assert.ok("leitura" in a[0] && a[0].leitura.cpu === 12 && a[0].leitura.ubuntu!.total > 0);
  const pids = readFileSync(`${pasta}/pids`, "utf-8").trim().split("\n").map(Number);
  assert.equal(pids.length, 1);
  fecharA(); fecharA();
  await new Promise((ok) => setTimeout(ok, 150));
  assert.ok(vivo(pids[0]));
  fecharB();
  await ate(() => !vivo(pids[0]));
  assert.ok(![...a, ...b].some((n) => "falha" in n));
});

test("se a leitura cai ou não existe, a tela fica sabendo e pode tentar de novo", async () => {
  for (const comando of [["sh", "-c", "exit 1"], [`${pasta}/nao-existe`]]) {
    const s = new Sistema({ comando });
    for (let vez = 0; vez < 2; vez++) {
      const n = await new Promise<Noticia>((ok) => { const fechar = s.assistir((x) => { fechar(); ok(x); }); });
      assert.ok("falha" in n);
    }
    s.desligar();
  }
});

test("o roteiro do Windows não usa aspas duplas; a memória do Ubuntu sai em bytes", () => {
  assert.ok(!ROTEIRO.includes('"'));
  assert.deepEqual(memoriaDoUbuntu("MemTotal:  10 kB\nMemFree: 1 kB\nMemAvailable:   4 kB\n"), { total: 10240, livre: 4096 });
  assert.equal(memoriaDoUbuntu(""), undefined);
});
