import { describe, expect, test } from "vitest";

import { describeExtrasStatus } from "../../web/sidebar_tabs/rookieui_extras_pane.js";

// The sentences submitExtras writes, and what the status view draws for them.
describe("Extras status table", () => {
  const done = (count, ...notes) => [`Generated ${count} extras output(s)`, ...notes].join(" | ");

  test("idle and running", () => {
    expect(describeExtrasStatus("Idle")).toEqual({ chip: "Idle", tone: "idle", notes: [] });
    expect(describeExtrasStatus("Running Extras...")).toEqual({ chip: "Running", tone: "info", notes: [] });
  });

  test("a run without notes, and one whose face restoration worked, are Completed", () => {
    expect(describeExtrasStatus(done(1))).toEqual({ chip: "Completed", tone: "ok", notes: [] });
    expect(describeExtrasStatus(done(1, "gfpgan: applied"))).toEqual({
      chip: "Completed",
      tone: "ok",
      notes: ["gfpgan: applied"],
    });
  });

  test("any other note makes it a warning", () => {
    expect(describeExtrasStatus(done(1, "gfpgan: applied", "gfpgan: unavailable"))).toEqual({
      chip: "Completed",
      tone: "warn",
      notes: ["gfpgan: applied", "gfpgan: unavailable"],
    });
  });

  test("a batch keeps its count as the first note", () => {
    expect(describeExtrasStatus(done(3))).toEqual({
      chip: "Completed",
      tone: "ok",
      notes: ["Generated 3 extras output(s)"],
    });
  });

  test("a failed request, and a sentence that is no run status", () => {
    expect(describeExtrasStatus("Request failed: error")).toEqual({
      chip: "Request failed",
      tone: "danger",
      notes: ["error"],
    });
    expect(describeExtrasStatus("Opened queue history")).toEqual({ chip: "", text: "Opened queue history" });
  });
});
