import {
  embeddableURLValidator,
  getEmbedLink,
  matchHostname,
  maybeParseEmbedSrc,
} from "../src/embeddable";

describe("YouTube timestamp parsing", () => {
  it("should parse YouTube URLs with timestamp in seconds", () => {
    const testCases = [
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90",
        expectedStart: 90,
      },
      {
        url: "https://youtu.be/dQw4w9WgXcQ?t=120",
        expectedStart: 120,
      },
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=150",
        expectedStart: 150,
      },
    ];

    testCases.forEach(({ url, expectedStart }) => {
      const result = getEmbedLink(url);
      expect(result).toBeTruthy();
      expect(result?.type).toBe("video");
      if (result?.type === "video" || result?.type === "generic") {
        expect(result.link).toContain(`start=${expectedStart}`);
      }
    });
  });

  it("should parse YouTube URLs with timestamp in time format", () => {
    const testCases = [
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s",
        expectedStart: 90, // 1*60 + 30
      },
      {
        url: "https://youtu.be/dQw4w9WgXcQ?t=2m45s",
        expectedStart: 165, // 2*60 + 45
      },
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s",
        expectedStart: 3723, // 1*3600 + 2*60 + 3
      },
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=45s",
        expectedStart: 45,
      },
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5m",
        expectedStart: 300, // 5*60
      },
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=2h",
        expectedStart: 7200, // 2*3600
      },
    ];

    testCases.forEach(({ url, expectedStart }) => {
      const result = getEmbedLink(url);
      expect(result).toBeTruthy();
      expect(result?.type).toBe("video");
      if (result?.type === "video" || result?.type === "generic") {
        expect(result.link).toContain(`start=${expectedStart}`);
      }
    });
  });

  it("should handle YouTube URLs without timestamps", () => {
    const testCases = [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
    ];

    testCases.forEach((url) => {
      const result = getEmbedLink(url);
      expect(result).toBeTruthy();
      expect(result?.type).toBe("video");
      if (result?.type === "video" || result?.type === "generic") {
        expect(result.link).not.toContain("start=");
      }
    });
  });

  it("should handle YouTube shorts URLs with timestamps", () => {
    const url = "https://www.youtube.com/shorts/dQw4w9WgXcQ?t=30";
    const result = getEmbedLink(url);

    expect(result).toBeTruthy();
    expect(result?.type).toBe("video");
    if (result?.type === "video" || result?.type === "generic") {
      expect(result.link).toContain("start=30");
    }
    // Shorts should have portrait aspect ratio
    expect(result?.intrinsicSize).toEqual({ w: 315, h: 560 });
  });

  it("should handle YouTube live URLs", () => {
    const url = "https://www.youtube.com/live/dQw4w9WgXcQ?si=abc&t=30";
    const result = getEmbedLink(url);

    expect(result?.type).toBe("video");
    if (result?.type === "video" || result?.type === "generic") {
      expect(result.link).toBe(
        "https://www.youtube.com/embed/dQw4w9WgXcQ?enablejsapi=1&start=30",
      );
    }
  });

  it("should handle playlist URLs with timestamps", () => {
    const url =
      "https://www.youtube.com/playlist?list=PLrAXtmRdnEQy1KbG5lbfgQ0-PKQY6FKYZ&t=60";
    const result = getEmbedLink(url);

    expect(result).toBeTruthy();
    expect(result?.type).toBe("video");
    if (result?.type === "video" || result?.type === "generic") {
      expect(result.link).toContain("start=60");
      expect(result.link).toContain("list=PLrAXtmRdnEQy1KbG5lbfgQ0-PKQY6FKYZ");
    }
  });

  it("should handle malformed or edge case timestamps", () => {
    const testCases = [
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=abc",
        expectedStart: 0, // Invalid timestamp should default to 0
      },
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=",
        expectedStart: 0, // Empty timestamp should default to 0
      },
      {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=0",
        expectedStart: 0, // Zero timestamp should be handled
      },
    ];

    testCases.forEach(({ url, expectedStart }) => {
      const result = getEmbedLink(url);
      expect(result).toBeTruthy();
      expect(result?.type).toBe("video");
      if (result?.type === "video" || result?.type === "generic") {
        if (expectedStart === 0) {
          expect(result.link).not.toContain("start=");
        } else {
          expect(result.link).toContain(`start=${expectedStart}`);
        }
      }
    });
  });

  it("should preserve other URL parameters", () => {
    const url =
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90&feature=youtu.be&list=PLtest";
    const result = getEmbedLink(url);

    expect(result).toBeTruthy();
    expect(result?.type).toBe("video");
    if (result?.type === "video" || result?.type === "generic") {
      expect(result.link).toContain("start=90");
      expect(result.link).toContain("enablejsapi=1");
    }
  });
});

describe("Google Drive video embedding", () => {
  it.each([
    {
      url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/view?usp=sharing",
      expectedLink:
        "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/preview",
    },
    {
      url: "https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz123456",
      expectedLink:
        "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/preview",
    },
    {
      url: "https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz123456",
      expectedLink:
        "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/preview",
    },
  ])("should normalize Google Drive link: $url", ({ url, expectedLink }) => {
    const result = getEmbedLink(url);

    expect(result).toBeTruthy();
    expect(result?.type).toBe("video");
    if (result?.type === "video" || result?.type === "generic") {
      expect(result.link).toBe(expectedLink);
    }
    expect(result?.intrinsicSize).toEqual({ w: 560, h: 315 });
  });

  it("should preserve resourcekey when available", () => {
    const url =
      "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/view?resourcekey=0-abcdef123456";
    const result = getEmbedLink(url);

    expect(result).toBeTruthy();
    expect(result?.type).toBe("video");
    if (result?.type === "video" || result?.type === "generic") {
      expect(result.link).toBe(
        "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/preview?resourcekey=0-abcdef123456",
      );
    }
  });

  it("should preserve timestamp when available", () => {
    const url =
      "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/view?t=9";
    const result = getEmbedLink(url);

    expect(result).toBeTruthy();
    expect(result?.type).toBe("video");
    if (result?.type === "video" || result?.type === "generic") {
      expect(result.link).toBe(
        "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/preview?t=9",
      );
    }
  });

  it("should preserve resourcekey and timestamp together", () => {
    const url =
      "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/view?resourcekey=0-abcdef123456&t=9";
    const result = getEmbedLink(url);

    expect(result).toBeTruthy();
    expect(result?.type).toBe("video");
    if (result?.type === "video" || result?.type === "generic") {
      expect(result.link).toBe(
        "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/preview?resourcekey=0-abcdef123456&t=9",
      );
    }
  });

  it("should validate Google Drive domain by default", () => {
    expect(
      embeddableURLValidator(
        "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/view",
        undefined,
      ),
    ).toBe(true);
  });
});

describe("Instagram embedding", () => {
  it.each([
    {
      url: "https://www.instagram.com/p/BsOGulcndj-/",
      expectedLink: "https://www.instagram.com/p/BsOGulcndj-/embed/",
    },
    {
      url: "https://instagram.com/reel/DSu-vbYDDlf/?igsh=MWQ1ZGUxMzBkMA==",
      expectedLink: "https://www.instagram.com/reel/DSu-vbYDDlf/embed/",
    },
    {
      url: "https://www.instagram.com/reels/DSu-vbYDDlf/",
      expectedLink: "https://www.instagram.com/reel/DSu-vbYDDlf/embed/",
    },
    {
      url: "https://www.instagram.com/world_record_egg/p/BsOGulcndj-/",
      expectedLink: "https://www.instagram.com/p/BsOGulcndj-/embed/",
    },
  ])("should normalize Instagram link: $url", ({ url, expectedLink }) => {
    expect(embeddableURLValidator(url, undefined)).toBe(true);
    const result = getEmbedLink(url);
    expect(result?.type).toBe("generic");
    if (result?.type === "generic") {
      expect(result.link).toBe(expectedLink);
    }
  });
});

describe("Embeddable validator, parser & cache hardening (#111)", () => {
  it("rejects non-HTTP(S) schemes, honors custom allowedHostnames Sets, and supports wildcard domains in string arrays and Sets", () => {
    // Custom Set must be respected (not hardcoded ALLOWED_DOMAINS!)
    const customSet = new Set(["example.com"]);
    expect(matchHostname("https://youtube.com/watch?v=123", customSet)).toBe(
      null,
    );
    expect(matchHostname("https://example.com/page", customSet)).toBe(
      "example.com",
    );
    expect(matchHostname("https://www.example.com/page", customSet)).toBe(
      "example.com",
    );
    expect(matchHostname("ftp://example.com/page", customSet)).toBe(null);

    // Wildcard entries in custom Set
    const wildcardSet = new Set(["*.example.com"]);
    expect(matchHostname("https://sub.example.com/page", wildcardSet)).toBe(
      "*.example.com",
    );
    expect(matchHostname("https://a.b.example.com/page", wildcardSet)).toBe(
      "*.example.com",
    );
    expect(matchHostname("https://notexample.com/page", wildcardSet)).toBe(
      null,
    );
    expect(
      matchHostname("https://sub.example.com.evil.com/page", wildcardSet),
    ).toBe(null);
    expect(matchHostname("https://example.com/page", wildcardSet)).toBe(null);

    // Non-HTTP(S) protocols must be rejected even on allowed domains
    expect(
      embeddableURLValidator("ftp://youtube.com/watch?v=123", undefined),
    ).toBe(false);
    expect(embeddableURLValidator("ws://youtube.com/", undefined)).toBe(false);
    expect(
      embeddableURLValidator("file://youtube.com/etc/passwd", undefined),
    ).toBe(false);

    // Wildcard entries in string arrays must match single & multi-level subdomains
    expect(
      embeddableURLValidator("https://sub.example.com/page", ["*.example.com"]),
    ).toBe(true);
    expect(
      embeddableURLValidator("https://a.b.example.com/page", ["*.example.com"]),
    ).toBe(true);
    expect(
      embeddableURLValidator("https://www.example.com/page", ["*.example.com"]),
    ).toBe(true);

    // Wildcard spoofing and apex mismatches must be rejected
    expect(
      embeddableURLValidator("https://notexample.com/page", ["*.example.com"]),
    ).toBe(false);
    expect(
      embeddableURLValidator("https://sub.example.com.evil.com/page", [
        "*.example.com",
      ]),
    ).toBe(false);
    expect(
      embeddableURLValidator("https://example.com/page", ["*.example.com"]),
    ).toBe(false);

    // Multi-level subdomain on default ALLOWED_DOMAINS wildcard (*.simplepdf.eu)
    expect(
      embeddableURLValidator("https://a.b.simplepdf.eu/doc", undefined),
    ).toBe(true);
    expect(
      embeddableURLValidator("https://notsimplepdf.eu/doc", undefined),
    ).toBe(false);
  });

  it("preserves allowSameOrigin for scheme-less URLs matching ALLOW_SAME_ORIGIN", () => {
    const ytNormalized = getEmbedLink(
      "https://youtube.com/watch?v=dQw4w9WgXcQ",
    );
    const ytSchemeless = getEmbedLink("youtube.com/watch?v=dQw4w9WgXcQ");
    expect(ytNormalized?.sandbox.allowSameOrigin).toBe(true);
    expect(ytSchemeless?.sandbox.allowSameOrigin).toBe(true);

    const driveNormalized = getEmbedLink(
      "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view",
    );
    const driveSchemeless = getEmbedLink(
      "drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view",
    );
    expect(driveNormalized?.sandbox.allowSameOrigin).toBe(true);
    expect(driveSchemeless?.sandbox.allowSameOrigin).toBe(true);
  });

  it("parses YouTube URLs with preceding query params, m.youtube.com, and does not misclassify non-shorts", () => {
    const withSiBeforeV = getEmbedLink(
      "https://www.youtube.com/watch?si=abc&v=dQw4w9WgXcQ",
    );
    expect(withSiBeforeV?.type).toBe("video");
    if (withSiBeforeV?.type === "video") {
      expect(withSiBeforeV.link).toBe(
        "https://www.youtube.com/embed/dQw4w9WgXcQ?enablejsapi=1",
      );
    }

    const withListBeforeV = getEmbedLink(
      "https://www.youtube.com/watch?list=PL1&v=dQw4w9WgXcQ",
    );
    expect(withListBeforeV?.type).toBe("video");
    if (withListBeforeV?.type === "video") {
      expect(withListBeforeV.link).toBe(
        "https://www.youtube.com/embed/dQw4w9WgXcQ?enablejsapi=1",
      );
    }

    const mobileYt = getEmbedLink(
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=15",
    );
    expect(
      embeddableURLValidator(
        "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
        undefined,
      ),
    ).toBe(true);
    expect(mobileYt?.type).toBe("video");
    expect(mobileYt?.sandbox.allowSameOrigin).toBe(true);
    if (mobileYt?.type === "video") {
      expect(mobileYt.link).toBe(
        "https://www.youtube.com/embed/dQw4w9WgXcQ?enablejsapi=1&start=15",
      );
    }

    // Query param containing "shorts" must NOT be misclassified as portrait YouTube Short
    const nonShort = getEmbedLink(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&note=shorts",
    );
    expect(nonShort?.type).toBe("video");
    expect(nonShort?.intrinsicSize).toEqual({ w: 560, h: 315 });

    // Actual /shorts/<id> URL remains portrait
    const realShort = getEmbedLink(
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    );
    expect(realShort?.type).toBe("video");
    expect(realShort?.intrinsicSize).toEqual({ w: 315, h: 560 });
  });

  it("blocks domain spoofing on Figma, Twitter/X, and Giphy parsers", () => {
    const spoofFigma = getEmbedLink("https://figma.com.evil.com/file/1");
    expect(spoofFigma?.type).toBe("generic");
    if (spoofFigma?.type === "generic") {
      expect(spoofFigma.link).toBe("https://figma.com.evil.com/file/1");
    }

    const spoofTwitterPath = getEmbedLink(
      "https://evil.com/x.com/user/status/123456",
    );
    expect(spoofTwitterPath?.type).toBe("generic");

    const spoofTwitterHost = getEmbedLink(
      "https://notx.com/user/status/123456",
    );
    expect(spoofTwitterHost?.type).toBe("generic");

    const validTwitter = getEmbedLink("https://x.com/excalidraw/status/123456");
    expect(validTwitter?.type).toBe("document");

    expect(maybeParseEmbedSrc("https://evilgiphyXcom/gifs/abc123")).toBe(
      "https://evilgiphyXcom/gifs/abc123",
    );
    expect(maybeParseEmbedSrc("https://evil.com/giphy.com/gifs/abc123")).toBe(
      "https://evil.com/giphy.com/gifs/abc123",
    );
    expect(maybeParseEmbedSrc("https://giphy.com/gifs/funny-cat-abc123")).toBe(
      "https://giphy.com/embed/abc123",
    );
  });

  it("caches MSForms embeds under originalLink so repeated getEmbedLink calls hit cache", () => {
    const msFormsUrl = "https://forms.microsoft.com/r/abc123";
    const first = getEmbedLink(msFormsUrl);
    const second = getEmbedLink(msFormsUrl);
    const third = getEmbedLink(msFormsUrl);

    expect(first?.type).toBe("generic");
    if (first?.type === "generic") {
      expect(first.link).toBe(
        "https://forms.microsoft.com/r/abc123?embed=true",
      );
    }
    expect(second).toBe(first);
    expect(third).toBe(second);
  });

  it("normalizes scheme-less host:port URLs, allows youtube-nocookie/mobile twitter/x domains, and hardens videoseries, leading-dot wildcard, and embed snippets", () => {
    // 1. Scheme-less host:port URLs normalize cleanly while non-HTTP schemes stay rejected
    const ytHostPort = getEmbedLink("youtube.com:443/watch?v=dQw4w9WgXcQ");
    expect(ytHostPort?.type).toBe("video");
    expect(ytHostPort?.sandbox.allowSameOrigin).toBe(true);
    if (ytHostPort?.type === "video") {
      expect(ytHostPort.link).toBe(
        "https://www.youtube.com/embed/dQw4w9WgXcQ?enablejsapi=1",
      );
    }

    const driveHostPort = getEmbedLink(
      "drive.google.com:443/file/d/1AbCdEf/view",
    );
    expect(driveHostPort?.type).toBe("video");
    expect(driveHostPort?.sandbox.allowSameOrigin).toBe(true);
    if (driveHostPort?.type === "video") {
      expect(driveHostPort.link).toBe(
        "https://drive.google.com/file/d/1AbCdEf/preview",
      );
    }

    const jsScheme = "javascript";
    expect(embeddableURLValidator(`${jsScheme}:123`, undefined)).toBe(false);
    expect(embeddableURLValidator("data:text/html,hi", undefined)).toBe(false);
    expect(
      embeddableURLValidator(
        "ftp://youtube.com/watch?v=dQw4w9WgXcQ",
        undefined,
      ),
    ).toBe(false);
    expect(
      getEmbedLink("ftp://youtube.com/watch?v=dQw4w9WgXcQ")?.sandbox
        .allowSameOrigin,
    ).toBe(false);

    // 2. youtube-nocookie.com, mobile.twitter.com, and mobile.x.com pass default validator & allowSameOrigin
    const nocookieUrl = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ";
    expect(embeddableURLValidator(nocookieUrl, undefined)).toBe(true);
    const nocookieRes = getEmbedLink(nocookieUrl);
    expect(nocookieRes?.type).toBe("video");
    expect(nocookieRes?.sandbox.allowSameOrigin).toBe(true);

    for (const mobileTweetUrl of [
      "https://mobile.twitter.com/excalidraw/status/123456",
      "https://mobile.x.com/excalidraw/status/123456",
    ]) {
      expect(embeddableURLValidator(mobileTweetUrl, undefined)).toBe(true);
      const mobileRes = getEmbedLink(mobileTweetUrl);
      expect(mobileRes?.type).toBe("document");
      expect(mobileRes?.sandbox.allowSameOrigin).toBe(true);
    }

    // 3. Malformed /embed/videoseries/extra must NOT be misparsed as video ID "videoseries"
    const malformedVideoseries = getEmbedLink(
      "https://www.youtube.com/embed/videoseries/extra",
    );
    expect(malformedVideoseries?.type).toBe("generic");

    // Leading-dot wildcard spoofing rejected in both string and Set matchers
    expect(matchHostname("https://..example.com/page", "*.example.com")).toBe(
      null,
    );
    expect(
      matchHostname("https://..example.com/page", new Set(["*.example.com"])),
    ).toBe(null);

    // 4. Twitter <blockquote> with earlier non-twitter <a> link & Gist <script> attribute boundary
    const twitterBlockquote =
      '<blockquote class="twitter-tweet"><p>See <a href="https://t.co/abc">link</a></p><a href="https://mobile.x.com/excalidraw/status/987654">date</a></blockquote>';
    expect(maybeParseEmbedSrc(twitterBlockquote)).toBe(
      "https://mobile.x.com/excalidraw/status/987654",
    );

    const validGistScript =
      '<script src="https://gist.github.com/octocat/12345abc.js"></script>';
    expect(maybeParseEmbedSrc(validGistScript)).toBe(
      "https://gist.github.com/octocat/12345abc",
    );

    const attrSpanningGistScript =
      '<script src="https://gist.github.com/octocat/12345abc" data-x="other.js"></script>';
    expect(maybeParseEmbedSrc(attrSpanningGistScript)).toBe(
      attrSpanningGistScript,
    );
  });
});
