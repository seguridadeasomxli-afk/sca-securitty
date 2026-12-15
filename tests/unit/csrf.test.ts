import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { isSameOrigin } from "@/lib/csrf";

const req = (h: Record<string, string>) => new NextRequest("http://sca.local/api/caseta/sync", { method: "POST", headers: h });

describe("isSameOrigin", () => {
  it("acepta el mismo host y rechaza otros orígenes o la ausencia de Origin/Referer", () => {
    expect(isSameOrigin(req({ host: "sca.local", origin: "http://sca.local" }))).toBe(true);
    expect(isSameOrigin(req({ host: "sca.local", referer: "http://sca.local/caseta" }))).toBe(true);
    expect(isSameOrigin(req({ host: "sca.local", origin: "https://malicioso.example" }))).toBe(false);
    expect(isSameOrigin(req({ host: "sca.local" }))).toBe(false);
    expect(isSameOrigin(req({ host: "sca.local", origin: "null" }))).toBe(false);
  });
});
