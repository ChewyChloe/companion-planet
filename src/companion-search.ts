import type { AnswerBy } from "./domain";
import { googleSearchUrl, openSearchWindow } from "./search/open-search-window";
import { useWorld } from "./store";

export interface FoundSource { title: string; url: string; snippet: string }
export type SearchOutcome =
  | { status: "ok"; id: string | null; answer: string | null; answerBy: AnswerBy | null; sources: FoundSource[] }
  | { status: "safety"; answer: string }
  | { status: "saved"; id: string | null; message: string };

const unavailableMessages: Record<string, string> = {
  no_key: "還沒設定搜尋金鑰，先記在待查清單",
  invalid_key: "搜尋金鑰無效，先記在待查清單",
  quota: "搜尋額度用完了，先記在待查清單",
  offline: "現在連不上，先記在待查清單",
};

function readSources(value: unknown): FoundSource[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is FoundSource =>
    !!item && typeof item.title === "string" && typeof item.url === "string" && /^https?:\/\//.test(item.url)
    && typeof item.snippet === "string");
}

/**
 * Asks the local server to look something up. A result is saved to the search record;
 * when search is unavailable the question is saved as still to be looked up.
 * `replaceId` re-asks an item already on the list instead of adding a new one.
 */
export async function askCompanion(query: string, replaceId?: string): Promise<SearchOutcome> {
  const text = query.trim();
  const store = useWorld.getState();
  const keep = (reason: string): SearchOutcome => ({
    status: "saved",
    id: replaceId ?? store.addDeferred(text),
    message: unavailableMessages[reason] ?? "這次沒查到，先記在待查清單",
  });
  try {
    const response = await fetch("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ query: text }),
    });
    if (response.status === 429) return keep("busy");
    if (!response.ok) return keep("failed");
    const data = await response.json();
    if (data?.status === "safety" && typeof data.answer === "string") return { status: "safety", answer: data.answer };
    if (data?.status !== "ok") return keep(typeof data?.reason === "string" ? data.reason : "failed");
    const answer = typeof data.answer === "string" && data.answer.trim() ? data.answer.trim() : null;
    const answerBy: AnswerBy | null = data.answerBy === "ai" || data.answerBy === "search" ? data.answerBy : null;
    const sources = readSources(data.sources);
    const id = useWorld.getState().recordSearch(text, { answer, answerBy, sources }, replaceId);
    return { status: "ok", id, answer, answerBy, sources };
  } catch {
    return keep("offline");
  }
}

/** Opens a page in the user's browser: the desktop shell's default browser, or a web popup. */
export function openExternal(url: string) {
  if (window.desktop) window.desktop.openExternal(url);
  else if (!openSearchWindow(url)) window.open(url, "_blank", "noopener,noreferrer");
}

export const openGoogle = (query: string) => openExternal(googleSearchUrl(query));

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
