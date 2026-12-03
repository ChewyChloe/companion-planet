import { useEffect, useState } from "react";
import { Icon } from "./Icon";

type Status = { configured: boolean; managed: "app" | "env" };

/**
 * Desktop only: the Tavily key for companion search. The key goes to the main process,
 * which encrypts it with the OS keychain; this view only ever learns whether one is set.
 */
export function SearchKeySetting() {
  const [status, setStatus] = useState<Status | null>(null);
  const [value, setValue] = useState("");
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    let live = true;
    void window.desktop?.searchKey("status").then(result => { if (live && result) setStatus(result); });
    return () => { live = false; };
  }, []);
  if (!window.desktop || !status) return null;
  const apply = async (action: "save" | "clear") => {
    const result = await window.desktop?.searchKey(action, action === "save" ? value.trim() : undefined);
    if (!result) return;
    setStatus(result);
    setValue("");
    setFeedback(action === "clear" ? "已清除搜尋金鑰"
      : result.saved ? "已加密儲存在這台電腦" : "無法儲存：金鑰格式不對，或系統不支援加密儲存");
  };
  return (
    <div className="search-key" role="group" aria-label="搜尋金鑰">
      <div className="search-key-heading">
        <Icon name="search" />
        <span>搜尋金鑰（Tavily）</span>
        <small>{status.managed === "env" ? "開發模式：使用 .env" : status.configured ? "已設定" : "未設定"}</small>
      </div>
      {status.managed === "app" && (
        <>
          <form onSubmit={event => { event.preventDefault(); if (value.trim()) void apply("save"); }}>
            <label className="sr-only" htmlFor="search-key-input">Tavily API 金鑰</label>
            <input id="search-key-input" type="password" value={value} maxLength={200} autoComplete="off"
              spellCheck={false} placeholder={status.configured ? "輸入新金鑰以更換" : "tvly-…"}
              onChange={event => setValue(event.currentTarget.value)} />
            <button type="submit" className="clock-pill" disabled={!value.trim()}>儲存</button>
            {status.configured && <button type="button" className="clock-pill" onClick={() => void apply("clear")}>清除</button>}
          </form>
          <p className="clock-feedback">到 tavily.com 免費申請（每月 1,000 次）。金鑰只存在這台電腦，查詢內容會送到 Tavily。</p>
        </>
      )}
      {feedback && <p className="clock-feedback" aria-live="polite">{feedback}</p>}
    </div>
  );
}
