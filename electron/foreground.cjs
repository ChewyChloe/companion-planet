// Reads which program owns the foreground window (Windows only), for the focus app allow-list.
// Only executable file names are read: window titles and contents are never read.
const path = require("node:path");

const exeName = (fullPath) => path.win32.basename(fullPath || "").toLowerCase();
const isNull = (pointer) => pointer === null || pointer === undefined || pointer === 0 || pointer === 0n;

/** @returns {{ readForeground: () => ({exe: string, pid: number} | null), listOpenApps: () => string[] } | null} */
function createForegroundReader(platform = process.platform) {
  if (platform !== "win32") return null;
  try {
    const koffi = require("koffi");
    const user32 = koffi.load("user32.dll");
    const kernel32 = koffi.load("kernel32.dll");
    const dwmapi = koffi.load("dwmapi.dll");
    // Registered by name: the EnumWindows signatures below refer to "EnumProc *".
    koffi.proto("bool __stdcall EnumProc(void *hwnd, intptr_t lParam)");
    const GetForegroundWindow = user32.func("void * __stdcall GetForegroundWindow()");
    const GetWindowThreadProcessId = user32.func("uint32_t __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *lpdwProcessId)");
    const EnumChildWindows = user32.func("bool __stdcall EnumChildWindows(void *hWndParent, EnumProc *lpEnumFunc, intptr_t lParam)");
    const EnumWindows = user32.func("bool __stdcall EnumWindows(EnumProc *lpEnumFunc, intptr_t lParam)");
    const GetClassNameW = user32.func("int __stdcall GetClassNameW(void *hWnd, _Out_ uint8_t *lpClassName, int nMaxCount)");
    const IsWindowVisible = user32.func("bool __stdcall IsWindowVisible(void *hWnd)");
    const GetWindow = user32.func("void * __stdcall GetWindow(void *hWnd, uint32_t uCmd)");
    const GetWindowLongPtrW = user32.func("intptr_t __stdcall GetWindowLongPtrW(void *hWnd, int nIndex)");
    const GetWindowTextLengthW = user32.func("int __stdcall GetWindowTextLengthW(void *hWnd)");
    const DwmGetWindowAttribute = dwmapi.func("long __stdcall DwmGetWindowAttribute(void *hwnd, uint32_t dwAttribute, _Out_ uint32_t *pvAttribute, uint32_t cbAttribute)");
    const OpenProcess = kernel32.func("void * __stdcall OpenProcess(uint32_t dwDesiredAccess, int bInheritHandle, uint32_t dwProcessId)");
    const QueryFullProcessImageNameW = kernel32.func("int __stdcall QueryFullProcessImageNameW(void *hProcess, uint32_t dwFlags, _Out_ uint8_t *lpExeName, _Inout_ uint32_t *lpdwSize)");
    const CloseHandle = kernel32.func("int __stdcall CloseHandle(void *hObject)");
    const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    const GW_OWNER = 4;
    const GWL_EXSTYLE = -20;
    const WS_EX_TOOLWINDOW = 0x80;
    const DWMWA_CLOAKED = 14;

    const pidOf = (hwnd) => {
      const pid = [0];
      GetWindowThreadProcessId(hwnd, pid);
      return pid[0];
    };
    // Empty when the process cannot be opened (elevated or protected): the caller lets it pass.
    const exeOf = (pid) => {
      const handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
      if (isNull(handle)) return "";
      try {
        const name = Buffer.alloc(1040);
        const size = [520];
        return QueryFullProcessImageNameW(handle, 0, name, size) ? exeName(name.toString("utf16le", 0, size[0] * 2)) : "";
      } finally {
        CloseHandle(handle);
      }
    };
    const className = (hwnd) => {
      const buffer = Buffer.alloc(512);
      const length = GetClassNameW(hwnd, buffer, 256);
      return buffer.toString("utf16le", 0, Math.max(0, length) * 2);
    };
    // Store apps run inside ApplicationFrameHost.exe; the app's own process owns the CoreWindow child.
    const storeAppPid = (frame, framePid) => {
      let found = 0;
      EnumChildWindows(frame, (child) => {
        const pid = pidOf(child);
        if (pid !== framePid && className(child) === "Windows.UI.Core.CoreWindow") {
          found = pid;
          return false;
        }
        return true;
      }, 0);
      return found;
    };

    return {
      readForeground() {
        const hwnd = GetForegroundWindow();
        // NULL while another desktop (UAC prompt, lock screen) is active or activation is changing.
        if (isNull(hwnd)) return null;
        let pid = pidOf(hwnd);
        let exe = exeOf(pid);
        if (exe === "applicationframehost.exe") {
          const appPid = storeAppPid(hwnd, pid);
          if (appPid) {
            pid = appPid;
            exe = exeOf(pid);
          }
        }
        return { exe, pid };
      },
      listOpenApps() {
        const apps = new Set();
        EnumWindows((hwnd) => {
          if (!IsWindowVisible(hwnd) || !isNull(GetWindow(hwnd, GW_OWNER))) return true;
          if (Number(GetWindowLongPtrW(hwnd, GWL_EXSTYLE)) & WS_EX_TOOLWINDOW) return true;
          // Only the title's length: suspended store apps and helper windows have none.
          if (GetWindowTextLengthW(hwnd) <= 0) return true;
          const cloaked = [0];
          if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, cloaked, 4) === 0 && cloaked[0] !== 0) return true;
          let pid = pidOf(hwnd);
          let exe = exeOf(pid);
          if (exe === "applicationframehost.exe") {
            pid = storeAppPid(hwnd, pid);
            exe = pid ? exeOf(pid) : "";
          }
          if (exe) apps.add(exe);
          return true;
        }, 0);
        return [...apps].sort();
      },
    };
  } catch (error) {
    console.warn("App allow-list unavailable:", error.message);
    return null;
  }
}

module.exports = { createForegroundReader, exeName };
