import { fetchWebsiteHtmlDocument } from "./website-projects";

export type WebsiteProxyStatus = "ok" | "empty" | "error";

export type WebsiteProxyPreview = {
  status: WebsiteProxyStatus;
  html: string;
  finalUrl?: string;
  message?: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, " ");
}

/** Keep existing attribute entities intact; only make the value safe inside double quotes. */
function quoteAttribute(value: string): string {
  return value.replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, " ");
}

function statusDocument(status: Exclude<WebsiteProxyStatus, "ok">, title: string, message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="seene-proxy" content="${status}"><title>${escapeHtml(title)}</title><style>body{margin:0;padding:24px;font:14px/1.5 sans-serif;background:#fff;color:#111}</style></head><body data-seene-proxy-status="${status}"><p>${escapeHtml(message)}</p></body></html>`;
}

/**
 * Remove everything that can execute or navigate from a third-party page before it is served from
 * the Seene origin. The iframe still runs without `allow-scripts` and with a script-src 'none' CSP,
 * so this is the first layer of defence, not the only one.
 */
export function sanitizeProxyHtml(html: string, finalUrl: string): { html: string; usable: boolean; textLength: number } {
  let output = html.replace(/<!--[\s\S]*?-->/g, "");

  // Protect stylesheet blocks from the tag rewriter: CSS can legitimately contain `<` characters.
  const styleBlocks: string[] = [];
  output = output.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, block => {
    const token = `\u0000SEENE_STYLE_${styleBlocks.length}\u0000`;
    styleBlocks.push(block);
    return token;
  });

  // Remove active/nested-document elements including their contents. Scripts may be unclosed in
  // malformed third-party markup, so remove any residual opening/closing tags afterwards too.
  const containerTags = ["script", "noscript", "iframe", "object", "applet", "portal", "template"];
  for (const tag of containerTags) {
    output = output.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), "");
    output = output.replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, "gi"), "");
  }
  for (const tag of ["embed", "frame", "frameset"]) {
    output = output.replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, "gi"), "");
  }

  output = output.replace(/<base\b[^>]*>/gi, "");

  const rewriteTag = (match: string, rawName: string, rawAttributes: string): string => {
    const tag = rawName.toLowerCase();
    const attributes = rawAttributes ?? "";
    const selfClosing = /\/\s*$/.test(attributes);
    const body = selfClosing ? attributes.replace(/\/\s*$/, "") : attributes;

    if (tag === "meta") {
      const httpEquiv = /\bhttp-equiv\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(body);
      const value = (httpEquiv?.[1] ?? httpEquiv?.[2] ?? httpEquiv?.[3] ?? "").toLowerCase();
      if (value === "refresh" || value === "content-security-policy") return "";
    }
    if (tag === "link") {
      const rel = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(body);
      const tokens = (rel?.[1] ?? rel?.[2] ?? rel?.[3] ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      if (!tokens.some(token => token === "stylesheet" || token === "icon" || token === "shortcut")) return "";
    }

    let clean = "";
    const attributePattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    for (const attribute of body.matchAll(attributePattern)) {
      const name = attribute[1];
      const lower = name.toLowerCase();
      if (lower.startsWith("on") || lower === "srcdoc" || lower === "nonce") continue;
      const value = attribute[2] ?? attribute[3] ?? attribute[4];
      if (value !== undefined) {
        const compact = value.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
        if (
          (lower === "href" || lower === "xlink:href" || lower === "src" || lower === "action" || lower === "formaction") &&
          /^(javascript:|vbscript:|data:text\/html)/i.test(compact)
        ) continue;
      }
      clean += ` ${name}${value === undefined ? "" : `="${quoteAttribute(value)}"`}`;
    }
    return `<${rawName}${clean}${selfClosing ? " /" : ""}>`;
  };

  output = output.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g, rewriteTag);
  styleBlocks.forEach((block, index) => {
    output = output.replace(`\u0000SEENE_STYLE_${index}\u0000`, block);
  });

  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(output);
  const body = bodyMatch ? bodyMatch[1] : output;
  const visibleMarkup = body
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<template\b[^>]*>[\s\S]*?<\/template\s*>/gi, "");
  const textLength = visibleMarkup
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|#160|#xA0);/gi, " ")
    .replace(/&[a-z][a-z0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim().length;
  const hasMedia = /<(?:img|picture|video|svg|canvas)\b/i.test(visibleMarkup);
  const hasDescribedImage = /<img\b[^>]*\balt\s*=\s*(?:"[^"]+"|'[^']+')/i.test(visibleMarkup);
  const usable = textLength >= 12 || hasMedia && hasDescribedImage;

  const head = `<base href="${escapeAttribute(finalUrl)}"><meta name="seene-proxy" content="ok">`;
  const withHead = /<head\b[^>]*>/i.test(output)
    ? output.replace(/<head\b[^>]*>/i, match => `${match}${head}`)
    : /<html\b[^>]*>/i.test(output)
      ? output.replace(/<html\b[^>]*>/i, match => `${match}<head>${head}</head>`)
      : `<!doctype html><html><head>${head}</head><body>${output}</body></html>`;

  return { html: withHead, usable, textLength };
}

/** Fetch, sanitize and wrap a page for the local same-origin preview iframe. */
export async function buildWebsiteProxyPreview(targetUrl: string): Promise<WebsiteProxyPreview> {
  let document: Awaited<ReturnType<typeof fetchWebsiteHtmlDocument>>;
  try {
    document = await fetchWebsiteHtmlDocument(targetUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The page could not be loaded.";
    return {
      status: "error",
      html: statusDocument("error", "Seene preview unavailable", message),
      message,
    };
  }

  const contentType = (document.headers["content-type"] ?? "").toLowerCase();
  if (contentType && !contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
    const message = "This address did not return an HTML page, so Seene will use the captured snapshot.";
    return {
      status: "empty",
      html: statusDocument("empty", "Seene preview unavailable", message),
      finalUrl: document.finalUrl,
      message,
    };
  }

  const sanitized = sanitizeProxyHtml(document.html, document.finalUrl);
  if (!sanitized.usable) {
    const message = "This page needs JavaScript to render, so Seene will use the captured snapshot.";
    return {
      status: "empty",
      html: statusDocument("empty", "Seene preview unavailable", message),
      finalUrl: document.finalUrl,
      message,
    };
  }

  return { status: "ok", html: sanitized.html, finalUrl: document.finalUrl };
}

/** Response headers for proxied preview HTML. Keeps the preview origin script-free and isolated. */
export function websiteProxyHeaders(finalUrl?: string): Record<string, string> {
  let targetOrigin = "";
  try {
    if (finalUrl) targetOrigin = new URL(finalUrl).origin;
  } catch {
    targetOrigin = "";
  }
  const baseUri = targetOrigin ? `'self' ${targetOrigin}` : "'self'";
  const csp = [
    "default-src 'none'",
    "script-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "worker-src 'none'",
    "manifest-src 'none'",
    "connect-src 'none'",
    "form-action 'none'",
    `base-uri ${baseUri}`,
    "style-src 'self' 'unsafe-inline' https: http:",
    "img-src 'self' data: blob: https: http:",
    "font-src 'self' data: https: http:",
    "media-src 'self' data: blob: https: http:",
    "frame-ancestors 'self'",
  ].join("; ");
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  };
}
