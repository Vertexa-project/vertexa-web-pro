// O react-pdf relê o PNG do logo e da marca em CADA página e o png-js abria um Web Worker por leitura só para descompactar
// uma imagem pequena: 9 páginas = 9 workers, 0,3 a 0,8 s no fim de todo PDF (Quadro #3428, D282). Aqui a mesma
// descompactação roda direto, em cerca de 1 ms por imagem. O build para se o png-js mudar e a troca deixar de valer.
import type { Plugin } from "vite";

const FROM = /import \{ unzlib \} from ['"]fflate['"];/;
const TO = `import { unzlibSync } from 'fflate';
const unzlib = (data, cb) => {
  let out;
  try { out = unzlibSync(data); } catch (err) { cb(err, null); return; }
  cb(null, out);
};`;

export const isPngJsBrowser = (id: string): boolean => /[\\/]png-js[\\/].*png-js\.browser\.js$/.test(id.split("?")[0]);

export function inlinePngInflate(code: string): string {
  if (!FROM.test(code)) throw new Error("png-js mudou: rever scripts/vite-png-sync.ts (descompactação do PNG nos PDFs)");
  return code.replace(FROM, TO);
}

export function pngSyncPlugin(): Plugin {
  return {
    name: "vertexa-png-sync",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      return isPngJsBrowser(id) ? { code: inlinePngInflate(code), map: null } : null;
    },
  };
}
