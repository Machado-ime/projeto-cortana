// O COFRE guarda a identidade deste navegador e a credencial que o Gateway
// emitiu para ele. Fica no IndexedDB, um banco de dados do próprio navegador.
//
// Nada é guardado em texto aberto:
//  - a chave de identidade é criada como "não exportável": o navegador a usa
//    para assinar, mas nem este código consegue ler o conteúdo dela;
//  - a credencial é cifrada com uma segunda chave, também não exportável.

import type { GatewayBrowserDeviceIdentity, GatewayBrowserDeviceTokenStore } from "@openclaw/gateway-client/browser";

export interface Cofre {
  identidade(): Promise<GatewayBrowserDeviceIdentity>;
  credencial: GatewayBrowserDeviceTokenStore;
  temCredencial(): Promise<boolean>;
  esvaziar(): Promise<void>;
}

/** Onde o cofre guarda as coisas: IndexedDB no navegador, memória nos testes. */
export interface Gaveta {
  ler<T>(nome: string): Promise<T | undefined>;
  gravar(nome: string, valor: unknown): Promise<void>;
  limpar(): Promise<void>;
}

type ChaveGuardada = { deviceId: string; publicKey: string; privada: CryptoKey };
type CredencialGuardada = { dono: string; iv: Uint8Array<ArrayBuffer>; cifrado: ArrayBuffer; scopes: string[] };

const texto = new TextEncoder();

function base64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function hexadecimal(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function criarCofre(gaveta: Gaveta): Cofre {
  let chave: Promise<ChaveGuardada> | undefined;

  async function obterChave(): Promise<ChaveGuardada> {
    const guardada = await gaveta.ler<ChaveGuardada>("identidade");
    if (guardada) return guardada;
    const par = (await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"])) as CryptoKeyPair;
    const publica = await crypto.subtle.exportKey("raw", par.publicKey);
    const nova: ChaveGuardada = {
      // O protocolo define o nome do dispositivo como a "impressão digital" da chave.
      deviceId: hexadecimal(await crypto.subtle.digest("SHA-256", publica)),
      publicKey: base64url(publica),
      privada: par.privateKey,
    };
    await gaveta.gravar("identidade", nova);
    return nova;
  }

  async function obterCifra(): Promise<CryptoKey> {
    const guardada = await gaveta.ler<CryptoKey>("cifra");
    if (guardada) return guardada;
    const nova = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await gaveta.gravar("cifra", nova);
    return nova;
  }

  return {
    async identidade() {
      // Uma promessa só, para duas chamadas ao mesmo tempo não criarem duas chaves.
      chave ??= obterChave();
      const { deviceId, publicKey, privada } = await chave;
      return {
        deviceId,
        publicKey,
        sign: async (dados) => base64url(await crypto.subtle.sign("Ed25519", privada, texto.encode(dados))),
      };
    },

    credencial: {
      async load({ deviceId, role }) {
        const c = await gaveta.ler<CredencialGuardada>("credencial");
        if (!c || c.dono !== `${deviceId}:${role}`) return null;
        try {
          const aberto = await crypto.subtle.decrypt({ name: "AES-GCM", iv: c.iv }, await obterCifra(), c.cifrado);
          return { token: new TextDecoder().decode(aberto), scopes: c.scopes };
        } catch {
          return null; // cofre danificado: basta parear de novo
        }
      },
      async store({ deviceId, role, token, scopes }) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cifrado = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await obterCifra(), texto.encode(token));
        await gaveta.gravar("credencial", { dono: `${deviceId}:${role}`, iv, cifrado, scopes } satisfies CredencialGuardada);
      },
      async clear() {
        await gaveta.gravar("credencial", undefined);
      },
    },

    temCredencial: async () => (await gaveta.ler("credencial")) !== undefined,

    async esvaziar() {
      chave = undefined;
      await gaveta.limpar();
    },
  };
}

/** Gaveta do navegador. Cada Gateway tem a sua, para não misturar credenciais. */
export function gavetaDoNavegador(gateway: string): Gaveta {
  let banco: Promise<IDBDatabase> | undefined;
  const abrir = () =>
    (banco ??= new Promise<IDBDatabase>((ok, erro) => {
      const pedido = indexedDB.open(`cortana:${gateway}`, 1);
      pedido.onupgradeneeded = () => pedido.result.createObjectStore("cofre");
      pedido.onsuccess = () => ok(pedido.result);
      pedido.onerror = () => erro(pedido.error);
    }));

  async function usar<T>(modo: IDBTransactionMode, acao: (loja: IDBObjectStore) => IDBRequest): Promise<T> {
    const transacao = (await abrir()).transaction("cofre", modo);
    const pedido = acao(transacao.objectStore("cofre"));
    return new Promise<T>((ok, erro) => {
      transacao.oncomplete = () => ok(pedido.result as T);
      transacao.onerror = transacao.onabort = () => erro(transacao.error);
    });
  }

  return {
    ler: (nome) => usar("readonly", (loja) => loja.get(nome)),
    gravar: (nome, valor) =>
      usar<void>("readwrite", (loja) => (valor === undefined ? loja.delete(nome) : loja.put(valor, nome))),
    limpar: () => usar<void>("readwrite", (loja) => loja.clear()),
  };
}
