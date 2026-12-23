import { createIcon } from "../rookieui_icons_deps.js";

// Counted from the end of one read to the start of the next, so that reads never overlap.
const QUEUE_READ_PAUSE_MS = 2000;
const QUEUE_READ_FAILED = "Queue could not be refreshed.";

export function buildQueuePane(parent, bootstrapState, formRegistry, context) {
  const {
    appendTextElement,
    createList,
    createActionButton,
    applyCrossPanePayload,
    resolveActiveClientId,
  } = context;  const section = document.createElement("section");
  section.className = "rookieui-shell__section";
  parent.appendChild(section);

  // The title, and at its right end how many jobs remain.
  const head = document.createElement("div");
  head.className = "rookieui-shell__queue-head";
  section.appendChild(head);
  appendTextElement(head, "h3", "rookieui-shell__section-title", "Queue and History");
  const remainingNode = appendTextElement(
    head,
    "p",
    "rookieui-shell__status",
    "",
    "rookieui-queue-remaining",
  );

  const list = createList("rookieui-queue-list");
  section.appendChild(list);

  const statusNode = appendTextElement(
    section,
    "p",
    "rookieui-shell__status",
    "",
    "rookieui-queue-status",
  );

  const drawJobs = (jobs) => {
    list.replaceChildren();
    if (!jobs.length) {
      const item = document.createElement("li");
      item.className = "rookieui-shell__list-item";
      item.textContent = "No queue or history items available.";
      list.appendChild(item);
      return;
    }

    jobs.forEach((job, index) => {
      const item = document.createElement("li");
      item.className = "rookieui-shell__list-item";
      item.dataset.jobId = job.id;
      list.appendChild(item);
      // The status chip in its column, then the id. The space keeps them apart when read or copied.
      const stateCell = document.createElement("span");
      stateCell.className = "rookieui-shell__queue-state";
      appendTextElement(stateCell, "span", "rookieui-shell__chip", job.status).dataset.status = job.status;
      item.append(stateCell, " ");
      appendTextElement(item, "span", "rookieui-shell__queue-id", job.id);

      if (!job.reusable_outputs?.length) {
        return;
      }

      const actions = document.createElement("div");
      actions.className = "rookieui-shell__actions";
      item.appendChild(actions);

      const img2imgButton = createActionButton(`rookieui-reuse-img2img-${index}`, "Use as Img2Img");
      img2imgButton.prepend(createIcon("image"));
      img2imgButton.dataset.reuse = "img2img";
      img2imgButton.addEventListener("click", () => {
        const applied = applyCrossPanePayload(
          formRegistry,
          "img2img",
          {
            image_asset: job.reusable_outputs[0],
            mode: "img2img",
            mask_asset: "",
          },
          { activate: false },
        );
        statusNode.textContent = applied
          ? `Applied ${job.reusable_outputs[0]} to img2img`
          : "Img2Img form is unavailable.";
      });
      actions.appendChild(img2imgButton);

      const inpaintButton = createActionButton(`rookieui-reuse-inpaint-${index}`, "Use as Inpaint");
      inpaintButton.prepend(createIcon("brush"));
      inpaintButton.dataset.reuse = "inpaint";
      inpaintButton.addEventListener("click", () => {
        const applied = applyCrossPanePayload(
          formRegistry,
          "img2img",
          {
            image_asset: job.reusable_outputs[0],
            mode: "inpaint",
          },
          { activate: false },
        );
        statusNode.textContent = applied
          ? `Applied ${job.reusable_outputs[0]} to inpaint`
          : "Img2Img form is unavailable.";
      });
      actions.appendChild(inpaintButton);
    });
  };

  const contentOf = (queue) => JSON.stringify([queue?.queue_remaining ?? 0, queue?.jobs ?? []]);
  let shown = null;
  // Draws only what differs from the shown queue: a redraw takes the focus from a key, so it goes back to the
  // same key of the same job when that row is still there.
  const show = (queue) => {
    const content = contentOf(queue);
    if (content === shown) return;
    shown = content;
    const focused = list.ownerDocument.activeElement;
    const key = list.contains(focused) ? [focused.closest("li")?.dataset.jobId, focused.dataset.reuse] : null;
    remainingNode.textContent = `Queue remaining: ${queue?.queue_remaining ?? 0}`;
    drawJobs(queue?.jobs ?? []);
    if (!key) return;
    const row = [...list.children].find((item) => item.dataset.jobId === key[0]);
    row?.querySelector(`[data-reuse="${key[1]}"]`)?.focus({ preventScroll: true });
  };
  show(bootstrapState.queue);

  if (typeof bootstrapState.fetchQueueRequest !== "function") {
    return undefined;
  }

  // IMPORTANT: every start and stop moves `turn` on. A read that is still under way then belongs to an old turn and
  // may neither draw nor set the next timer; without that, leaving the tab keeps a loop that reads for ever.
  let turn = 0;
  let timer = 0;
  const stop = () => {
    turn += 1;
    clearTimeout(timer);
  };
  let failing = false;
  const read = async (own) => {
    if (!document.hidden) {
      let result = null;
      try {
        result = await bootstrapState.fetchQueueRequest(resolveActiveClientId(bootstrapState));
      } catch (_error) {
        // Counted as a failed read below.
      }
      if (own !== turn) return;
      if (result?.ok && Array.isArray(result.data?.jobs)) {
        failing = false;
        bootstrapState.queue = result.data;
        show(result.data);
        if (statusNode.textContent === QUEUE_READ_FAILED) statusNode.textContent = "";
      } else if (!failing) {
        failing = true;
        statusNode.textContent = QUEUE_READ_FAILED;
      }
    }
    timer = setTimeout(() => read(own), QUEUE_READ_PAUSE_MS);
  };

  return {
    onActivate: () => {
      stop();
      read(turn);
    },
    onDeactivate: stop,
  };
}
