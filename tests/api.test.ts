import { it, expect } from "vitest";
import { fallbackLines } from "../shared/fallback-lines.js";
import { startServer } from "../server/index.js";
import { Response as UndiciResponse } from "undici";
it("serves mock chat; rejects unsafe origin and invalid payloads", async () => {
  const server = await startServer({ port: 0 });
  const address = server.address() as { port: number };
  const root = `http://127.0.0.1:${address.port}`;
  try {
    expect((await fetch(root + "/api/health")).ok).toBe(true);
    const body = { message: "今天好累", phase: "idle", hour: 12 };
    const post = (value: unknown, origin = root) =>
      fetch(root + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: JSON.stringify(value),
      });
    expect((await post({ ...body, message: "x".repeat(601) })).status).toBe(
      400,
    );
    expect((await post(body, "https://evil.example")).status).toBe(403);
    const reply = await (await post(body)).json();
    expect(reply.user_intent).toBe("tired");
    expect(reply).toMatchObject({ intent: "tired", mood: "sleepy", suggested_action: "rest" });
    expect(fallbackLines.find(line => line.id === reply.id)?.intent).toBe("tired");
    const history = [{ role: "user", content: "明天考試" }, ...Array.from({ length: 4 }, () => [
      { role: "assistant", content: "我在這裡" },
      { role: "user", content: "嗯嗯" },
    ]).flat(), { role: "assistant", content: "我聽著" }];
    const next = { ...body, message: "可是我還沒讀完", history };
    expect(await (await post(next)).json()).toMatchObject({ intent: "exam" });
    expect((await post({ ...next, history: [...history, history[0]] })).status).toBe(400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("allows embedded GLB texture fetches without allowing remote connections", async () => {
  const server = await startServer({ port: 0, staticFiles: true });
  const address = server.address() as { port: number };
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/`);
    const policy = response.headers.get("content-security-policy") || "";
    expect(policy.split(";").map((rule) => rule.trim())).toContain(
      "connect-src 'self' blob:",
    );
    expect(policy).toContain("script-src 'self';");
    expect(policy).not.toContain("connect-src *");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("restricts the desktop loopback service and supports offline chat", async () => {
  const token = "desktop-session-test";
  const server = await startServer({ port: 0, desktopToken: token, enableProvider: false });
  const { port } = server.address() as { port: number };
  const root = `http://127.0.0.1:${port}`;
  const desktop = { "X-Companion-Desktop": token };
  try {
    expect((await fetch(root + "/api/health")).status).toBe(403);
    expect((await fetch(root + "/api/health", { headers: { ...desktop, Origin: "https://example.com" } })).status).toBe(403);
    expect((await fetch(`http://localhost:${port}/api/health`, { headers: desktop })).status).toBe(403);
    expect(await (await fetch(root + "/api/health", { headers: desktop })).json()).toEqual({
      ok: true, provider: "mock",
    });
    const reply = await fetch(root + "/api/chat", {
      method: "POST",
      headers: { ...desktop, "Content-Type": "application/json" },
      body: JSON.stringify({ message: "今天好累", phase: "idle", hour: 12 }),
    });
    expect(await reply.json()).toMatchObject({ provider: "mock", intent: "tired" });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("companion search: no key saves for later, validates input, answers safety locally", async () => {
  let calls = 0;
  const server = await startServer({
    port: 0, enableProvider: false, searchKey: () => "",
    searchFetcher: async () => { calls++; throw new Error("must not be called"); },
  });
  const root = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const ask = (query: unknown) => fetch(root + "/api/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: root },
    body: JSON.stringify({ query }),
  });
  try {
    expect(await (await ask("導數的定義")).json()).toEqual({ status: "unavailable", reason: "no_key" });
    expect((await ask("x".repeat(201))).status).toBe(400);
    expect((await ask("  ")).status).toBe(400);
    expect((await ask(42)).status).toBe(400);
    const safety = await (await ask("我現在有危險")).json();
    expect(safety.status).toBe("safety");
    expect(safety.answer).toMatch(/110|119/);
    expect(calls).toBe(0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("companion search returns the search engine's answer and sources when no model is set", async () => {
  const requests: { url: string; body: any; auth: string }[] = [];
  const server = await startServer({
    port: 0, enableProvider: false, searchKey: () => "tvly-test",
    searchFetcher: async (url: string, init: any) => {
      requests.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
      return new UndiciResponse(JSON.stringify({
        answer: "導數是瞬時變化率。",
        results: [
          { title: "導數 - 維基百科", url: "https://zh.wikipedia.org/wiki/導數", content: "在微積分中，導數…", score: .9 },
          { title: "bad", url: "javascript:alert(1)", content: "x" },
        ],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  const root = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const result = await (await fetch(root + "/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: root },
      body: JSON.stringify({ query: " 導數的定義 " }),
    })).json();
    expect(result).toMatchObject({ status: "ok", answer: "導數是瞬時變化率。", answerBy: "search" });
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].url).toMatch(/^https:\/\/zh\.wikipedia\.org\//);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ url: "https://api.tavily.com/search", auth: "Bearer tvly-test" });
    expect(requests[0].body).toMatchObject({ query: "導數的定義", search_depth: "basic", max_results: 5 });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
