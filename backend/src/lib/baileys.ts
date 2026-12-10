export type BaileysModule = typeof import('@whiskeysockets/baileys');

let baileysPromise: Promise<BaileysModule> | null = null;

/**
 * Carrega o pacote ESM `@whiskeysockets/baileys` uma única vez em runtime CommonJS.
 */
export function loadBaileys(): Promise<BaileysModule> {
  if (!baileysPromise) {
    baileysPromise = import('@whiskeysockets/baileys');
  }
  return baileysPromise;
}
