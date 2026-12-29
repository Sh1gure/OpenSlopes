import { tr } from './locale.js';
// JavaScriptCore and Android's isolated JS engine have no DOM. The wire
// format is strictly ASCII (ISO dates, IDs, numeric fields and ciphertext).
import { fromByteArray, toByteArray } from 'base64-js';

if (typeof globalThis.btoa!=='function') {
  globalThis.btoa=raw=>fromByteArray(Uint8Array.from(raw,c=>c.charCodeAt(0)));
  globalThis.atob=raw=>String.fromCharCode(...toByteArray(raw.padEnd(Math.ceil(raw.length/4)*4,'=')));
}
if (typeof globalThis.TextEncoder!=='function') {
  globalThis.TextEncoder=class {
    encode(text) {
      if (/[^\x00-\x7F]/.test(text)) throw new Error(tr('Non-ASCII message.'));
      return Uint8Array.from(text,c=>c.charCodeAt(0));
    }
  };
  globalThis.TextDecoder=class {
    decode(bytes) {return String.fromCharCode(...bytes);}
  };
}
