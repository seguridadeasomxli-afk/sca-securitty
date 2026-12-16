import { describe, expect, it } from "vitest";
import { securityTxt } from "@/lib/security/security-txt";

/** SEC-026: /.well-known/security.txt conforme a RFC 9116. */
describe("security.txt", () => {
  const now = new Date("2026-12-16T10:00:00Z");

  it("trae Contact, Expires futuro (≤ 1 año), Canonical y Policy", () => {
    const txt = securityTxt({ baseUrl: "https://sca.example.com/", contact: "seguridad@example.com", now });
    expect(txt).toContain("Contact: mailto:seguridad@example.com");
    expect(txt).toContain("Canonical: https://sca.example.com/.well-known/security.txt");
    expect(txt).toContain("Policy: https://sca.example.com/divulgacion");
    expect(txt).toContain("Preferred-Languages: es, en");
    const exp = new Date(/Expires: (.+)/.exec(txt)![1]!);
    expect(exp.getTime()).toBeGreaterThan(now.getTime());
    expect(exp.getTime() - now.getTime()).toBeLessThanOrEqual(366 * 24 * 3600_000);
    expect(txt.endsWith("\n")).toBe(true);
  });

  it("sin contacto configurado usa seguridad@<dominio>; acepta URL https", () => {
    expect(securityTxt({ baseUrl: "https://acceso.cliente.mx", now })).toContain("Contact: mailto:seguridad@acceso.cliente.mx");
    expect(securityTxt({ baseUrl: "https://a.mx", contact: "https://cliente.mx/reportes", now })).toContain("Contact: https://cliente.mx/reportes");
  });
});
