import { Icon } from "./Icon";
import { appLabel } from "./domain";

/** Shown after focus wandered off the allow-list: the timer stays paused until the user answers. */
export function GuardPrompt({ exe, companionName, onResume, onBreak, onAllow }: {
  exe: string;
  companionName: string;
  onResume: () => void;
  onBreak: () => void;
  onAllow: () => void;
}) {
  const name = appLabel(exe) || "其他程式";
  return (
    <section className="guard-prompt" role="alertdialog" aria-label={`${companionName}在問你`}
      aria-describedby="guard-prompt-text">
      <p id="guard-prompt-text">計時先暫停了。剛剛跑去 <strong>{name}</strong>，是要休息一下嗎？</p>
      <div className="guard-actions">
        <button type="button" onClick={onResume}><Icon name="play" />繼續專注</button>
        <button type="button" onClick={onBreak}><Icon name="moon" />休息一下</button>
        {exe && <button type="button" onClick={onAllow}><Icon name="plus" />把 {name} 加入白名單</button>}
      </div>
    </section>
  );
}
