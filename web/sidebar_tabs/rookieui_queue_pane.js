import { createIcon } from "../rookieui_icons_deps.js";

export function buildQueuePane(parent, bootstrapState, formRegistry, context) {
  const {
    appendTextElement,
    createList,
    createActionButton,
    applyCrossPanePayload,
  } = context;  const section = document.createElement("section");
  section.className = "rookieui-shell__section";
  parent.appendChild(section);

  // The title, and at its right end how many jobs remain.
  const head = document.createElement("div");
  head.className = "rookieui-shell__queue-head";
  section.appendChild(head);
  appendTextElement(head, "h3", "rookieui-shell__section-title", "Queue and History");
  appendTextElement(
    head,
    "p",
    "rookieui-shell__status",
    `Queue remaining: ${bootstrapState.queue?.queue_remaining ?? 0}`,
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

  const jobs = bootstrapState.queue?.jobs ?? [];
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
}
