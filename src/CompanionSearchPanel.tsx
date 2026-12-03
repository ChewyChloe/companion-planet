import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { useWorld } from "./store";
import { maxDeferredLength, type AnswerBy, type SearchSource } from "./domain";
import { askCompanion, hostOf, openExternal, openGoogle, type FoundSource } from "./companion-search";

export type SearchPanelMode = "ask" | "review";
export interface SearchRequest { query: string }

interface Shown {
  query: string;
  status: "pending" | "ok" | "safety" | "saved";
  answer?: string | null;
  answerBy?: AnswerBy | null;
  sources?: FoundSource[];
  message?: string;
}

const answerLabel = (by: AnswerBy | null | undefined) => by === "ai" ? "AI 整理（可能有誤）" : "搜尋摘要";

function Sources({ sources }: { sources: (SearchSource & { snippet?: string })[] }) {
  if (!sources.length) return null;
  return (
    <ol className="search-sources">
      {sources.map((source, index) => (
        <li className="search-source" key={source.url}>
          <div>
            <span className="search-source-title">[{index + 1}] {source.title}</span>
            <small>{hostOf(source.url)}</small>
            {source.snippet && <p>{source.snippet.slice(0, 80)}{source.snippet.length > 80 ? "…" : ""}</p>}
          </div>
          <button type="button" onClick={() => openExternal(source.url)} aria-label={`開啟來源：${source.title}`}>
            開啟
          </button>
        </li>
      ))}
    </ol>
  );
}

/** The companion looks things up so the user never lands on a results page full of other links. */
export function CompanionSearchPanel({ mode, companionName, request, onRequestTaken, onModeChange, onClose }: {
  mode: SearchPanelMode;
  companionName: string;
  /** A question handed over from elsewhere (the search planet), asked as soon as the panel opens. */
  request?: SearchRequest | null;
  onRequestTaken: () => void;
  onModeChange: (mode: SearchPanelMode) => void;
  onClose: () => void;
}) {
  const items = useWorld(s => s.deferredQueries);
  const remove = useWorld(s => s.removeDeferred);
  const [text, setText] = useState("");
  const [shown, setShown] = useState<Shown | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const generation = useRef(0);
  const ask = async (query: string) => {
    const id = ++generation.current;
    setShown({ query, status: "pending" });
    const outcome = await askCompanion(query);
    if (id !== generation.current) return;
    if (outcome.status === "ok") setShown({ query, ...outcome });
    else if (outcome.status === "safety") setShown({ query, status: "safety", answer: outcome.answer });
    else setShown({ query, status: "saved", message: outcome.message });
  };
  const asked = useRef<SearchRequest | null>(null);
  useEffect(() => {
    // The object identity marks one hand-over, so StrictMode's second effect run does not ask twice.
    if (!request || asked.current === request) return;
    asked.current = request;
    onRequestTaken();
    void ask(request.query);
  }, [request]);
  useEffect(() => {
    if (mode === "ask") input.current?.focus({ preventScroll: true });
  }, [mode]);
  const asking = mode === "ask";
  const pending = items.filter(item => !item.answer && !item.sources?.length).length;
  return (
    <section className="chat-panel defer-panel" data-mode={mode}
      aria-label={asking ? `${companionName}代查` : "待查清單"}>
      <div className="chat-heading">
        <div>
          {asking ? `${companionName}代查` : "待查清單"}
          <small>{asking ? "不用開瀏覽器，我幫你查" : `${items.length} 件${pending ? `，${pending} 件還沒查` : ""}`}</small>
        </div>
        <button type="button" className="defer-switch" onClick={() => onModeChange(asking ? "review" : "ask")}>
          {asking ? `清單 ${items.length}` : "代查"}
        </button>
        <button type="button" aria-label="關閉代查面板" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="messages defer-list" aria-live="polite">
        {asking && !shown && <p className="welcome">想查的事寫給我。我查完會整理重點，來源也附上，需要時再開。</p>}
        {asking && shown && (
          <article className="defer-item" aria-busy={shown.status === "pending"}>
            <p className="defer-text">{shown.query}</p>
            {shown.status === "pending" && <p className="search-pending">{companionName}正在查…</p>}
            {shown.status === "saved" && <p className="search-pending" role="status">{shown.message}</p>}
            {shown.status === "safety" && <p className="search-answer">{shown.answer}</p>}
            {shown.status === "ok" && (
              <>
                {shown.answer
                  ? <p className="search-answer"><small>{answerLabel(shown.answerBy)}</small>{shown.answer}</p>
                  : <p className="search-pending">沒有整理出簡答，可以看看下面的來源。</p>}
                <Sources sources={shown.sources ?? []} />
                {!shown.sources?.length && <p className="search-pending">沒有找到來源。</p>}
              </>
            )}
            {shown.status !== "pending" && shown.status !== "safety" && (
              <div className="defer-actions">
                <button type="button" onClick={() => openGoogle(shown.query)}>
                  <Icon name="arrow" />用 Google 開啟
                </button>
              </div>
            )}
          </article>
        )}
        {!asking && items.length === 0 && <p className="welcome">目前沒有查過或待查的事。</p>}
        {!asking && [...items].reverse().map(item => {
          const waiting = !item.answer && !item.sources?.length;
          return (
            <article className="defer-item" key={item.id} data-waiting={waiting || undefined}>
              <p className="defer-text">{item.text}</p>
              {item.answer && <p className="search-answer"><small>{answerLabel(item.answerBy)}</small>{item.answer}</p>}
              {waiting && <p className="search-pending">{retrying === item.id ? `${companionName}正在查…` : "還沒查"}</p>}
              <Sources sources={item.sources ?? []} />
              <div className="defer-actions">
                {waiting && (
                  <button type="button" disabled={retrying !== null} aria-label={`再查一次「${item.text}」`}
                    onClick={() => {
                      setRetrying(item.id);
                      void askCompanion(item.text, item.id).finally(() => setRetrying(null));
                    }}>
                    <Icon name="reset" />再查一次
                  </button>
                )}
                <button type="button" onClick={() => openGoogle(item.text)} aria-label={`用 Google 開啟「${item.text}」`}>
                  <Icon name="arrow" />Google
                </button>
                <button type="button" onClick={() => remove(item.id)} aria-label={`刪除「${item.text}」`}>
                  <Icon name="check" />完成
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {asking && (
        <form onSubmit={event => {
          event.preventDefault();
          const query = text.trim();
          if (composing.current || !query || shown?.status === "pending") return;
          setText("");
          void ask(query);
        }}>
          <label className="sr-only" htmlFor="companion-query">想查的事</label>
          <input id="companion-query" ref={input} value={text} maxLength={maxDeferredLength} autoComplete="off"
            placeholder="想查什麼？我幫你查" onChange={event => setText(event.currentTarget.value)}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; }} />
          <button type="submit" disabled={!text.trim() || shown?.status === "pending"} aria-label="交給桌寵查">
            <Icon name="arrow" style={{ transform: "rotate(-90deg)" }} />
          </button>
        </form>
      )}
    </section>
  );
}
