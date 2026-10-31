import { describe, expect, it } from "vitest";
import {
  isLocalhostHostname,
  isSameOriginRoute,
  sanitizeUrlForDisplay,
  validateWebsiteUrl,
} from "../../src/core/url";

describe("validateWebsiteUrl", () => {
  it("validates standard http and https URLs", () => {
    const res1 = validateWebsiteUrl("https://example.com");
    expect(res1.valid).toBe(true);
    expect(res1.normalized).toBe("https://example.com/");
    expect(res1.isLocalhost).toBe(false);

    const res2 = validateWebsiteUrl("http://localhost:3000/features");
    expect(res2.valid).toBe(true);
    expect(res2.normalized).toBe("http://localhost:3000/features");
    expect(res2.isLocalhost).toBe(true);
  });

  it("infers protocol when scheme is missing and normalizes vercel.com typos to vercel.app", () => {
    const res1 = validateWebsiteUrl("example.com/products");
    expect(res1.valid).toBe(true);
    expect(res1.normalized).toBe("https://example.com/products");

    const res2 = validateWebsiteUrl("localhost:8080/app");
    expect(res2.valid).toBe(true);
    expect(res2.normalized).toBe("http://localhost:8080/app");

    const res3 = validateWebsiteUrl("https://yonelajohannes.vercel.com");
    expect(res3.valid).toBe(true);
    expect(res3.normalized).toBe("https://yonelajohannes.vercel.app/");
  });

  it("rejects invalid and unsafe protocols", () => {
    expect(validateWebsiteUrl("javascript:alert(1)").valid).toBe(false);
    expect(validateWebsiteUrl("file:///etc/passwd").valid).toBe(false);
    expect(validateWebsiteUrl("data:text/html,hello").valid).toBe(false);
    expect(validateWebsiteUrl("ftp://ftp.example.com").valid).toBe(false);
  });

  it("rejects empty or malformed URLs", () => {
    expect(validateWebsiteUrl("").valid).toBe(false);
    expect(validateWebsiteUrl("   ").valid).toBe(false);
  });
});

describe("isLocalhostHostname", () => {
  it("detects loopback addresses and local hosts", () => {
    expect(isLocalhostHostname("localhost")).toBe(true);
    expect(isLocalhostHostname("127.0.0.1")).toBe(true);
    expect(isLocalhostHostname("0.0.0.0")).toBe(true);
    expect(isLocalhostHostname("::1")).toBe(true);
    expect(isLocalhostHostname("app.localhost")).toBe(true);
    expect(isLocalhostHostname("dev.local")).toBe(true);
    expect(isLocalhostHostname("example.com")).toBe(false);
  });
});

describe("isSameOriginRoute", () => {
  it("matches same origin URLs", () => {
    expect(isSameOriginRoute("https://example.com/pricing", "https://example.com/")).toBe(true);
    expect(isSameOriginRoute("https://other.com/pricing", "https://example.com/")).toBe(false);
    expect(isSameOriginRoute("http://localhost:3000/app", "http://localhost:3000/")).toBe(true);
  });
});

describe("validateWebsiteUrl security", () => {
  it("rejects cloud metadata, link-local hosts and credentials", () => {
    expect(validateWebsiteUrl("http://169.254.169.254/latest/meta-data").valid).toBe(false);
    expect(validateWebsiteUrl("http://169.254.170.2/v2/credentials").valid).toBe(false);
    expect(validateWebsiteUrl("http://metadata.google.internal/").valid).toBe(false);
    expect(validateWebsiteUrl("http://[fe80::1]/").valid).toBe(false);
    expect(validateWebsiteUrl("http://[fd00:ec2::254]/latest/meta-data").valid).toBe(false);
    expect(validateWebsiteUrl("http://100.100.100.200/latest/meta-data").valid).toBe(false);
    expect(validateWebsiteUrl("https://user:secret@example.com/").valid).toBe(false);
  });

  it("normalizes equivalent URLs to the same project URL", () => {
    expect(validateWebsiteUrl("example.com").normalized).toBe(validateWebsiteUrl("https://example.com/").normalized);
    expect(validateWebsiteUrl(" localhost:3000/app ").normalized).toBe("http://localhost:3000/app");
  });
});

describe("sanitizeUrlForDisplay", () => {
  it("formats URLs cleanly for display", () => {
    expect(sanitizeUrlForDisplay("https://example.com/features/item")).toBe("example.com/features/item");
    expect(sanitizeUrlForDisplay("http://localhost:3000/")).toBe("localhost:3000");
  });
});
