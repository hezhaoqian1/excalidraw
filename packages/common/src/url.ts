import { sanitizeUrl } from "@braintree/sanitize-url";

import { escapeDoubleQuotes } from "./utils";

export const normalizeLink = (link: string) => {
  link = link.trim();
  if (!link) {
    return link;
  }
  return sanitizeUrl(escapeDoubleQuotes(link));
};

const RE_PROTOCOL_RELATIVE = /^\/[/\\]/;
const RE_VALID_PROTOCOL_RELATIVE = /^\/\/[^/\\]/;

const getLocationOrigin = (): string | null => {
  if (typeof globalThis.location === "undefined") {
    return null;
  }
  const { origin } = globalThis.location;
  if (typeof origin !== "string" || !origin || origin === "null") {
    return null;
  }
  return origin;
};

const stripUrlWhitespaceAndControls = (input: string): string => {
  let start = 0;
  let end = input.length;
  while (start < end && input.charCodeAt(start) <= 0x20) {
    start++;
  }
  while (end > start && input.charCodeAt(end - 1) <= 0x20) {
    end--;
  }
  return input.slice(start, end).replace(/[\t\n\r]/g, "");
};

const isLocalCleanedLink = (
  cleaned: string,
  origin: string | null,
): boolean => {
  if (cleaned.startsWith("/")) {
    if (RE_PROTOCOL_RELATIVE.test(cleaned)) {
      return false;
    }
    if (!origin) {
      return true;
    }
    try {
      const parsed = new URL(cleaned, origin);
      return parsed.origin === origin;
    } catch {
      return false;
    }
  }

  if (!origin) {
    return false;
  }

  try {
    const parsed = new URL(cleaned);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.origin === origin
    );
  } catch {
    return false;
  }
};

export const isLocalLink = (link: string | null) => {
  if (!link) {
    return false;
  }
  const cleaned = stripUrlWhitespaceAndControls(link);
  const normalizedCleaned = stripUrlWhitespaceAndControls(normalizeLink(link));
  if (!cleaned || !normalizedCleaned) {
    return false;
  }

  const origin = getLocationOrigin();
  return (
    isLocalCleanedLink(cleaned, origin) &&
    isLocalCleanedLink(normalizedCleaned, origin)
  );
};

/**
 * Returns URL sanitized and safe for usage in places such as
 * iframe's src attribute or <a> href attributes.
 */
export const toValidURL = (link: string) => {
  const rawTrimmed = link.trim();
  link = normalizeLink(link);
  if (!link) {
    return "about:blank";
  }

  const cleaned = stripUrlWhitespaceAndControls(link);

  // make relative links into fully-qualified urls
  if (cleaned.startsWith("/")) {
    const origin = getLocationOrigin();
    if (!origin) {
      return "about:blank";
    }

    if (
      RE_VALID_PROTOCOL_RELATIVE.test(rawTrimmed) &&
      RE_VALID_PROTOCOL_RELATIVE.test(cleaned)
    ) {
      try {
        const parsed = new URL(cleaned, origin);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          return parsed.href;
        }
      } catch {
        return "about:blank";
      }
      return "about:blank";
    }

    if (RE_PROTOCOL_RELATIVE.test(cleaned)) {
      return "about:blank";
    }

    try {
      const parsed = new URL(cleaned, origin);
      if (parsed.origin === origin) {
        return parsed.href;
      }
    } catch {
      return "about:blank";
    }
    return "about:blank";
  }

  try {
    new URL(link);
  } catch {
    // if link does not parse as URL, assume invalid and return blank page
    return "about:blank";
  }

  return link;
};
