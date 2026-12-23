// O uso do plano do Claude, com números inventados.
import assert from "node:assert/strict";
import { test } from "node:test";
import { avisosDoPlano, lerPlano } from "../plano.ts";

const AGORA = new Date(2026, 10, 3, 12).getTime(), volta = AGORA + 7_200_000;
const info = (cinco: number, semana: number) => ({ status: "allowed", unifiedWindows: { five_hour: { utilization: cinco, resetsAt: volta / 1000 }, seven_day: { utilization: semana, resetsAt: volta / 1000 } } });

test("lê as duas janelas e ignora o que vier em outro formato", () => {
  assert.deepEqual(lerPlano(info(0.514, 0.07), AGORA), { cinco: { uso: 51, volta }, semana: { uso: 7, volta }, lido: AGORA });
  for (const ruim of [undefined, null, {}, { unifiedWindows: null }, { unifiedWindows: { five_hour: { utilization: "51%", resetsAt: null } } }]) assert.equal(lerPlano(ruim, AGORA), undefined);
});

test("só avisa perto do fim, e o aviso da mesma janela tem sempre o mesmo id", () => {
  assert.deepEqual(avisosDoPlano(lerPlano(info(0.84, 0.5), AGORA)!), []);
  const [a, ...resto] = avisosDoPlano(lerPlano(info(0.3, 0.9), AGORA)!);
  assert.equal(resto.length, 0);
  assert.match(a.texto, /limite da semana .* está em 90%.*03\/11, 14:00/);
  assert.equal(avisosDoPlano(lerPlano(info(0.3, 0.97), AGORA + 60_000)!)[0].id, a.id);
});
