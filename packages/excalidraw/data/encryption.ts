import { ENCRYPTION_KEY_BITS } from "@excalidraw/common";

import { blobToArrayBuffer } from "./blob";

export const IV_LENGTH_BYTES = 12;

const getCrypto = (): Crypto => {
  if (!globalThis.crypto) {
    throw new Error("Web Crypto API is not available");
  }
  return globalThis.crypto;
};

const getSubtleCrypto = (): SubtleCrypto => {
  const subtle = getCrypto().subtle;
  if (!subtle) {
    throw new Error(
      "Web Crypto SubtleCrypto API is not available (requires a secure context)",
    );
  }
  return subtle;
};

export const createIV = (): Uint8Array<ArrayBuffer> => {
  const arr = new Uint8Array(IV_LENGTH_BYTES);
  return getCrypto().getRandomValues(arr);
};

export const generateEncryptionKey = async <
  T extends "string" | "cryptoKey" = "string",
>(
  returnAs?: T,
): Promise<T extends "cryptoKey" ? CryptoKey : string> => {
  const subtle = getSubtleCrypto();
  const key = await subtle.generateKey(
    {
      name: "AES-GCM",
      length: ENCRYPTION_KEY_BITS,
    },
    true, // extractable
    ["encrypt", "decrypt"],
  );
  if (returnAs === "cryptoKey") {
    return key as T extends "cryptoKey" ? CryptoKey : string;
  }
  const { k } = await subtle.exportKey("jwk", key);
  if (typeof k !== "string" || k.length === 0) {
    throw new Error("Failed to export encryption key");
  }
  return k as T extends "cryptoKey" ? CryptoKey : string;
};

export const getCryptoKey = async (key: string, usage: KeyUsage) => {
  if (typeof key !== "string" || key.length === 0) {
    throw new Error("Encryption key must be a non-empty string");
  }
  return getSubtleCrypto().importKey(
    "jwk",
    {
      alg: "A128GCM",
      ext: true,
      k: key,
      key_ops: ["encrypt", "decrypt"],
      kty: "oct",
    },
    {
      name: "AES-GCM",
      length: ENCRYPTION_KEY_BITS,
    },
    false, // extractable
    [usage],
  );
};

export const encryptData = async (
  key: string | CryptoKey,
  data: Uint8Array<ArrayBuffer> | ArrayBuffer | Blob | File | string,
): Promise<{ encryptedBuffer: ArrayBuffer; iv: Uint8Array<ArrayBuffer> }> => {
  const importedKey =
    typeof key === "string" ? await getCryptoKey(key, "encrypt") : key;
  const iv = createIV();
  const buffer: ArrayBuffer | Uint8Array<ArrayBuffer> =
    typeof data === "string"
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
      ? data
      : data instanceof Blob
      ? await blobToArrayBuffer(data)
      : data;

  // We use symmetric encryption. AES-GCM is the recommended algorithm and
  // includes checks that the ciphertext has not been modified by an attacker.
  const encryptedBuffer = await getSubtleCrypto().encrypt(
    {
      name: "AES-GCM",
      iv,
    },
    importedKey,
    buffer,
  );

  return { encryptedBuffer, iv };
};

export const decryptData = async (
  iv: Uint8Array<ArrayBuffer>,
  encrypted: Uint8Array<ArrayBuffer> | ArrayBuffer,
  privateKey: string,
): Promise<ArrayBuffer> => {
  const key = await getCryptoKey(privateKey, "decrypt");
  return getSubtleCrypto().decrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    encrypted,
  );
};
