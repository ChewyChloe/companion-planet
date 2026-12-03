import { afterEach, describe, expect, it, vi } from "vitest";
import { Response } from "undici";
import { searchWeb } from "../server/search.js";
import { summarizeSources } from "../server/dialogue.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

describe("searchWeb", () => {
  it("maps Tavily results to bounded, web-only sources", async () => {
    const result = await searchWeb("光合作用", {
      key: "tvly-k",
      fetcher: (async () => json({
        answer: "  植物利用光能製造養分。 ",
        results: [
          { title: "光合作用", url: "https://example.org/a", content: "x".repeat(500) },
          { title: "", url: "http://example.net/b", content: "  多餘   空白  " },
          { title: "壞", url: "data:text/html,hi", content: "x" },
          ...Array.from({ length: 6 }, (_, i) => ({ title: `t${i}`, url: `https://e.org/${i}`, content: "c" })),
        ],
      })) as never,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer).toBe("植物利用光能製造養分。");
    expect(result.sources).toHaveLength(5);
    expect(result.sources[0].snippet).toHaveLength(240);
    expect(result.sources[1]).toEqual({ title: "example.net", url: "http://example.net/b", snippet: "多餘 空白" });
    expect(result.sources.every(s => /^https?:/.test(s.url))).toBe(true);
  });

  it.each([
    [401, "invalid_key"],
    [429, "quota"],
    [432, "quota"],
    [433, "quota"],
    [500, "failed"],
  ])("maps HTTP %i to %s without logging the key or query", async (status, reason) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await searchWeb("我的秘密問題", {
      key: "tvly-secret",
      fetcher: (async () => json({ detail: { error: "Bad key tvly-secret for 我的秘密問題" } }, status)) as never,
    });
    expect(result).toEqual({ ok: false, reason });
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).not.toContain("tvly-secret");
    expect(logged).not.toContain("我的秘密問題");
  });

  it("treats network errors and timeouts as offline", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = await searchWeb("q", { key: "k", fetcher: (async () => { throw new TypeError("fetch failed"); }) as never });
    expect(failed).toEqual({ ok: false, reason: "offline" });
    const slow = await searchWeb("q", {
      key: "k",
      timeout: 10,
      fetcher: ((_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) =>
        init.signal.addEventListener("abort", () => reject(init.signal.reason)))) as never,
    });
    expect(slow).toEqual({ ok: false, reason: "offline" });
  });
});

describe("summarizeSources", () => {
  const sources = [
    { title: "甲", url: "https://a.example", snippet: "第一段摘錄" },
    { title: "乙", url: "https://b.example", snippet: "第二段摘錄" },
  ];

  it("sends numbered excerpts and returns the model's answer", async () => {
    let body: any;
    const answer = await summarizeSources("問題", sources, {
      apiKey: "sk-test",
      fetcher: (async (_url: string, init: { body: string }) => {
        body = JSON.parse(init.body);
        return json({ choices: [{ message: { content: " 答案 [1][2] " } }] });
      }) as never,
    });
    expect(answer).toBe("答案 [1][2]");
    const user = body.messages.at(-1).content;
    expect(user).toContain("[1] 甲\n第一段摘錄");
    expect(user).toContain("[2] 乙\n第二段摘錄");
    expect(body.messages[0].content).toMatch(/繁體中文/);
  });

  it("returns null without a key, without sources, or when the model fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const never = (async () => { throw new Error("unused"); }) as never;
    expect(await summarizeSources("q", sources, { apiKey: "", fetcher: never })).toBeNull();
    expect(await summarizeSources("q", [], { apiKey: "k", fetcher: never })).toBeNull();
    expect(await summarizeSources("q", sources, { apiKey: "k", fetcher: (async () => json({ error: {} }, 500)) as never })).toBeNull();
    expect(await summarizeSources("q", sources, { apiKey: "k", fetcher: never })).toBeNull();
  });
});
