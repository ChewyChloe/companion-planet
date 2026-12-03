// Web search for the companion, through the Tavily Search API.
// https://docs.tavily.com/documentation/api-reference/endpoint/search
import { providerDiagnostic, providerFetch, readErrorBody } from "./dialogue.js";

export const searchEndpoint = "https://api.tavily.com/search";
export const maxSearchQuery = 200;
export const maxSources = 5;
const snippetLimit = 240;

const text = (value, limit) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";

function webUrl(value) {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function reasonFor(status) {
  if (status === 401 || status === 403) return "invalid_key";
  // 429: rate limited; 432: plan limit; 433: pay-as-you-go limit.
  if (status === 429 || status === 432 || status === 433) return "quota";
  return "failed";
}

/**
 * @param {string} query
 * @param {{key: string, fetcher?: typeof providerFetch, timeout?: number, includeAnswer?: boolean}} options
 * @returns {Promise<{ok: true, answer: string | null, sources: {title: string, url: string, snippet: string}[]} | {ok: false, reason: string}>}
 */
export async function searchWeb(query, { key, fetcher = providerFetch, timeout = 10_000, includeAnswer = true }) {
  try {
    const response = await fetcher(searchEndpoint, {
      method: "POST",
      signal: AbortSignal.timeout(timeout),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        query,
        search_depth: "basic",
        max_results: maxSources,
        include_answer: includeAnswer ? "basic" : false,
      }),
    });
    if (!response.ok) {
      const body = await readErrorBody(response);
      const message = body?.detail?.error;
      const diagnostic = providerDiagnostic(searchEndpoint, "tavily",
        { code: response.status, message: typeof message === "string" ? message : undefined }, [key, query]);
      console.warn(`[search] http_${response.status} ${JSON.stringify(diagnostic)}`);
      return { ok: false, reason: reasonFor(response.status) };
    }
    const data = await response.json();
    const sources = (Array.isArray(data?.results) ? data.results : []).flatMap((result) => {
      const url = webUrl(result?.url);
      if (!url) return [];
      return [{ title: text(result.title, 160) || new URL(url).hostname, url, snippet: text(result.content, snippetLimit) }];
    }).slice(0, maxSources);
    const answer = text(data?.answer, 600) || null;
    console.info(`[search] ok ${sources.length}`);
    return { ok: true, answer, sources };
  } catch (error) {
    const offline = error?.name === "TimeoutError" || error?.name === "AbortError" || error instanceof TypeError;
    console.warn(`[search] ${offline ? "offline" : "invalid_response"}`);
    return { ok: false, reason: offline ? "offline" : "failed" };
  }
}
