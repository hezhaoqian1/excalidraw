/**
 * DON'T depend on anything from the outside like `promiseTry`, as this module is part of a separate lazy-loaded chunk.
 *
 * Including anything from the main chunk would include the whole chunk by default.
 * Even it it would be tree-shaken during build, it won't be tree-shaken in dev.
 *
 * In the future consider separating common utils into a separate shared chunk.
 */

import bindings from "./woff2-bindings";
import binary from "./woff2-wasm";

/**
 * Lazy loads wasm and respective bindings for woff2 compression and decompression.
 */
interface Woff2Vector {
  size: () => number;
  get: (index: number) => number;
  delete?: () => void;
}

let loadedWasm: ReturnType<typeof load> | null = null;

// re-map from internal vector into byte array and free C++ vector memory
function convertFromVecToUint8Array(
  vector: Woff2Vector,
): Uint8Array<ArrayBuffer> {
  try {
    const len = vector.size();
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      out[i] = vector.get(i);
    }

    return out;
  } finally {
    vector?.delete?.();
  }
}

// TODO: consider adding support for fetching the wasm from an URL (external CDN, data URL, etc.)
const load = (): Promise<{
  compress: (buffer: ArrayBuffer) => Uint8Array<ArrayBuffer>;
  decompress: (buffer: ArrayBuffer) => Uint8Array<ArrayBuffer>;
}> => {
  return new Promise((resolve, reject) => {
    try {
      // initializing the module manually, so that we could pass in the wasm binary
      // note that the `bindings.then` is not not promise/A+ compliant, hence the need for another explicit try/catch
      bindings({
        wasmBinary: binary,
        onAbort: (reason: unknown) => {
          reject(reason instanceof Error ? reason : new Error(String(reason)));
        },
      }).then(
        (module: {
          woff2Enc: (buffer: ArrayBuffer, byteLength: number) => Woff2Vector;
          woff2Dec: (buffer: ArrayBuffer, byteLength: number) => Woff2Vector;
        }) => {
          try {
            // re-exporting only compress and decompress functions (also avoids infinite loop inside emscripten bindings)
            const woff2 = {
              compress: (buffer: ArrayBuffer) =>
                convertFromVecToUint8Array(
                  module.woff2Enc(buffer, buffer.byteLength),
                ),
              decompress: (buffer: ArrayBuffer) =>
                convertFromVecToUint8Array(
                  module.woff2Dec(buffer, buffer.byteLength),
                ),
            };

            resolve(woff2);
          } catch (e) {
            reject(e);
          }
        },
      );
    } catch (e) {
      reject(e);
    }
  });
};

// lazy loaded default export
export default (): ReturnType<typeof load> => {
  if (!loadedWasm) {
    const pending = load().catch((error) => {
      if (loadedWasm === pending) {
        loadedWasm = null;
      }
      throw error;
    });
    loadedWasm = pending;
  }

  return loadedWasm;
};
