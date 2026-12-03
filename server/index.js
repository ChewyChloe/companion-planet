import express from "express";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { getReply, summarizeSources, urgent } from "./dialogue.js";
import { maxSearchQuery, searchWeb } from "./search.js";
import { safetyReply } from "../shared/dialogue.js";
import { loopbackHosts, localOrigins } from "./access.js";
export async function startServer({
  port = Number(process.env.PORT) || 3001,
  host = "127.0.0.1",
  staticFiles = false,
  allowedHosts = loopbackHosts,
  desktopToken = "",
  enableProvider = true,
  allowedOrigins = /** @type {string[]} */ ([]),
  // A function, so the desktop app can read a key the user saves after startup.
  searchKey = () => process.env.SEARCH_API_KEY || "",
  searchFetcher = /** @type {any} */ (undefined),
  llmFetcher = /** @type {any} */ (undefined),
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  if (desktopToken) {
    app.use((req, res, next) => {
      const host = `127.0.0.1:${req.socket.localPort}`;
      if (req.headers.host !== host ||
        req.headers["x-companion-desktop"] !== desktopToken ||
        (req.headers.origin && req.headers.origin !== `http://${host}`)) {
        return res.sendStatus(403);
      }
      next();
    });
  }
  app.use("/api", (req, res, next) => {
    if (!allowedHosts.includes(req.hostname))
      return res.status(403).json({ error: "Host rejected" });
    const origin = req.headers.origin;
    const own = `http://${req.headers.host}`;
    if (origin && origin !== own && !allowedOrigins.includes(origin))
      return res.status(403).json({ error: "Origin rejected" });
    next();
  });
  app.use(express.json({ limit: "8kb" }));
  const calls = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, value] of calls)
      if (now - value.at > 60_000) calls.delete(key);
  }, 60_000);
  sweep.unref();
  const limited = (req) => {
    const ip = req.ip;
    const now = Date.now();
    const old = calls.get(ip);
    const count =
      old && now - old.at < 60_000
        ? { at: old.at, count: old.count + 1 }
        : { at: now, count: 1 };
    calls.set(ip, count);
    return count.count > 20;
  };
  app.get("/api/health", (_req, res) =>
    res.json({ ok: true, provider: enableProvider && process.env.LLM_API_KEY ? "llm" : "mock" }),
  );
  app.post("/api/chat", async (req, res) => {
    const { message, phase, hour, history = [], companionId } = req.body || {};
    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 600 ||
      !["idle", "focus", "break"].includes(phase) ||
      !Number.isInteger(hour) ||
      hour < 0 ||
      hour > 23 ||
      !Array.isArray(history) ||
      history.length > 10 ||
      history.some(
        (x) =>
          !x ||
          !["user", "assistant"].includes(x.role) ||
          typeof x.content !== "string" ||
          x.content.length > 600,
      )
    )
      return res.status(400).json({ error: "Invalid input" });
    if (limited(req)) return res.status(429).json({ error: "請稍候再試" });
    res.json(
      await getReply({
        message: message.trim(),
        phase,
        hour,
        history,
        companionId,
      }, enableProvider ? undefined : { apiKey: "" }),
    );
  });
  app.post("/api/search", async (req, res) => {
    const { query } = req.body || {};
    if (typeof query !== "string" || !query.trim() || query.length > maxSearchQuery)
      return res.status(400).json({ error: "Invalid input" });
    if (limited(req)) return res.status(429).json({ error: "請稍候再試" });
    const text = query.trim();
    if (urgent(text))
      return res.json({ status: "safety", answer: safetyReply(text).reply_text, answerBy: null, sources: [] });
    const key = searchKey();
    if (!key) return res.json({ status: "unavailable", reason: "no_key" });
    const llm = enableProvider && process.env.LLM_API_KEY;
    const found = await searchWeb(text, { key, fetcher: searchFetcher });
    if (!found.ok) return res.json({ status: "unavailable", reason: found.reason });
    const summary = llm
      ? await summarizeSources(text, found.sources, llmFetcher ? { fetcher: llmFetcher } : undefined)
      : null;
    const answer = summary ?? found.answer;
    res.json({
      status: "ok",
      answer,
      answerBy: summary ? "ai" : answer ? "search" : null,
      sources: found.sources,
    });
  });
  if (staticFiles) {
    // GLTFLoader fetches embedded images through local blob URLs (ImageBitmapLoader).
    app.use((_req, res, next) => {
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      );
      next();
    });
    const directory = fileURLToPath(new URL("../dist", import.meta.url));
    app.use(express.static(directory));
    app.get("/", (_req, res) =>
      res.sendFile(path.join(directory, "index.html")),
    );
  }
  app.use((err, _req, res, _next) => {
    void _next;
    res
      .status(err.status || 500)
      .json({ error: "Request could not be processed" });
  });
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ port, host, exclusive: true }, resolve);
  });
  server.on("close", () => clearInterval(sweep));
  return server;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  startServer({ allowedOrigins: localOrigins(5173) }).then((server) =>
    console.log(`Companion API listening on ${server.address().port}`),
  );
