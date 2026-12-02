import { isLocalLink, normalizeLink, toValidURL } from "../src/url";

describe("normalizeLink", () => {
  // NOTE not an extensive XSS test suite, just to check if we're not
  // regressing in sanitization
  it("should sanitize links", () => {
    expect(
      // eslint-disable-next-line no-script-url
      normalizeLink(`javascript://%0aalert(document.domain)`).startsWith(
        // eslint-disable-next-line no-script-url
        `javascript:`,
      ),
    ).toBe(false);
    expect(normalizeLink("ola")).toBe("ola");
    expect(normalizeLink(" ola")).toBe("ola");

    expect(normalizeLink("https://www.excalidraw.com")).toBe(
      "https://www.excalidraw.com",
    );
    expect(normalizeLink("www.excalidraw.com")).toBe("www.excalidraw.com");
    expect(normalizeLink("/ola")).toBe("/ola");
    expect(normalizeLink("http://test")).toBe("http://test");
    expect(normalizeLink("ftp://test")).toBe("ftp://test");
    expect(normalizeLink("file://")).toBe("file://");
    expect(normalizeLink("file://")).toBe("file://");
    expect(normalizeLink("[test](https://test)")).toBe("[test](https://test)");
    expect(normalizeLink("[[test]]")).toBe("[[test]]");
    expect(normalizeLink("<test>")).toBe("<test>");
    expect(normalizeLink("test&")).toBe("test&");
  });
});

describe("Wave 13 #117: isLocalLink & toValidURL security and SSR hardening", () => {
  const originalLocationDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "location",
  );

  const setGlobalLocation = (value: unknown) => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      writable: true,
      value,
    });
  };

  afterEach(() => {
    if (originalLocationDescriptor) {
      Object.defineProperty(globalThis, "location", originalLocationDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).location;
    }
  });

  describe("isLocalLink", () => {
    it("accepts genuine same-origin and single-slash root-relative links while blocking origin spoofing, protocol-relative, and backslash bypasses", () => {
      setGlobalLocation(new URL("https://excalidraw.com/board/1"));

      // Legitimate local links
      expect(isLocalLink("https://excalidraw.com")).toBe(true);
      expect(isLocalLink("https://excalidraw.com/room/123#element=abc")).toBe(
        true,
      );
      expect(isLocalLink("https://excalidraw.com:443/room/123")).toBe(true);
      expect(isLocalLink("  https://excalidraw.com/room/123  ")).toBe(true);
      expect(isLocalLink("/")).toBe(true);
      expect(isLocalLink("/room/123?foo=bar#baz")).toBe(true);

      // Origin substring / prefix / port / scheme / credential / blob spoofing MUST be rejected
      expect(isLocalLink("https://evil.com/?r=https://excalidraw.com")).toBe(
        false,
      );
      expect(isLocalLink("https://excalidraw.com.evil.com/path")).toBe(false);
      expect(isLocalLink("https://excalidraw.com@evil.com/path")).toBe(false);
      expect(isLocalLink("https://evil.com#https://excalidraw.com")).toBe(
        false,
      );
      expect(isLocalLink("http://excalidraw.com/path")).toBe(false);
      expect(isLocalLink("https://excalidraw.com:8443/path")).toBe(false);
      expect(isLocalLink("blob:https://excalidraw.com/1234-5678")).toBe(false);

      // Port prefix spoofing on non-default port
      setGlobalLocation(new URL("http://localhost:3000/"));
      expect(isLocalLink("http://localhost:30001/evil")).toBe(false);
      expect(isLocalLink("http://localhost:3000/ok")).toBe(true);

      // Protocol-relative, backslash-relative, triple-slash, and control-smuggled bypasses
      setGlobalLocation(new URL("https://excalidraw.com/"));
      expect(isLocalLink("//evil.com/phish")).toBe(false);
      expect(isLocalLink("/\\evil.com/phish")).toBe(false);
      expect(isLocalLink("///evil.com/phish")).toBe(false);
      expect(isLocalLink("/\t/evil.com/phish")).toBe(false);
      expect(isLocalLink("/\r\n\\evil.com/phish")).toBe(false);
      expect(isLocalLink("  //evil.com/phish")).toBe(false);

      // Sanitize-url differential smuggling (NUL, zero-width, HTML entities)
      expect(isLocalLink("/\x00/evil.com/phish")).toBe(false);
      expect(isLocalLink("/\u200B/evil.com/phish")).toBe(false);
      expect(isLocalLink("/&tab;/evil.com/phish")).toBe(false);
      expect(isLocalLink("/&#47;evil.com/phish")).toBe(false);
      expect(isLocalLink("/&#92;evil.com/phish")).toBe(false);

      // Null / empty / invalid
      expect(isLocalLink(null)).toBe(false);
      expect(isLocalLink("")).toBe(false);
      expect(isLocalLink("   ")).toBe(false);
      expect(isLocalLink("relative/path")).toBe(false);
    });

    it("handles SSR (undefined location) and opaque origins ('null') safely without ReferenceError", () => {
      // Undefined location (SSR / Node / Worker)
      setGlobalLocation(undefined);
      expect(isLocalLink("/room/123")).toBe(true);
      expect(isLocalLink("//evil.com/phish")).toBe(false);
      expect(isLocalLink("/\\evil.com/phish")).toBe(false);
      expect(isLocalLink("/\t/evil.com/phish")).toBe(false);
      expect(isLocalLink("/\x00/evil.com/phish")).toBe(false);
      expect(isLocalLink("/\u200B/evil.com/phish")).toBe(false);
      expect(isLocalLink("/&tab;/evil.com/phish")).toBe(false);
      expect(isLocalLink("/&#47;evil.com/phish")).toBe(false);
      expect(isLocalLink("/&#92;evil.com/phish")).toBe(false);
      expect(isLocalLink("https://excalidraw.com/room/123")).toBe(false);

      // Opaque origin ("null", e.g., sandboxed iframe or file://)
      setGlobalLocation({ origin: "null" });
      expect(isLocalLink("/room/123")).toBe(true);
      expect(isLocalLink("//evil.com/phish")).toBe(false);
      expect(isLocalLink("/\\evil.com/phish")).toBe(false);
      expect(isLocalLink("https://null.evil.com/phish")).toBe(false);
      expect(isLocalLink("null/foo")).toBe(false);
    });
  });

  describe("toValidURL", () => {
    it("resolves root-relative and protocol-relative URLs safely, rejects backslash/smuggled paths, and guards SSR/opaque origins", () => {
      setGlobalLocation(new URL("https://excalidraw.com/board/1"));

      // Standard valid URLs & sanitization
      expect(toValidURL("https://example.com/page")).toBe(
        "https://example.com/page",
      );
      expect(toValidURL("not-a-valid-url")).toBe("about:blank");
      expect(toValidURL("")).toBe("about:blank");
      const jsScheme = "javascript";
      expect(toValidURL(`${jsScheme}:alert(1)`)).toBe("about:blank");

      // Single-slash root-relative resolves cleanly against origin
      expect(toValidURL("/room/123?a=1#b")).toBe(
        "https://excalidraw.com/room/123?a=1#b",
      );

      // Protocol-relative resolves against scheme instead of corrupting into origin + "//..."
      expect(toValidURL("//example.com/embed")).toBe(
        "https://example.com/embed",
      );

      // Backslash-relative, triple-slash, empty protocol-relative, and control-smuggled paths -> about:blank
      expect(toValidURL("/\\evil.com/x")).toBe("about:blank");
      expect(toValidURL("///evil.com/x")).toBe("about:blank");
      expect(toValidURL("/\t/evil.com/x")).toBe("about:blank");
      expect(toValidURL("//")).toBe("about:blank");
      expect(toValidURL("/\x00/evil.com/x")).toBe("about:blank");
      expect(toValidURL("/\u200B/evil.com/x")).toBe("about:blank");
      expect(toValidURL("/&#47;evil.com/x")).toBe("about:blank");
      expect(toValidURL("\x01//evil.com/x")).toBe("about:blank");

      // SSR (undefined location) and opaque origin ("null") must NOT throw ReferenceError or produce "null/..."
      setGlobalLocation(undefined);
      expect(toValidURL("/room/123")).toBe("about:blank");
      expect(toValidURL("//example.com/embed")).toBe("about:blank");
      expect(toValidURL("https://example.com/page")).toBe(
        "https://example.com/page",
      );

      setGlobalLocation({ origin: "null" });
      expect(toValidURL("/room/123")).toBe("about:blank");
      expect(toValidURL("//example.com/embed")).toBe("about:blank");
    });
  });
});
