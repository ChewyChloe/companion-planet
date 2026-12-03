import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { useWorld } from "./store";

/** Whether this desktop build can see the foreground program (Windows with the native reader). */
export function useAppGuardSupport() {
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    let live = true;
    void window.desktop?.openApps().then(result => { if (live) setSupported(result?.supported === true); });
    return () => { live = false; };
  }, []);
  return supported;
}

/** Settings: turns the focus app allow-list on or off. The list itself lives in the corner card. */
export function AppGuardSetting({ supported }: { supported: boolean }) {
  const enabled = useWorld(s => s.timerSettings.appGuard);
  const update = useWorld(s => s.updateTimerSettings);
  if (!supported) return null;
  return (
    <div className="app-guard" role="group" aria-label="應用白名單">
      <label className="clock-switch-row">
        <Icon name="leaf" />
        <span>應用白名單</span>
        <input className="clock-switch" type="checkbox" checked={enabled}
          onChange={event => update({ appGuard: event.currentTarget.checked })} />
      </label>
      <p className="clock-feedback">
        專注時若在白名單外的程式停留 10 秒，星雲仔會問問你並暫停計時。白名單在星球畫面右下角勾選。只在本機讀取程式名稱，不讀視窗內容、不外傳。瀏覽器只能整個放行。
      </p>
    </div>
  );
}
