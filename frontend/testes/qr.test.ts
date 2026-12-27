import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { codigoDoEndereco, enderecoComCodigo, gerarQr } from "../src/qr";

const CASA = "aparelho.tail0a1b2c.ts.net"; // inventado, do tamanho de um de verdade

describe("QR code para autorizar o telefone", () => {
  it("desenha a grade que um leitor de verdade leu", () => {
    // Conferida com o leitor do OpenCV em 26/12/2026. Se mudar o desenho, leia de novo antes de trocar o valor.
    const grade = gerarQr(enderecoComCodigo(CASA, "12345678")).map((l) => l.map(Number).join("")).join("\n");
    expect(grade.split("\n")).toHaveLength(33);
    expect(createHash("sha256").update(grade).digest("hex").slice(0, 16)).toBe("d16c875577f80b41");
  });
  it("cabe o maior endereço do Tailscale e recusa o que não cabe", () => {
    expect(gerarQr("x".repeat(106))).toHaveLength(41);
    expect(gerarQr("x".repeat(287))).toHaveLength(65);
    expect(() => gerarQr("x".repeat(288))).toThrow(/longo/);
  });
  it("nas grades maiores, que levam a chave do relógio, diz também a versão", () => {
    // De 7 a 12, todas lidas com o OpenCV em 27/12/2026.
    const grade = gerarQr("x".repeat(200)), versao = Array.from({ length: 18 }, (_, i) => Number(grade[Math.floor(i / 3)][57 - 11 + (i % 3)])).reduceRight((n, b) => n * 2 + b, 0);
    expect([grade.length, versao]).toEqual([57, 0xa4d3]); // o valor da norma para a versão 10
  });
  it("só aceita um código de 8 números", () => {
    expect(codigoDoEndereco(new URL(enderecoComCodigo(CASA, "00123456")).hash)).toBe("00123456");
    for (const ruim of ["", "#", "#codigo=", "#codigo=1234567", "#codigo=123456789", "#codigo=1234567a", "#codigo=12345678&x=1", "#codigo=12345678\n", "#outro=12345678", "codigo=12345678"]) {
      expect(codigoDoEndereco(ruim), JSON.stringify(ruim)).toBeUndefined();
    }
  });
});
