import getWindowOptions from "../electron/window-options.cjs";
import { test, expect, _electron as electron } from "@playwright/test";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
test("desktop shares state, transparent topmost pet switches back and quits", async ({
  playwright,
}, testInfo) => {
  void playwright;
  test.setTimeout(250000);
  test.skip(
    testInfo.project.name === "mobile",
    "Electron has its own native window size",
  );
  const app = await electron.launch({
    args: [
      "--no-sandbox",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      path.resolve("electron/main.cjs"),
    ],
    env: {
      ...process.env,
      COMPANION_NO_TRAY: "1",
      XDG_CONFIG_HOME: mkdtempSync(path.join(tmpdir(), "companion-electron-")),
    },
  });
  const child = app.process();
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(850, 650));
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await expect(page.getByRole("heading")).toBeVisible();
    await expect(page.locator("canvas")).toHaveAttribute("data-frames", /\d+/, { timeout: 85000 });
    await page.getByRole("button", { name: "開始專注", exact: false }).click();
    // The companion looks things up; without a search key the question is kept for later.
    await page.getByRole("button", { name: "桌寵代查" }).click();
    const panel = page.getByRole("region", { name: "星雲仔代查" });
    await expect(panel).toBeVisible();
    await panel.getByRole("textbox", { name: "想查的事" }).fill("導數的定義");
    await panel.getByRole("button", { name: "交給桌寵查" }).click();
    await expect(panel.getByText("還沒設定搜尋金鑰")).toBeVisible();
    expect(await page.evaluate(() =>
      JSON.parse(localStorage.getItem("companion-planet-v1")!).deferredQueries.map((q: { text: string }) => q.text),
    )).toEqual(["導數的定義"]);
    // Sources open in the user's browser from any mode, and only web addresses are accepted.
    await app.evaluate(({ shell }) => {
      (globalThis as any).opened = [];
      shell.openExternal = async (url: string) => { (globalThis as any).opened.push(url); };
    });
    await page.evaluate(() => {
      window.desktop!.openExternal("javascript:alert(1)");
      window.desktop!.openExternal("file:///etc/passwd");
      window.desktop!.openExternal("https://example.org/a");
    });
    await panel.getByRole("button", { name: "用 Google 開啟" }).click();
    await expect.poll(() => app.evaluate(() => (globalThis as any).opened)).toEqual([
      "https://example.org/a",
      "https://www.google.com/search?q=%E5%B0%8E%E6%95%B8%E7%9A%84%E5%AE%9A%E7%BE%A9",
    ]);
    expect(await page.evaluate(() => window.desktop!.searchKey("status"))).toMatchObject({ configured: false, managed: "app" });
    await panel.getByRole("button", { name: "關閉代查面板" }).click();
    await expect(panel).toHaveCount(0);
    await page.evaluate(() => window.desktop!.setMode("pet"));
    await expect(page.locator("main")).toHaveClass("app pet native-pet");
    const config = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return {
        top: win.isAlwaysOnTop(),
        bounds: win.getBounds(),
        background: win.getBackgroundColor(),
      };
    });
    await expect(page.getByRole("region", { name: "星球鐘", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "桌寵代查" })).toBeVisible();
    await page.getByRole("button", { name: "暫停星球鐘", exact: true }).click();
    await page.getByRole("button", { name: "返回星球" }).click();
    const seconds = page.getByRole("textbox", { name: "秒鐘", exact: true });
    await expect(seconds).toBeVisible();
    await seconds.fill("35");
    await seconds.press("Enter");
    await expect(seconds).toHaveValue("35");
    await page.getByRole("button", { name: "星球鐘設定與紀錄" }).click();
    await expect(page.getByRole("region", { name: "計時設定與紀錄" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "分心偵測" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "搜尋金鑰" })).toContainText("未設定");
    await page.getByRole("button", { name: "查看" }).click();
    const list = page.getByRole("region", { name: "待查清單" });
    await expect(list.getByText("導數的定義")).toBeVisible();
    await expect(list.getByRole("button", { name: "再查一次「導數的定義」" })).toBeVisible();
    await list.getByRole("button", { name: "關閉代查面板" }).click();
    await page.getByRole("button", { name: "星球鐘設定與紀錄" }).click();
    await expect(page.getByRole("region", { name: "計時設定與紀錄" })).toBeVisible();
    await page.getByRole("button", { name: "星球鐘設定與紀錄" }).click();
    await page.getByRole("button", { name: "繼續專注" }).click();
    await page.getByRole("button", { name: "召喚桌寵" }).click();
    await expect(page.locator("main")).toHaveClass("app pet native-pet");
    expect(config.top).toBe(true);
    expect(config.bounds.width).toBe(320);
    const options = getWindowOptions("preload");
    expect(options.transparent).toBe(true);
    expect(options.backgroundColor).toBe("#00000000");
    expect(await page.evaluate(() => typeof (window as any).require)).toBe(
      "undefined",
    );
    await expect(page.locator("canvas")).toHaveAttribute("data-frames", /\d+/, { timeout: 85000 });
    // Exercise the real preload IPC and native window with a controlled OS cursor.
    // Pointer capture itself is exercised by the browser/touch suites.
    await app.evaluate(({ screen }) => {
      (globalThis as any).originalCursor = screen.getCursorScreenPoint;
      screen.getCursorScreenPoint = () => ({ x: 600, y: 400 });
    });
    await page.evaluate(() => window.desktop!.beginGrab());
    await app.evaluate(({ screen }) => {
      screen.getCursorScreenPoint = () => ({ x: 650, y: 430 });
    });
    await page.evaluate(() => window.desktop!.moveGrab());
    await expect
      .poll(() =>
        app.evaluate(
          ({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()[0].getPosition()[0],
        ),
      )
      .toBe(config.bounds.x + 50);
    await page.evaluate(() => window.desktop!.endGrab());
    await app.evaluate(({ screen }) => {
      screen.getCursorScreenPoint = (globalThis as any).originalCursor;
      delete (globalThis as any).originalCursor;
    });
    await page.getByRole("button", { name: "更換角色", exact: true }).click();
    const next = page.getByRole("button", { name: "下一個角色" });
    await next.click();
    await next.click();
    await expect(page.getByRole("heading", { name: "小星草" })).toBeVisible();
    await expect(page.getByRole("button", { name: "選擇小星草" })).toBeEnabled();
    await next.click();
    await expect(page.getByRole("button", { name: "選擇菇菇獸" })).toBeEnabled();
    await next.click();
    await expect(page.getByRole("button", { name: "選擇極光仔" })).toBeEnabled();
    await page.getByRole("button", { name: "關閉角色選擇" }).click();
    await expect(page.locator("canvas")).toHaveAttribute(
      "data-companion",
      "nebula",
    );
    const frames = await page.locator("canvas").getAttribute("data-frames");
    await expect(page.locator("canvas")).not.toHaveAttribute(
      "data-frames",
      frames!,
    );
    await expect(page.locator("main")).toHaveAttribute("data-phase", "focus");
    await page.screenshot({
      path: "artifacts/desktop-pet.png",
      omitBackground: true,
    });
    await page.getByRole("button", { name: "隱藏桌寵" }).click();
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window.restore();
      window.show();
    });
    await page.getByRole("button", { name: "返回星球" }).click();
    await expect(page.getByRole("heading")).toBeVisible();
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
      ),
    ).toBe(false);
    expect(errors).toEqual([]);
    await page.evaluate(() => window.desktop!.setMode("pet"));
    const exitButton = page.getByRole("button", { name: "退出應用程式" });
    await expect(exitButton).toBeVisible();
    // Activate the renderer control without waiting for a mouse-up on a closing window.
    await exitButton.evaluate((button: HTMLButtonElement) => button.click()).catch(error => {
      if (!page.isClosed()) throw error;
    });
    await expect.poll(() => child.exitCode, { timeout: 15000 }).toBe(0);
  } finally {
    if (child.exitCode === null && child.signalCode === null) await app.close();
  }
});
