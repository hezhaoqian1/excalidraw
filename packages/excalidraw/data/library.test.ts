import { validateLibraryUrl } from "./library";

describe("validateLibraryUrl", () => {
  it("should validate hostname & pathname", () => {
    // valid hostnames
    // -------------------------------------------------------------------------
    expect(
      validateLibraryUrl("https://www.excalidraw.com", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://library.excalidraw.com", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://library.excalidraw.com", [
        "library.excalidraw.com",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/", ["excalidraw.com/"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com", ["excalidraw.com/"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/", ["excalidraw.com"]),
    ).toBe(true);

    // valid pathnames
    // -------------------------------------------------------------------------
    expect(
      validateLibraryUrl("https://excalidraw.com/path", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/path/", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/specific/path", [
        "excalidraw.com/specific/path",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/specific/path/", [
        "excalidraw.com/specific/path",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/specific/path", [
        "excalidraw.com/specific/path/",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/specific/path/other", [
        "excalidraw.com/specific/path",
      ]),
    ).toBe(true);

    // invalid hostnames
    // -------------------------------------------------------------------------
    expect(() =>
      validateLibraryUrl("https://xexcalidraw.com", ["excalidraw.com"]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://x-excalidraw.com", ["excalidraw.com"]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.comx", ["excalidraw.com"]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.comx", ["excalidraw.com"]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com.mx", ["excalidraw.com"]),
    ).toThrow();
    // protocol must be https
    expect(() =>
      validateLibraryUrl("http://excalidraw.com.mx", ["excalidraw.com"]),
    ).toThrow();

    // invalid pathnames
    // -------------------------------------------------------------------------
    expect(() =>
      validateLibraryUrl("https://excalidraw.com/specific/other/path", [
        "excalidraw.com/specific/path",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com/specific/paths", [
        "excalidraw.com/specific/path",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com/specific/path-s", [
        "excalidraw.com/specific/path",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com/some/specific/path", [
        "excalidraw.com/specific/path",
      ]),
    ).toThrow();
  });

  it("blocks regex wildcard spoofing, non-HTTPS/non-HTTP protocols, and path traversal (#106)", () => {
    // Regex dot-wildcard spoofing must be rejected
    expect(() =>
      validateLibraryUrl("https://excalidrawXcom/evil.excalidrawlib"),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidrawXcom/evil.excalidrawlib", [
        "excalidraw.com",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://librariesXexcalidraw.com/lib.excalidrawlib", [
        "libraries.excalidraw.com",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://rawXgithubusercontent.com/excalidraw/excalidraw-libraries/main/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://evil-excalidraw.com/lib.excalidrawlib"),
    ).toThrow();

    // Non-HTTP(S) protocols and unencrypted HTTP on HTTPS-only whitelist must be rejected
    const jsScheme = "javascript";
    expect(() =>
      validateLibraryUrl("ftp://libraries.excalidraw.com/lib.excalidrawlib"),
    ).toThrow();
    expect(() => validateLibraryUrl(`${jsScheme}:alert(1)`)).toThrow();
    expect(() => validateLibraryUrl("data:application/json,{}")).toThrow();
    expect(() => validateLibraryUrl("file:///etc/passwd")).toThrow();
    expect(() =>
      validateLibraryUrl("http://excalidraw.com/lib.excalidrawlib"),
    ).toThrow();

    // Path-prefix spoofing and traversal must be rejected
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries-evil/main/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/../evil/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/%2e%2e/evil/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/..%2f..%2fevil/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/%2e%2e%5cevil/a.excalidrawlib",
      ),
    ).toThrow();

    // Userinfo credentials, non-default ports, and IP subdomain spoofing must be rejected
    expect(() =>
      validateLibraryUrl("https://evil.com@excalidraw.com/lib.excalidrawlib"),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com@evil.com/lib.excalidrawlib"),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com:8443/lib.excalidrawlib"),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("http://localhost:4000/lib.excalidrawlib", [
        "localhost:3000",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("http://evil.127.0.0.1/lib.excalidrawlib", [
        "127.0.0.1",
      ]),
    ).toThrow();

    // Legitimate URLs and localhost dev URLs remain allowed
    expect(
      validateLibraryUrl("https://excalidraw.com:443/lib.excalidrawlib"),
    ).toBe(true);
    expect(
      validateLibraryUrl(
        "https://libraries.excalidraw.com/libraries/foo.excalidrawlib",
      ),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://sub.excalidraw.com/lib.excalidrawlib"),
    ).toBe(true);
    expect(
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/main/a.excalidrawlib",
      ),
    ).toBe(true);
    expect(
      validateLibraryUrl("http://localhost:3000/lib.excalidrawlib", [
        "localhost:3000",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("http://localhost:3000/lib.excalidrawlib", [
        "http://localhost:3000",
      ]),
    ).toBe(true);
  });
});
