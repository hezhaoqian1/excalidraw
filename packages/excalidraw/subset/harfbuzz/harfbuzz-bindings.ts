/**
 * Modified version of hb-subset bindings from "subset-font" package https://github.com/papandreou/subset-font/blob/3f711c8aa29a426c7f22655861abfb976950f527/index.js
 * 
 * CHANGELOG:
 * - removed dependency on node APIs to work inside the browser
 * - removed dependency on font fontverter for brotli compression
 * - removed dependencies on lodash and p-limit
 * - removed options for preserveNameIds, variationAxes, noLayoutClosure (not needed for now)
 * - replaced text input with codepoints
 * - rewritten in typescript and with esm modules

Copyright (c) 2012, Andreas Lind Petersen
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

  * Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.
  * Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in
    the documentation and/or other materials provided with the
    distribution.
  * Neither the name of the author nor the names of contributors may
    be used to endorse or promote products derived from this
    software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS
IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED
TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A
PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

// function HB_TAG(str) {
//   return str.split("").reduce((a, ch) => {
//     return (a << 8) + ch.charCodeAt(0);
//   }, 0);
// }

export interface HbSubsetWasmExports {
  memory?: { buffer: ArrayBuffer };
  malloc: (byteLength: number) => number;
  free: (ptr: number) => void;
  hb_subset_input_create_or_fail: () => number;
  hb_subset_input_destroy: (input: number) => void;
  hb_subset_input_set: (input: number, setType: number) => number;
  hb_subset_input_unicode_set: (input: number) => number;
  hb_set_clear: (set: number) => void;
  hb_set_invert: (set: number) => void;
  hb_set_add: (set: number, codePoint: number) => void;
  hb_blob_create: (
    data: number,
    length: number,
    mode: number,
    userData: number,
    destroy: number,
  ) => number;
  hb_blob_destroy: (blob: number) => void;
  hb_blob_get_data: (blob: number, lengthPtr: number) => number;
  hb_blob_get_length: (blob: number) => number;
  hb_face_create: (blob: number, index: number) => number;
  hb_face_destroy: (face: number) => void;
  hb_face_reference_blob: (face: number) => number;
  hb_subset_or_fail: (face: number, input: number) => number;
}

const getHeapU8 = (
  hbSubsetWasm: Pick<HbSubsetWasmExports, "memory">,
  currentHeap: Uint8Array,
): Uint8Array => {
  const memoryBuffer = hbSubsetWasm.memory?.buffer;
  if (memoryBuffer && currentHeap.buffer !== memoryBuffer) {
    return new Uint8Array(memoryBuffer);
  }
  return currentHeap;
};

function subset(
  hbSubsetWasm: HbSubsetWasmExports,
  heapu8: Uint8Array,
  font: ArrayBuffer,
  codePoints: ReadonlySet<number>,
) {
  let input = 0;
  let fontBuffer = 0;
  let blob = 0;
  let face = 0;
  let subsetFace = 0;
  let result = 0;

  try {
    input = hbSubsetWasm.hb_subset_input_create_or_fail();
    if (input === 0) {
      throw new Error(
        "hb_subset_input_create_or_fail (harfbuzz) returned zero, indicating failure",
      );
    }

    fontBuffer = hbSubsetWasm.malloc(font.byteLength);
    if (font.byteLength > 0 && fontBuffer === 0) {
      throw new Error(
        "malloc (harfbuzz) returned zero, indicating out of memory",
      );
    }
    heapu8 = getHeapU8(hbSubsetWasm, heapu8);
    heapu8.set(new Uint8Array(font), fontBuffer);

    // Create the face
    blob = hbSubsetWasm.hb_blob_create(
      fontBuffer,
      font.byteLength,
      2, // HB_MEMORY_MODE_WRITABLE
      0,
      0,
    );
    face = hbSubsetWasm.hb_face_create(blob, 0);
    hbSubsetWasm.hb_blob_destroy(blob);
    blob = 0;

    // Do the equivalent of --font-features=*
    const layoutFeatures = hbSubsetWasm.hb_subset_input_set(
      input,
      6, // HB_SUBSET_SETS_LAYOUT_FEATURE_TAG
    );
    hbSubsetWasm.hb_set_clear(layoutFeatures);
    hbSubsetWasm.hb_set_invert(layoutFeatures);

    // Add unicodes indices
    const inputUnicodes = hbSubsetWasm.hb_subset_input_unicode_set(input);
    for (const c of codePoints) {
      hbSubsetWasm.hb_set_add(inputUnicodes, c);
    }

    subsetFace = hbSubsetWasm.hb_subset_or_fail(face, input);
    hbSubsetWasm.hb_subset_input_destroy(input);
    input = 0;
    if (subsetFace === 0) {
      throw new Error(
        "hb_subset_or_fail (harfbuzz) returned zero, indicating failure. Maybe the input file is corrupted?",
      );
    }

    // Get result blob
    result = hbSubsetWasm.hb_face_reference_blob(subsetFace);

    const offset = hbSubsetWasm.hb_blob_get_data(result, 0);
    const subsetByteLength = hbSubsetWasm.hb_blob_get_length(result);
    if (subsetByteLength === 0 || offset === 0) {
      throw new Error(
        "Failed to create subset font, maybe the input file is corrupted?",
      );
    }

    heapu8 = getHeapU8(hbSubsetWasm, heapu8);
    const subsetFont = new Uint8Array(
      heapu8.subarray(offset, offset + subsetByteLength),
    );

    return subsetFont;
  } finally {
    if (result) {
      hbSubsetWasm.hb_blob_destroy(result);
    }
    if (subsetFace) {
      hbSubsetWasm.hb_face_destroy(subsetFace);
    }
    if (input) {
      hbSubsetWasm.hb_subset_input_destroy(input);
    }
    if (blob) {
      hbSubsetWasm.hb_blob_destroy(blob);
    }
    if (face) {
      hbSubsetWasm.hb_face_destroy(face);
    }
    if (fontBuffer) {
      hbSubsetWasm.free(fontBuffer);
    }
  }
}

export default {
  subset,
};
