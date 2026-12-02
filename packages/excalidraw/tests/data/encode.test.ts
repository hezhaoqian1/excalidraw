import { vi } from "vitest";

import {
  base64ToArrayBuffer,
  base64ToString,
  base64urlToString,
  compressData,
  concatBuffers,
  decode,
  decompressData,
  encode,
  splitBuffers,
  stringToBase64,
  toByteString,
} from "../../data/encode";
import {
  IV_LENGTH_BYTES,
  createIV,
  decryptData,
  encryptData,
  generateEncryptionKey,
  getCryptoKey,
} from "../../data/encryption";

const makeConcatBuffer = (
  version: number,
  chunks: readonly Uint8Array[],
): Uint8Array<ArrayBuffer> => {
  const totalBytes =
    4 + chunks.reduce((sum, chunk) => sum + 4 + chunk.byteLength, 0);
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  let cursor = 0;
  view.setUint32(cursor, version);
  cursor += 4;
  for (const chunk of chunks) {
    view.setUint32(cursor, chunk.byteLength);
    cursor += 4;
    out.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
};

describe("data/encode binary codec hardening (#105)", () => {
  it("base64ToArrayBuffer slices small Node Buffers without leaking the 8KB slab pool", () => {
    const payload = "Hello";
    const base64 = stringToBase64(payload);
    const arrayBuffer = base64ToArrayBuffer(base64);

    expect(arrayBuffer).toBeInstanceOf(ArrayBuffer);
    expect(arrayBuffer.byteLength).toBe(5);
    expect(Array.from(new Uint8Array(arrayBuffer))).toEqual(
      Array.from(new TextEncoder().encode(payload)),
    );

    // Empty payload also returns a 0-byte standalone ArrayBuffer
    const emptyBuf = base64ToArrayBuffer("");
    expect(emptyBuf).toBeInstanceOf(ArrayBuffer);
    expect(emptyBuf.byteLength).toBe(0);
  });

  it("compressData -> decompressData round-trips Unicode/CJK, empty payloads, and non-zero byteOffset subarrays", async () => {
    const key = await generateEncryptionKey("string");

    // 1. Standard JSON metadata + Unicode/CJK payload
    const textPayload = "Excalidraw 你好世界 🚀 — binary codec test";
    const dataBytes = new TextEncoder().encode(textPayload);
    const encoded = await compressData(dataBytes, {
      encryptionKey: key,
      metadata: { mimeType: "text/plain", label: "日本語テスト" },
    });

    const decoded = await decompressData<{ mimeType: string; label: string }>(
      encoded,
      { decryptionKey: key },
    );
    expect(decoded.metadata).toEqual({
      mimeType: "text/plain",
      label: "日本語テスト",
    });
    expect(new TextDecoder().decode(decoded.data)).toBe(textPayload);

    // 2. Non-zero byteOffset subarray embedded inside a 0xFF-filled outer buffer
    //    (exposes DataView(buffer.buffer) offset bug when byteOffset > 0)
    const prefixLen = 17;
    const suffixLen = 19;
    const outer = new Uint8Array(prefixLen + encoded.byteLength + suffixLen);
    outer.fill(0xff);
    outer.set(encoded, prefixLen);
    const subarray = outer.subarray(prefixLen, prefixLen + encoded.byteLength);
    expect(subarray.byteOffset).toBe(prefixLen);

    const decodedSubarray = await decompressData<{
      mimeType: string;
      label: string;
    }>(subarray, { decryptionKey: key });
    expect(decodedSubarray.metadata).toEqual({
      mimeType: "text/plain",
      label: "日本語テスト",
    });
    expect(new TextDecoder().decode(decodedSubarray.data)).toBe(textPayload);

    // 3. Empty data payload round-trips cleanly
    const encodedEmpty = await compressData(new Uint8Array(0), {
      encryptionKey: key,
      metadata: { empty: true },
    });
    const decodedEmpty = await decompressData<{ empty: boolean }>(
      encodedEmpty,
      { decryptionKey: key },
    );
    expect(decodedEmpty.metadata).toEqual({ empty: true });
    expect(decodedEmpty.data.byteLength).toBe(0);
  });

  it("rejects malformed and truncated buffers in decompressData cleanly", async () => {
    const key = await generateEncryptionKey("string");

    // 1. Buffer shorter than 4-byte version header
    await expect(
      decompressData(new Uint8Array([0x01, 0x02]), { decryptionKey: key }),
    ).rejects.toThrow(/header bytes/i);

    // 2. Invalid version 0 (e.g. all-zero buffer)
    await expect(
      decompressData(makeConcatBuffer(0, [new Uint8Array([1, 2])]), {
        decryptionKey: key,
      }),
    ).rejects.toThrow(/invalid version 0/i);

    // 3. Trailing incomplete chunk size header (< 4 bytes left after valid chunk)
    const validOneChunk = makeConcatBuffer(1, [new Uint8Array([10, 20])]);
    const withTrailingFragment = new Uint8Array(validOneChunk.byteLength + 2);
    withTrailingFragment.set(validOneChunk, 0);
    withTrailingFragment.set([0xaa, 0xbb], validOneChunk.byteLength);
    await expect(
      decompressData(withTrailingFragment, { decryptionKey: key }),
    ).rejects.toThrow(/truncated chunk size header/i);

    // 4. Declared chunkSize exceeding remaining buffer bytes
    const truncatedChunk = new Uint8Array([
      0,
      0,
      0,
      1, // version 1
      0,
      0,
      0,
      50, // declared chunkSize = 50
      0xaa,
      0xbb, // only 2 bytes available
    ]);
    await expect(
      decompressData(truncatedChunk, { decryptionKey: key }),
    ).rejects.toThrow(/truncated chunk/i);

    // 5. Valid concatBuffers with fewer than 3 chunks throws descriptive error
    await expect(
      decompressData(concatBuffers(new Uint8Array([1])), {
        decryptionKey: key,
      }),
    ).rejects.toThrow(/expected 3 chunks/i);
  });

  it("concatBuffers and splitBuffers handle empty chunks, non-zero byteOffset subarrays, and malformed inputs strictly", () => {
    // 1. 0 chunks (header-only) round-trips cleanly to []
    const emptyConcat = concatBuffers();
    expect(emptyConcat.byteLength).toBe(4);
    expect(splitBuffers(emptyConcat)).toEqual([]);

    // 2. Empty chunk + non-empty subarray chunks + empty trailing chunk
    const backing = new Uint8Array([0xff, 0xff, 1, 2, 3, 4, 0xff, 0xff]);
    const subChunk = backing.subarray(2, 6);
    const multi = concatBuffers(
      new Uint8Array(0),
      subChunk,
      new Uint8Array([9, 8]),
      new Uint8Array(0),
    );
    const splitDirect = splitBuffers(multi);
    expect(splitDirect).toHaveLength(4);
    expect(Array.from(splitDirect[0])).toEqual([]);
    expect(Array.from(splitDirect[1])).toEqual([1, 2, 3, 4]);
    expect(Array.from(splitDirect[2])).toEqual([9, 8]);
    expect(Array.from(splitDirect[3])).toEqual([]);

    // 3. splitBuffers on a Uint8Array.subarray with non-zero byteOffset inside 0xFF-filled buffer
    const outer = new Uint8Array(11 + multi.byteLength + 13);
    outer.fill(0xff);
    outer.set(multi, 11);
    const subMulti = outer.subarray(11, 11 + multi.byteLength);
    expect(subMulti.byteOffset).toBe(11);
    const splitSub = splitBuffers(subMulti);
    expect(splitSub.map((chunk) => Array.from(chunk))).toEqual([
      [],
      [1, 2, 3, 4],
      [9, 8],
      [],
    ]);

    // 3b. splitBuffers on a pooled Node Buffer returns isolated standalone Uint8Arrays
    //     (Buffer.prototype.slice would share Node's 8KB slab pool)
    const nodeBuf = Buffer.from(multi);
    const splitNode = splitBuffers(nodeBuf);
    expect(splitNode.map((chunk) => Array.from(chunk))).toEqual([
      [],
      [1, 2, 3, 4],
      [9, 8],
      [],
    ]);
    expect(splitNode[1].byteOffset).toBe(0);
    expect(splitNode[1].buffer.byteLength).toBe(4);
    splitNode[1][0] = 99;
    expect(splitBuffers(nodeBuf)[1][0]).toBe(1);

    // 4. Malformed inputs throw descriptive errors
    expect(() => splitBuffers(new Uint8Array(0))).toThrow(/header bytes/i);
    expect(() => splitBuffers(new Uint8Array([1, 2, 3]))).toThrow(
      /header bytes/i,
    );
    expect(() => splitBuffers(new Uint8Array([0, 0, 0, 0]))).toThrow(
      /invalid version 0/i,
    );
    expect(() => splitBuffers(new Uint8Array([0, 0, 0, 2]))).toThrow(
      /invalid version 2/i,
    );

    // Trailing 2-byte fragment after valid chunk
    const trailing = new Uint8Array(multi.byteLength + 2);
    trailing.set(multi, 0);
    trailing.set([0xde, 0xad], multi.byteLength);
    expect(() => splitBuffers(trailing)).toThrow(
      /truncated chunk size header/i,
    );

    // Declared chunkSize > remaining bytes (including 0xFFFFFFFF max uint32)
    expect(() =>
      splitBuffers(new Uint8Array([0, 0, 0, 1, 0, 0, 0, 10, 0xaa, 0xbb])),
    ).toThrow(/truncated chunk/i);
    expect(() =>
      splitBuffers(new Uint8Array([0, 0, 0, 1, 0xff, 0xff, 0xff, 0xff, 0xaa])),
    ).toThrow(/truncated chunk/i);
  });

  it("encode and decode round-trip Unicode text with and without compression", () => {
    const text = "Excalidraw SVG/PNG metadata — 你好世界 🎨";
    const compressed = encode({ text, compress: true });
    expect(compressed.compressed).toBe(true);
    expect(decode(compressed)).toBe(text);

    const uncompressed = encode({ text, compress: false });
    expect(uncompressed.compressed).toBe(false);
    expect(decode(uncompressed)).toBe(text);
  });

  it("supports stringToBase64, base64ToString, base64urlToString, base64ToArrayBuffer, and toByteString without window (Worker/SSR)", () => {
    vi.stubGlobal("window", undefined);
    try {
      const text = "Worker/SSR 你好 +/=";
      const bstr = toByteString(text);
      const b64 = stringToBase64(text);
      expect(stringToBase64(bstr, true)).toBe(b64);
      expect(base64ToString(b64)).toBe(text);
      expect(base64ToString(b64, true)).toBe(bstr);

      const ascii = "hello?world/test+ok";
      const b64url = stringToBase64(ascii)
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      expect(base64urlToString(b64url)).toBe(ascii);

      // Browser/Worker fallback path inside base64ToArrayBuffer (Buffer unavailable)
      vi.stubGlobal("Buffer", undefined);
      const ab = base64ToArrayBuffer(stringToBase64("abc"));
      expect(ab).toBeInstanceOf(ArrayBuffer);
      expect(ab.byteLength).toBe(3);
      expect(Array.from(new Uint8Array(ab))).toEqual([97, 98, 99]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Wave 13 #122: data/encryption & data/encode hardening", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("data/encryption Worker/SSR support & validation", () => {
    it("supports createIV, generateEncryptionKey (string & cryptoKey), getCryptoKey, encryptData, and decryptData when window is undefined", async () => {
      vi.stubGlobal("window", undefined);

      const iv = createIV();
      expect(iv).toBeInstanceOf(Uint8Array);
      expect(iv.byteLength).toBe(IV_LENGTH_BYTES);

      const stringKey = await generateEncryptionKey("string");
      expect(typeof stringKey).toBe("string");
      expect(stringKey.length).toBeGreaterThan(0);

      const cryptoKey = await generateEncryptionKey("cryptoKey");
      expect(cryptoKey).toBeDefined();

      const imported = await getCryptoKey(stringKey, "encrypt");
      expect(imported).toBeDefined();

      // Roundtrip string payload via string key without window
      const { encryptedBuffer, iv: encIv } = await encryptData(
        stringKey,
        "Worker secret payload 你好",
      );
      const decrypted = await decryptData(encIv, encryptedBuffer, stringKey);
      expect(new TextDecoder().decode(decrypted)).toBe(
        "Worker secret payload 你好",
      );

      // Roundtrip Uint8Array payload via CryptoKey without window
      const rawBytes = new Uint8Array([1, 2, 3, 4, 5]);
      const encryptedWithKeyObj = await encryptData(cryptoKey, rawBytes);
      expect(encryptedWithKeyObj.encryptedBuffer.byteLength).toBeGreaterThan(0);
    });

    it("rejects cleanly when crypto.subtle is unavailable, exportKey omits jwk.k, or getCryptoKey receives an empty key", async () => {
      // 1. Empty or non-string key rejects cleanly as Promise
      await expect(getCryptoKey("", "encrypt")).rejects.toThrow(
        /non-empty string/i,
      );
      await expect(
        getCryptoKey(null as unknown as string, "decrypt"),
      ).rejects.toThrow(/non-empty string/i);

      // 2. exportKey returning jwk without `k` throws descriptive error
      const exportSpy = vi
        .spyOn(globalThis.crypto.subtle, "exportKey")
        .mockResolvedValueOnce({ kty: "oct" } as JsonWebKey);
      await expect(generateEncryptionKey("string")).rejects.toThrow(
        /export encryption key/i,
      );
      exportSpy.mockRestore();

      // 3. Missing crypto.subtle (e.g., insecure HTTP context) throws clear error
      const realCrypto = globalThis.crypto;
      vi.stubGlobal("crypto", {
        getRandomValues: realCrypto.getRandomValues.bind(realCrypto),
        subtle: undefined,
      });
      // createIV still works without subtle
      expect(createIV().byteLength).toBe(IV_LENGTH_BYTES);
      await expect(generateEncryptionKey("string")).rejects.toThrow(
        /SubtleCrypto/i,
      );
      await expect(getCryptoKey("abc", "encrypt")).rejects.toThrow(
        /SubtleCrypto/i,
      );

      // 4. globalThis.crypto === null throws clean Web Crypto error
      vi.stubGlobal("crypto", null);
      expect(() => createIV()).toThrow(/Web Crypto API is not available/i);
      await expect(generateEncryptionKey("string")).rejects.toThrow(
        /Web Crypto API is not available/i,
      );
    });
  });

  describe("data/encode base64urlToString, decode, and decompressData hardening", () => {
    it("base64urlToString strips ASCII whitespace before computing padding and handles padded & unpadded base64url", () => {
      expect(base64urlToString(" YQ==\n")).toBe("a");
      expect(base64urlToString("YWJj\r\n")).toBe("abc");
      expect(base64urlToString("  YQ \t\n ")).toBe("a");

      // Unpadded base64url with `-`, `_`, and embedded whitespace
      const ascii = "hello?world/test+ok>>";
      const rawUrl = stringToBase64(ascii)
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      const withWhitespace = `  ${rawUrl.slice(0, 6)}\r\n ${rawUrl.slice(
        6,
      )}\t `;
      expect(base64urlToString(withWhitespace)).toBe(ascii);

      // Must reject non-ASCII whitespace, truncated padding, invalid length, and embedded `=`
      expect(() => base64urlToString("YQ\u00A0==")).toThrow();
      expect(() => base64urlToString("YQ\v==")).toThrow();
      expect(() => base64urlToString("YQ=")).toThrow();
      expect(() => base64urlToString("A")).toThrow();
      expect(() => base64urlToString("Y=Q==")).toThrow();
    });

    it("decode rejects null/primitive data and non-string encoded payloads with descriptive errors", () => {
      type DecodeArg = Parameters<typeof decode>[0];
      expect(() => decode(null as unknown as DecodeArg)).toThrow(
        /decode: invalid encoded data/i,
      );
      expect(() => decode("raw" as unknown as DecodeArg)).toThrow(
        /decode: invalid encoded data/i,
      );
      expect(() =>
        decode({
          encoding: "bstring",
          compressed: false,
          encoded: 123,
        } as unknown as DecodeArg),
      ).toThrow(/decode: invalid encoded payload/i);
      expect(() =>
        decode({
          encoding: "bstring",
          compressed: true,
          encoded: null,
        } as unknown as DecodeArg),
      ).toThrow(/decode: invalid encoded payload/i);
    });

    it("decompressData rejects malformed or non-object encoding metadata while preserving null contentsMetadata roundtrip", async () => {
      const key = await generateEncryptionKey("string");
      const dummyIv = new Uint8Array(IV_LENGTH_BYTES);
      const dummyBody = new Uint8Array([1, 2, 3]);

      for (const badMeta of ["{not-json", "null", "123", '"str"', "[]"]) {
        const badBuffer = concatBuffers(
          new TextEncoder().encode(badMeta),
          dummyIv,
          dummyBody,
        );
        await expect(
          decompressData(badBuffer, { decryptionKey: key }),
        ).rejects.toThrow("invalid encoding metadata");
      }

      // Valid compressData without metadata stores `null` for contentsMetadata -> MUST still roundtrip!
      const payload = new TextEncoder().encode("no-metadata-payload");
      const compressed = await compressData(payload, { encryptionKey: key });
      const decompressed = await decompressData<Record<string, unknown>>(
        compressed,
        { decryptionKey: key },
      );
      expect(decompressed.metadata).toBeNull();
      expect(new TextDecoder().decode(decompressed.data)).toBe(
        "no-metadata-payload",
      );
    });
  });
});
