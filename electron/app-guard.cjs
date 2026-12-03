// Focus app allow-list: notices when the user stays in a program that is not on the list.
// Pure logic so it can be tested without Windows; `read` supplies the foreground program.

// Windows shell surfaces the user passes through without leaving their work.
const systemApps = new Set([
  "explorer.exe", "startmenuexperiencehost.exe", "searchhost.exe", "searchapp.exe",
  "shellexperiencehost.exe", "textinputhost.exe", "lockapp.exe", "applicationframehost.exe",
  "consent.exe",
]);
const appName = /^[\w .()+-]{1,80}\.exe$/i;
const maxAllowedApps = 50;

function normalizeAllowed(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((item) => typeof item === "string" && appName.test(item.trim()))
    .map((item) => item.trim().toLowerCase()))].slice(0, maxAllowedApps);
}

function createAppGuard({ read, onOffList, graceMs = 10_000, interval = 1000, ownPid = process.pid,
  ownExe = "", now = Date.now }) {
  let timer = null;
  let allowed = new Set();
  let away = null; // { exe, since }
  const passes = (current) => !current || !current.exe || current.pid === ownPid ||
    current.exe === ownExe || systemApps.has(current.exe) || allowed.has(current.exe);
  const guard = {
    setAllowed(list) {
      allowed = new Set(normalizeAllowed(list));
    },
    arm() {
      if (timer || !read) return;
      away = null;
      timer = setInterval(guard.poll, interval);
      timer.unref?.();
    },
    disarm() {
      if (timer) clearInterval(timer);
      timer = null;
      away = null;
    },
    get armed() {
      return timer !== null;
    },
    poll() {
      let current = null;
      try {
        current = read();
      } catch {
        current = null;
      }
      if (passes(current)) {
        away = null;
        return;
      }
      const at = now();
      // Time off the list adds up across programs; the latest one is named.
      if (!away) {
        away = { exe: current.exe, since: at };
        return;
      }
      away.exe = current.exe;
      if (at - away.since < graceMs) return;
      const exe = away.exe;
      // One question per absence: the renderer arms again when focus resumes.
      guard.disarm();
      onOffList({ exe });
    },
  };
  return guard;
}

module.exports = { createAppGuard, normalizeAllowed, systemApps, appName, maxAllowedApps };
