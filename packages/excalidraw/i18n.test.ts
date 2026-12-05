import { act, render } from "@testing-library/react";
import React from "react";
import { vi } from "vitest";

import { resolvablePromise } from "@excalidraw/common";

import type { TranslationKeys } from "./i18n";

describe("i18n hardening (#132)", () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.doUnmock("./locales/de-DE.json");
    vi.doUnmock("./locales/cs-CZ.json");
    vi.doUnmock("./locales/bg-BG.json");
    vi.doUnmock("./locales/ca-ES.json");
    vi.doUnmock("./locales/az-AZ.json");
    vi.doUnmock("./locales/da-DK.json");
    vi.resetModules();

    const { defaultLang, setLanguage } = await import("./i18n");
    await setLanguage(defaultLang);
  });

  it("ignores stale slower setLanguage resolution when a newer setLanguage finishes first", async () => {
    vi.resetModules();
    const slowGate = resolvablePromise<void>();

    vi.doMock("./locales/de-DE.json", async () => {
      await slowGate;
      return {
        labels: { paste: "SLOW_DE_PASTE" },
      };
    });
    vi.doMock("./locales/cs-CZ.json", async () => ({
      labels: { paste: "FAST_CS_PASTE" },
    }));

    const { EditorJotaiProvider, editorJotaiStore } = await import(
      "./editor-jotai"
    );
    const { getLanguage, setLanguage, t, useI18n } = await import("./i18n");

    let latestAtomLangCode = "";
    const LangProbe = () => {
      latestAtomLangCode = useI18n().langCode;
      return null;
    };
    const probe = render(
      React.createElement(EditorJotaiProvider, {
        store: editorJotaiStore,
        children: React.createElement(LangProbe),
      }),
    );

    try {
      const slowPromise = setLanguage({ code: "de-DE", label: "Deutsch" });
      await act(async () => {
        await setLanguage({ code: "cs-CZ", label: "Česky" });
      });

      expect(getLanguage().code).toBe("cs-CZ");
      expect(latestAtomLangCode).toBe("cs-CZ");
      expect(t("labels.paste")).toBe("FAST_CS_PASTE");

      // Slow earlier language resolves after fast language already completed
      await act(async () => {
        slowGate.resolve();
        await slowPromise;
      });

      expect(getLanguage().code).toBe("cs-CZ");
      expect(latestAtomLangCode).toBe("cs-CZ");
      expect(document.documentElement.lang).toBe("cs-CZ");
      expect(t("labels.paste")).toBe("FAST_CS_PASTE");
    } finally {
      probe.unmount();
    }
  });

  it("ignores stale slower setLanguage failure and sync __test__ override without overwriting newer locale", async () => {
    vi.resetModules();
    const slowFailGate = resolvablePromise<void>();
    const slowTestRaceGate = resolvablePromise<void>();

    vi.doMock("./locales/bg-BG.json", async () => {
      await slowFailGate;
      throw new Error("slow bg load failed");
    });
    vi.doMock("./locales/ca-ES.json", async () => ({
      labels: { paste: "FAST_CA_PASTE" },
    }));
    vi.doMock("./locales/de-DE.json", async () => {
      await slowTestRaceGate;
      return {
        labels: { paste: "SLOW_DE_OVERRUN" },
      };
    });

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { getLanguage, setLanguage, t } = await import("./i18n");

      const slowFail = setLanguage({ code: "bg-BG", label: "Български" });
      await setLanguage({ code: "ca-ES", label: "Català" });

      slowFailGate.resolve();
      await slowFail;

      expect(getLanguage().code).toBe("ca-ES");
      expect(t("labels.paste")).toBe("FAST_CA_PASTE");

      // Slower async setLanguage resolving after synchronous __test__ language
      const slowBeforeTest = setLanguage({ code: "de-DE", label: "Deutsch" });
      await setLanguage({ code: "__test__", label: "test language" });
      slowTestRaceGate.resolve();
      await slowBeforeTest;

      expect(getLanguage().code).toBe("__test__");
      expect(t("labels.paste")).toBe("\u{202a}[[labels.paste]]\u{202c}");
    } finally {
      errSpy.mockRestore();
    }
  });

  it("handles undefined document (SSR/Worker) and non-Error import rejections cleanly in setLanguage", async () => {
    vi.resetModules();

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { defaultLang, getLanguage, setLanguage, t } = await import("./i18n");

    // SSR/Worker environment where document is undefined
    vi.stubGlobal("document", undefined);
    try {
      await expect(
        setLanguage({ code: "__test__.rtl", label: "rtl", rtl: true }),
      ).resolves.toBeUndefined();
      expect(getLanguage().code).toBe("__test__.rtl");

      await expect(setLanguage(defaultLang)).resolves.toBeUndefined();
      expect(getLanguage().code).toBe("en");
    } finally {
      vi.unstubAllGlobals();
    }

    // Non-Error rejection (string/null) must not throw TypeError reading .message
    vi.resetModules();
    vi.doMock("./locales/az-AZ.json", () => Promise.reject(null));
    const fresh = await import("./i18n");
    try {
      await expect(
        fresh.setLanguage({ code: "az-AZ", label: "Az" }),
      ).resolves.toBeUndefined();
      expect(errSpy).toHaveBeenCalled();
      expect(fresh.t("labels.paste")).toBe(t("labels.paste"));
    } finally {
      errSpy.mockRestore();
    }
  });

  it("findPartsForData safely handles null/primitive intermediates and blocks prototype keys", async () => {
    vi.resetModules();
    vi.doMock("./locales/da-DK.json", async () => ({
      labels: null,
      buttons: "not-an-object",
    }));

    const { setLanguage, t } = await import("./i18n");
    await setLanguage({ code: "da-DK", label: "Dansk" });

    // Null & primitive intermediate nodes fall back to English without TypeError
    expect(t("labels.paste")).toBe("Paste");
    expect(t("buttons.save")).toBeTruthy();

    // Prototype properties must never be traversed or returned as translations
    for (const protoPath of [
      "toString",
      "constructor",
      "__proto__",
      "labels.toString",
      "labels.constructor",
    ]) {
      expect(t(protoPath as unknown as TranslationKeys, null, "FALLBACK")).toBe(
        "FALLBACK",
      );
      expect(() => t(protoPath as unknown as TranslationKeys)).toThrow(
        `Can't find translation for ${protoPath}`,
      );
    }
  });

  it("t() respects explicit empty-string fallback while preserving empty-locale fallback to English", async () => {
    vi.resetModules();
    vi.doMock("./locales/da-DK.json", async () => ({
      labels: { paste: "" },
    }));

    const { setLanguage, t } = await import("./i18n");
    await setLanguage({ code: "da-DK", label: "Dansk" });

    // Empty string in current locale still falls back to English
    expect(t("labels.paste", null, "UNUSED_FALLBACK")).toBe("Paste");

    // Missing key with explicit empty string fallback returns "" without throwing
    expect(t("missing.key" as unknown as TranslationKeys, null, "")).toBe("");

    // Real unmocked locale JSON loads cleanly with own-property traversal
    await setLanguage({ code: "fr-FR", label: "Français" });
    expect(document.documentElement.lang).toBe("fr-FR");
    expect(t("labels.paste")).not.toBe("Paste");
    expect(t("labels.paste").length).toBeGreaterThan(0);
  });

  it("t() performs single-pass safe replacement for repeated keys, $ patterns, template injection, and prototype keys", async () => {
    const { t } = await import("./i18n");

    // Repeated placeholders in one translation string
    expect(
      t(
        "missing.repeated" as unknown as TranslationKeys,
        { x: "A" },
        "{{x}} + {{x}} = {{x}}",
      ),
    ).toBe("A + A = A");

    // Special String.prototype.replace $ patterns must remain literal
    expect(
      t(
        "missing.dollars" as unknown as TranslationKeys,
        { val: "$& $$ $' $` $1" },
        "before {{val}} after",
      ),
    ).toBe("before $& $$ $' $` $1 after");

    // Non-recursive interpolation prevents second-order template injection
    expect(
      t(
        "missing.inject" as unknown as TranslationKeys,
        { a: "{{b}}", b: "X" },
        "{{a}} / {{b}}",
      ),
    ).toBe("{{b}} / X");

    // Inherited prototype keys in replacement object must not be interpolated
    const proto = { leaked: "SECRET" };
    const replacement = Object.create(proto) as Record<string, string>;
    replacement.own = "OK";
    expect(
      t(
        "missing.proto" as unknown as TranslationKeys,
        replacement,
        "{{own}} {{leaked}} {{toString}} {{constructor}} {{missing}}",
      ),
    ).toBe("OK {{leaked}} {{toString}} {{constructor}} {{missing}}");
  });
});
