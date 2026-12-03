import { it, expect, vi } from "vitest";
it("persists pause and preferences immediately and clears user data", async () => {
  const memory = new Map<string, string>([["companion-planet-v1", "null"]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) || null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
  try {
    const { useWorld } = await import("../src/store");
    const { startTimer, pause, initialTimer } = await import("../src/domain");
    useWorld.getState().setTimer(startTimer(initialTimer, 25, Date.now()));
    useWorld.getState().setSilent(true);
    useWorld.getState().setCompanion("fern");
    expect(JSON.parse(memory.get("companion-planet-v1")!).companionId).toBe(
      "fern",
    );
    useWorld.getState().setCompanion("unknown" as never);
    expect(useWorld.getState().companionId).toBe("fern");
    useWorld.getState().setCompanion("water");
    expect(JSON.parse(memory.get("companion-planet-v1")!).companionId).toBe("water");
    useWorld.getState().setCompanion("sprout");
    expect(JSON.parse(memory.get("companion-planet-v1")!).companionId).toBe("sprout");
    useWorld.getState().updateTimerSettings({ focusMinutes: 1 });
    expect(JSON.parse(memory.get("companion-planet-v1")!).timerSettings.focusMinutes).toBe(1);
    expect(JSON.parse(memory.get("companion-planet-v1")!).silent).toBe(true);
    useWorld.getState().setTimer(pause(useWorld.getState().timer, Date.now()));
    expect(JSON.parse(memory.get("companion-planet-v1")!).timer.running).toBe(
      false,
    );
    useWorld.getState().clear();
    expect(memory.has("companion-planet-v1")).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("hydrates and records an expired focus exactly once across page reloads", async () => {
  const key = "companion-planet-v1";
  const memory = new Map<string, string>();
  const now = Date.now();
  memory.set(key, JSON.stringify({
    timer: { phase: "focus", running: true, deadline: now - 2000, remaining: 10_000, duration: 10_000, started: true, completed: 0 },
  }));
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => memory.get(name) ?? null,
    setItem: (name: string, value: string) => memory.set(name, value),
  });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
  try {
    for (let reload = 0; reload < 2; reload++) {
      vi.resetModules();
      const { useWorld } = await import("../src/store");
      const state = useWorld.getState();
      expect(state.timer).toMatchObject({ phase: "break", completed: 1, running: false });
      expect(state.focusRecords).toHaveLength(1);
      expect(state.advanceTimer(now)).toBeNull();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps the search record across reloads, bounded, validated and cleared with user data", async () => {
  const key = "companion-planet-v1";
  const memory = new Map<string, string>();
  memory.set(key, JSON.stringify({
    deferredQueries: [{ id: "bad" }, { id: "ok", text: "導數定義", at: 1 }],
    timerSettings: { distractionGuard: true },
  }));
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => memory.get(name) ?? null,
    setItem: (name: string, value: string) => memory.set(name, value),
    removeItem: (name: string) => memory.delete(name),
  });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
  try {
    vi.resetModules();
    let { useWorld } = await import("../src/store");
    expect(useWorld.getState().deferredQueries).toEqual([{ id: "ok", text: "導數定義", at: 1 }]);
    // The removed detection switch is dropped from old saved settings.
    expect(useWorld.getState().timerSettings).not.toHaveProperty("distractionGuard");
    expect(useWorld.getState().timerSettings).toMatchObject({ appGuard: true, allowedApps: [] });
    useWorld.getState().updateTimerSettings({ allowedApps: ["Code.exe", "code.exe", "bad", "AcroRd32.exe"] });
    expect(JSON.parse(memory.get(key)!).timerSettings.allowedApps).toEqual(["code.exe", "acrord32.exe"]);
    useWorld.getState().updateTimerSettings({ appGuard: false });
    expect(JSON.parse(memory.get(key)!).timerSettings.appGuard).toBe(false);
    expect(useWorld.getState().addDeferred("   ")).toBeNull();
    const waiting = useWorld.getState().addDeferred(`  ${"微".repeat(250)}  `)!;
    const id = useWorld.getState().recordSearch("微積分", {
      answer: "簡答",
      answerBy: "ai",
      sources: [
        { title: "教材", url: "https://example.edu/calc" },
        { title: "壞連結", url: "javascript:alert(1)" },
        ...Array.from({ length: 6 }, (_, i) => ({ title: `p${i}`, url: `https://example.org/${i}` })),
      ],
    }, waiting)!;
    expect(id).toBe(waiting);
    let stored = JSON.parse(memory.get(key)!).deferredQueries;
    expect(stored).toHaveLength(2);
    expect(stored[1]).toMatchObject({ id, text: "微積分", answer: "簡答", answerBy: "ai" });
    expect(stored[1].sources).toHaveLength(5);
    expect(stored[1].sources[0]).toEqual({ title: "教材", url: "https://example.edu/calc" });
    expect(stored[1].sources.some((s: { url: string }) => s.url.startsWith("javascript"))).toBe(false);
    const fresh = useWorld.getState().recordSearch(`  ${"微".repeat(250)}  `, { answer: null, answerBy: null, sources: [] })!;
    stored = JSON.parse(memory.get(key)!).deferredQueries;
    expect(stored.at(-1)).toEqual({ id: fresh, text: "微".repeat(200), at: expect.any(Number) });
    for (let i = 0; i < 60; i++) useWorld.getState().addDeferred(`q${i}`);
    expect(useWorld.getState().deferredQueries).toHaveLength(50);
    expect(useWorld.getState().deferredQueries.at(-1)!.text).toBe("q59");
    vi.resetModules();
    ({ useWorld } = await import("../src/store"));
    expect(useWorld.getState().deferredQueries).toHaveLength(50);
    useWorld.getState().removeDeferred(useWorld.getState().deferredQueries[0].id);
    expect(useWorld.getState().deferredQueries).toHaveLength(49);
    memory.set(key, JSON.stringify({ deferredQueries: [{ id: "x", text: "q", at: 1, answer: "a",
      sources: [{ title: "ok", url: "https://a.example" }, { url: "ftp://b.example" }] }] }));
    vi.resetModules();
    ({ useWorld } = await import("../src/store"));
    expect(useWorld.getState().deferredQueries[0].sources).toEqual([{ title: "ok", url: "https://a.example/" }]);
    useWorld.getState().clear();
    expect(useWorld.getState().deferredQueries).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});
