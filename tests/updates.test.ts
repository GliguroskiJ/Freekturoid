import { describe, expect, test } from "vitest";
import { changeList, msUntilHour, notesLines, shouldPrompt } from "../src/lib/updates";

describe("aktualizace", () => {
  test("změny z poznámek k verzi", () => {
    expect(notesLines("- Jedna\n* **Dvě**\ntext\n")).toEqual(["Jedna", "Dvě"]);
    expect(notesLines("### cs\n- Česky\n### en\n- English\n")).toEqual(["Česky"]);
    expect(notesLines("")).toEqual([]);
  });
  test("verze bez odrážek se vynechají", () => {
    const info = { version: "0.3.0", currentVersion: "0.1.0", size: 1, blocker: null, pageUrl: "", releases: [{ version: "0.3.0", body: "- A" }, { version: "0.2.0", body: "nic" }] };
    expect(changeList(info)).toEqual([{ version: "0.3.0", lines: ["A"] }]);
  });
  test("denní kontrola ve 12:00", () => {
    expect(msUntilHour(new Date(2026, 0, 5, 11, 0, 0), 12)).toBe(3600e3);
    expect(msUntilHour(new Date(2026, 0, 5, 12, 0, 0), 12)).toBe(24 * 3600e3);
    expect(msUntilHour(new Date(2026, 0, 5, 13, 0, 0), 12)).toBe(23 * 3600e3);
  });
  test("kdy se nabídka ukáže", () => {
    const none = { version: null, at: 0 };
    expect(shouldPrompt("start", "0.2.0", "", none, 0)).toBe(true);
    expect(shouldPrompt("start", "0.2.0", "0.2.0", none, 0)).toBe(false);
    expect(shouldPrompt("manual", "0.2.0", "0.2.0", none, 0)).toBe(true);
    expect(shouldPrompt("daily", "0.3.0", "0.2.0", none, 0)).toBe(true);
    const shown = { version: "0.2.0", at: 1000 };
    expect(shouldPrompt("resume", "0.2.0", "", shown, 1000 + 3600e3)).toBe(false);
    expect(shouldPrompt("resume", "0.2.0", "", shown, 1000 + 5 * 3600e3)).toBe(true);
  });
});
