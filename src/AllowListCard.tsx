import { useCallback, useEffect, useState } from "react";
import { Icon } from "./Icon";
import { useWorld } from "./store";
import { appLabel, normalizeAllowedApps } from "./domain";

/**
 * The focus app allow-list in the planet's corner: allowed programs are ticked, programs that
 * are open right now follow unticked. Changes apply at once, even during focus.
 */
export function AllowListCard({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const allowed = useWorld(s => s.timerSettings.allowedApps);
  const update = useWorld(s => s.updateTimerSettings);
  const [running, setRunning] = useState<string[] | null>(null);
  const refresh = useCallback(() => {
    setRunning(null);
    void window.desktop?.openApps().then(result => setRunning(result?.apps ?? []));
  }, []);
  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);
  const toggle = (exe: string, on: boolean) => update({
    allowedApps: normalizeAllowedApps(on ? [...allowed, exe] : allowed.filter(item => item !== exe)),
  });
  const others = (running ?? []).filter(exe => !allowed.includes(exe));
  const summary = allowed.length ? `${allowed.length} 個` : "未設定";
  return (
    <section className="allow-list-card" data-open={open} aria-label="白名單">
      {open && (
        <div className="allow-list-body" id="allow-list-body">
          <div className="allow-list-heading">
            <strong>白名單</strong>
            <button type="button" onClick={refresh} aria-label="重新整理開著的程式">
              <Icon name="reset" />
            </button>
          </div>
          <p className="allow-list-hint">勾選讀書會用到的程式，專注時切到其他程式 10 秒，星雲仔會問你。</p>
          <ul className="allow-list-items">
            {allowed.map(exe => (
              <li key={exe}>
                <label>
                  <input type="checkbox" checked onChange={() => toggle(exe, false)} />
                  <span>{appLabel(exe)}</span>
                </label>
              </li>
            ))}
            {others.map(exe => (
              <li key={exe}>
                <label>
                  <input type="checkbox" checked={false} onChange={() => toggle(exe, true)} />
                  <span>{appLabel(exe)}</span>
                  <small>開著</small>
                </label>
              </li>
            ))}
            {running === null && <li className="allow-list-note">讀取中…</li>}
            {running !== null && allowed.length === 0 && others.length === 0 &&
              <li className="allow-list-note">沒有開著的程式</li>}
          </ul>
        </div>
      )}
      <button type="button" className="allow-list-toggle" aria-expanded={open} aria-controls="allow-list-body"
        onClick={onToggle}>
        <Icon name="leaf" />
        <span>白名單 · {summary}</span>
        <Icon name="arrow" style={{ transform: open ? "rotate(90deg)" : "rotate(-90deg)" }} />
      </button>
    </section>
  );
}
