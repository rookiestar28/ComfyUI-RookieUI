import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { destroyTabLifecycles } from "../../web/rookieui_sidebar_lifecycle.js";
import { buildQueuePane } from "../../web/sidebar_tabs/rookieui_queue_pane.js";

const FAILED = "Queue could not be refreshed.";

const job = (id, status, outputs = []) => ({ id, status, reusable_outputs: outputs });
const queueOf = (remaining, ...jobs) => ({ source: "host", queue_remaining: remaining, jobs });
const answer = (data) => ({ ok: true, source: "server", data });
const fallback = () => ({ ok: false, source: "fallback", data: queueOf(0) });

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const context = {
  appendTextElement(parent, tag, className, text, id) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    if (id) node.id = id;
    parent.appendChild(node);
    return node;
  },
  createList(id) {
    const list = document.createElement("ul");
    list.id = id;
    return list;
  },
  createActionButton(id, label) {
    const button = document.createElement("button");
    button.id = id;
    button.textContent = label;
    return button;
  },
  applyCrossPanePayload: () => true,
  resolveActiveClientId: (state) => state.clientId,
};

function mount(queue, fetchQueueRequest) {
  const pane = document.createElement("div");
  document.body.appendChild(pane);
  const bootstrapState = { clientId: "client-1", queue, fetchQueueRequest };
  const lifecycle = buildQueuePane(pane, bootstrapState, {}, context);
  const byId = (id) => pane.querySelector(`#${id}`);
  const rows = () => [...byId("rookieui-queue-list").children].map((row) => row.textContent);
  return {
    pane,
    bootstrapState,
    lifecycle,
    rows,
    count: () => byId("rookieui-queue-remaining").textContent,
    status: () => byId("rookieui-queue-status"),
  };
}

const tick = (milliseconds) => vi.advanceTimersByTimeAsync(milliseconds);

describe("Queue pane follows the queue", () => {
  let hidden;

  beforeEach(() => {
    vi.useFakeTimers();
    hidden = false;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete document.hidden;
    document.body.replaceChildren();
  });

  test("opening reads at once, for this client, and a good answer replaces the queue shown and held", async () => {
    const next = queueOf(1, job("new-job", "pending"));
    const read = vi.fn(async () => answer(next));
    const view = mount(queueOf(0), read);
    expect(read).not.toHaveBeenCalled();

    view.lifecycle.onActivate();
    await tick(0);

    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("client-1");
    expect(view.count()).toBe("Queue remaining: 1");
    expect(view.rows()).toEqual(["pending new-job"]);
    expect(view.bootstrapState.queue).toEqual(next);
  });

  test("reads do not overlap, and the next one is timed from the end of the last", async () => {
    const first = deferred();
    const read = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(answer(queueOf(0)));
    const view = mount(queueOf(0), read);

    view.lifecycle.onActivate();
    await tick(10_000);
    expect(read).toHaveBeenCalledTimes(1);

    first.resolve(answer(queueOf(0)));
    await tick(1_999);
    expect(read).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(read).toHaveBeenCalledTimes(2);
  });

  test("a hidden page reads nothing and reads again once it is shown", async () => {
    const read = vi.fn(async () => answer(queueOf(0)));
    const view = mount(queueOf(0), read);
    hidden = true;

    view.lifecycle.onActivate();
    await tick(10_000);
    expect(read).not.toHaveBeenCalled();

    hidden = false;
    await tick(2_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  test("an unchanged answer draws nothing", async () => {
    const queue = queueOf(1, job("a", "in_progress"));
    const view = mount(queue, async () => answer(structuredClone(queue)));
    const row = view.pane.querySelector("#rookieui-queue-list > li");

    view.lifecycle.onActivate();
    await tick(6_000);

    expect(view.pane.querySelector("#rookieui-queue-list > li")).toBe(row);
  });

  test("the focus stays on its key when the list is drawn again", async () => {
    const done = job("done-job", "completed", ["a.png"]);
    const view = mount(queueOf(0, done), async () => answer(queueOf(1, job("newer", "pending"), done)));
    view.pane.querySelector("#rookieui-reuse-inpaint-0").focus();

    view.lifecycle.onActivate();
    await tick(0);

    const focused = document.activeElement;
    expect(focused.textContent).toBe("Use as Inpaint");
    expect(focused.closest("li").textContent).toContain("done-job");
  });

  test("after onDeactivate no read starts and a late answer changes nothing", async () => {
    const late = deferred();
    const read = vi.fn().mockReturnValue(late.promise);
    const view = mount(queueOf(0), read);

    view.lifecycle.onActivate();
    view.lifecycle.onDeactivate();
    late.resolve(answer(queueOf(5, job("late", "pending"))));
    await tick(10_000);

    expect(read).toHaveBeenCalledTimes(1);
    expect(view.count()).toBe("Queue remaining: 0");
    expect(view.bootstrapState.queue).toEqual(queueOf(0));
  });

  test("a destroyed shell stops the reads of the open tab", async () => {
    const read = vi.fn(async () => answer(queueOf(0)));
    const view = mount(queueOf(0), read);
    view.lifecycle.onActivate();
    await tick(2_000);
    const before = read.mock.calls.length;

    destroyTabLifecycles([view.lifecycle], 0);
    await tick(10_000);

    expect(read).toHaveBeenCalledTimes(before);
  });

  test("opening the tab again keeps a single read loop", async () => {
    const read = vi.fn(async () => answer(queueOf(0)));
    const view = mount(queueOf(0), read);
    view.lifecycle.onActivate();
    view.lifecycle.onActivate();
    await tick(0);
    const opened = read.mock.calls.length;

    await tick(2_000);

    expect(read).toHaveBeenCalledTimes(opened + 1);
  });

  test("a failed read keeps the list, says so once, and the next good one removes that sentence only", async () => {
    const queue = queueOf(1, job("kept", "in_progress"));
    const read = vi
      .fn()
      .mockResolvedValueOnce(fallback())
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(answer(queue));
    const view = mount(queue, read);

    view.lifecycle.onActivate();
    await tick(0);
    expect(view.status().textContent).toBe(FAILED);
    expect(view.rows()).toEqual(["in_progress kept"]);
    expect(view.count()).toBe("Queue remaining: 1");

    view.status().textContent = "Applied a.png to img2img";
    await tick(2_000);
    expect(view.status().textContent).toBe("Applied a.png to img2img");

    await tick(2_000);
    expect(view.status().textContent).toBe("Applied a.png to img2img");
  });

  test("the failure sentence goes with the next good answer", async () => {
    const read = vi.fn().mockResolvedValueOnce(fallback()).mockResolvedValue(answer(queueOf(0)));
    const view = mount(queueOf(0), read);

    view.lifecycle.onActivate();
    await tick(0);
    expect(view.status().textContent).toBe(FAILED);

    await tick(2_000);
    expect(view.status().textContent).toBe("");
  });

  test("without a read binding the pane stays as it was drawn", () => {
    const view = mount(queueOf(2, job("a", "pending")), undefined);

    expect(view.lifecycle).toBeUndefined();
    expect(view.count()).toBe("Queue remaining: 2");
    expect(view.rows()).toEqual(["pending a"]);
  });
});
