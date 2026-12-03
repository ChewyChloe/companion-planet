import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppGuard, normalizeAllowed } from "../electron/app-guard.cjs";

type Read = { exe: string; pid: number } | null;

describe("app allow-list guard", () => {
  let current: Read;
  let hits: string[];
  const start = (allowed: string[] = ["code.exe"]) => {
    const guard = createAppGuard({
      read: () => current,
      onOffList: ({ exe }: { exe: string }) => hits.push(exe),
      ownPid: 42,
      ownExe: "同頻星球 companion planet.exe",
    });
    guard.setAllowed(allowed);
    guard.arm();
    return guard;
  };
  const wait = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);

  beforeEach(() => {
    vi.useFakeTimers();
    current = { exe: "code.exe", pid: 1 };
    hits = [];
  });
  afterEach(() => vi.useRealTimers());

  it("asks once after 10 continuous seconds off the list, then stays quiet until armed again", () => {
    const guard = start();
    current = { exe: "game.exe", pid: 7 };
    wait(10);
    expect(hits).toEqual([]);
    wait(1);
    expect(hits).toEqual(["game.exe"]);
    expect(guard.armed).toBe(false);
    wait(30);
    expect(hits).toHaveLength(1);
    guard.arm();
    wait(12);
    expect(hits).toHaveLength(2);
    guard.disarm();
  });

  it("adds up time across off-list programs and names the latest", () => {
    const guard = start();
    current = { exe: "game.exe", pid: 7 };
    wait(6);
    current = { exe: "chat.exe", pid: 8 };
    wait(6);
    expect(hits).toEqual(["chat.exe"]);
    guard.disarm();
  });

  it("returning to an allowed program before 10 seconds resets the count", () => {
    const guard = start();
    current = { exe: "game.exe", pid: 7 };
    wait(8);
    current = { exe: "code.exe", pid: 1 };
    wait(2);
    current = { exe: "game.exe", pid: 7 };
    wait(8);
    expect(hits).toEqual([]);
    guard.disarm();
  });

  it.each<[string, Read]>([
    ["no foreground window (UAC, lock screen)", null],
    ["an unreadable process (elevated or protected)", { exe: "", pid: 9 }],
    ["File Explorer, desktop and taskbar", { exe: "explorer.exe", pid: 3 }],
    ["the Start menu", { exe: "startmenuexperiencehost.exe", pid: 4 }],
    ["the IME candidate window", { exe: "textinputhost.exe", pid: 5 }],
    ["this app by pid", { exe: "electron.exe", pid: 42 }],
    ["this app by name", { exe: "同頻星球 companion planet.exe", pid: 6 }],
  ])("never asks for %s", (_name, value) => {
    const guard = start();
    current = value;
    wait(60);
    expect(hits).toEqual([]);
    guard.disarm();
  });

  it("treats a read failure as passing", () => {
    const guard = createAppGuard({ read: () => { throw new Error("boom"); }, onOffList: () => hits.push("x") });
    guard.setAllowed(["code.exe"]);
    guard.arm();
    wait(60);
    expect(hits).toEqual([]);
    guard.disarm();
  });

  it("matches the list case-insensitively", () => {
    const guard = start(["Code.EXE"]);
    current = { exe: "code.exe", pid: 1 };
    wait(30);
    expect(hits).toEqual([]);
    guard.disarm();
  });

  it("does nothing without a reader (not Windows)", () => {
    const guard = createAppGuard({ read: undefined, onOffList: () => hits.push("x") });
    guard.arm();
    expect(guard.armed).toBe(false);
  });

  it("normalizes the list: lower case, unique, .exe names only, at most 50", () => {
    expect(normalizeAllowed(["Code.exe", "code.EXE", "../evil", "notes.txt", 5, " AcroRd32.exe "]))
      .toEqual(["code.exe", "acrord32.exe"]);
    expect(normalizeAllowed(Array.from({ length: 60 }, (_, i) => `a${i}.exe`))).toHaveLength(50);
    expect(normalizeAllowed("code.exe")).toEqual([]);
  });
});
