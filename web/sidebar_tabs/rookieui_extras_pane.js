import { setIcon } from "../rookieui_icons_deps.js";

import { createStatusView } from "../rookieui_layout_deps.js";

// The status view's table for Extras: the sentence of a run becomes a chip; any other sentence stays as text.
export function describeExtrasStatus(text) {
  const sentence = String(text ?? "").trim();
  const [head, ...notes] = sentence.split(" | ");
  if (head === "Idle") return { chip: "Idle", tone: "idle", notes };
  if (head === "Running Extras...") return { chip: "Running", tone: "info", notes };
  const generated = /^Generated (\d+) extras output\(s\)$/.exec(head);
  if (generated) {
    // A face restoration that worked reports "<name>: applied"; every other note is a warning.
    const tone = notes.every((note) => note.endsWith(": applied")) ? "ok" : "warn";
    return { chip: "Completed", tone, notes: generated[1] === "1" ? notes : [head, ...notes] };
  }
  const failed = /^Request failed: (.*)$/.exec(head);
  if (failed) return { chip: "Request failed", tone: "danger", notes: [failed[1], ...notes] };
  return { chip: "", text: sentence };
}

export function buildExtrasPane(parent, bootstrapState, formRegistry, context) {
  const {
    appendTextElement,
    createSelect,
    createInput,
    createCheckbox,
    createInlineCheckboxField,
    createField,
    createList,
    createIconActionButton,
    createPreviewFullscreenViewer,
    syncExtrasMode,
    loadExtrasFiles,
    updateExtrasPreview,
    submitExtras,
    populateList,
    applyCrossPanePayload,
    activateShellTab,
    installPaneStateLock,
    emitFrontendDebugWarning,
  } = context;
  const inventory = bootstrapState.models ?? {};
  const section = document.createElement("section");
  section.className = "rookieui-shell__section rookieui-shell__card-page";
  parent.appendChild(section);

  const workspace = document.createElement("div");
  workspace.className = "rookieui-shell__workspace-grid";
  section.appendChild(workspace);

  const leftColumn = document.createElement("div");
  leftColumn.className = "rookieui-shell__workspace-column";
  workspace.appendChild(leftColumn);

  const rightColumn = document.createElement("div");
  rightColumn.className = "rookieui-shell__workspace-column";
  workspace.appendChild(rightColumn);

  const state = {
    mode: "single_image",
    singleImage: null,
    batchImages: [],
    lastResult: null,
  };

  // One card: the mode keys, then the pane of the chosen mode.
  const sourceCard = document.createElement("section");
  sourceCard.className = "rookieui-shell__section rookieui-shell__card";
  sourceCard.id = "rookieui-extras-source";
  leftColumn.appendChild(sourceCard);

  const modeTabs = document.createElement("div");
  modeTabs.className = "rookieui-shell__subtabs rookieui-shell__subtabs--mode";
  sourceCard.appendChild(modeTabs);

  const singleButton = document.createElement("button");
  singleButton.type = "button";
  singleButton.id = "rookieui-extras-mode-single";
  singleButton.className = "rookieui-shell__subtab";
  singleButton.textContent = "Single Image";
  modeTabs.appendChild(singleButton);

  const batchButton = document.createElement("button");
  batchButton.type = "button";
  batchButton.id = "rookieui-extras-mode-batch";
  batchButton.className = "rookieui-shell__subtab";
  batchButton.textContent = "Batch Process";
  modeTabs.appendChild(batchButton);

  const singlePane = document.createElement("section");
  singlePane.className = "rookieui-shell__section rookieui-shell__section--soft rookieui-shell__subpane";
  singlePane.id = "rookieui-extras-single-pane";
  sourceCard.appendChild(singlePane);
  appendTextElement(singlePane, "h4", "rookieui-shell__section-title rookieui-shell__sr-only", "Single Image");

  const singleDropzone = document.createElement("label");
  singleDropzone.className = "rookieui-shell__dropzone";
  singleDropzone.id = "rookieui-extras-single-dropzone";
  singlePane.appendChild(singleDropzone);
  setIcon(appendTextElement(singleDropzone, "span", "rookieui-shell__dropzone-icon", ""), "upload");
  appendTextElement(singleDropzone, "span", "rookieui-shell__dropzone-text", "Drop a single image here or browse.");

  const singleFileInput = createInput("file", "rookieui-extras-single-file", "", {
    className: "rookieui-shell__file-input",
  });
  singleFileInput.accept = "image/png,image/webp,image/jpeg";
  singleDropzone.appendChild(singleFileInput);

  // The chosen image, above the drop zone.
  const sourceImage = document.createElement("img");
  sourceImage.className = "rookieui-shell__extras-source-image";
  sourceImage.id = "rookieui-extras-source-image";
  sourceImage.alt = "Selected image";
  sourceImage.hidden = true;
  singlePane.insertBefore(sourceImage, singleDropzone);
  const showSourceImage = () => {
    const url = state.singleImage?.dataUrl ?? "";
    if (url) sourceImage.src = url;
    else sourceImage.removeAttribute("src");
    sourceImage.hidden = !url;
  };

  const singleStatus = appendTextElement(
    singlePane,
    "p",
    "rookieui-shell__status",
    "No image selected.",
    "rookieui-extras-single-status",
  );

  const batchPane = document.createElement("section");
  batchPane.className = "rookieui-shell__section rookieui-shell__section--soft rookieui-shell__subpane";
  batchPane.id = "rookieui-extras-batch-pane";
  sourceCard.appendChild(batchPane);
  appendTextElement(batchPane, "h4", "rookieui-shell__section-title rookieui-shell__sr-only", "Batch Process");

  const batchDropzone = document.createElement("label");
  batchDropzone.className = "rookieui-shell__dropzone";
  batchDropzone.id = "rookieui-extras-batch-dropzone";
  batchPane.appendChild(batchDropzone);
  setIcon(appendTextElement(batchDropzone, "span", "rookieui-shell__dropzone-icon", ""), "upload");
  appendTextElement(batchDropzone, "span", "rookieui-shell__dropzone-text", "Drop multiple images here or browse.");

  const batchFileInput = createInput("file", "rookieui-extras-batch-file", "", {
    className: "rookieui-shell__file-input",
  });
  batchFileInput.accept = "image/png,image/webp,image/jpeg";
  batchFileInput.multiple = true;
  batchDropzone.appendChild(batchFileInput);

  const batchList = createList("rookieui-extras-batch-list");
  batchPane.appendChild(batchList);
  const batchStatus = appendTextElement(
    batchPane,
    "p",
    "rookieui-shell__status",
    "No batch images selected.",
    "rookieui-extras-batch-status",
  );

  const optionsSection = document.createElement("section");
  optionsSection.className = "rookieui-shell__section rookieui-shell__card";
  leftColumn.appendChild(optionsSection);
  appendTextElement(optionsSection, "h4", "rookieui-shell__section-title", "Postprocessing");

  const elements = {
    hiresEnabled: createCheckbox("rookieui-extras-hires-enabled", true),
    scaleMode: createSelect(
      "rookieui-extras-scale-mode",
      [
        { value: "scale_by", label: "Scale by" },
        { value: "scale_to", label: "Scale to" },
      ],
      "scale_by",
    ),
    scaleBy: createInput("number", "rookieui-extras-scale-by", "2", { step: 0.1, min: 1, max: 8 }),
    targetWidth: createInput("number", "rookieui-extras-target-width", "1024", { step: 8, min: 64, max: 4096 }),
    targetHeight: createInput("number", "rookieui-extras-target-height", "1024", { step: 8, min: 64, max: 4096 }),
    upscaler1: createSelect(
      "rookieui-extras-upscaler-1",
      [{ value: "None", label: "None" }, ...(inventory.upscale_models ?? []).map((value) => ({ value, label: value }))],
      "None",
    ),
    upscaler2: createSelect(
      "rookieui-extras-upscaler-2",
      [{ value: "None", label: "None" }, ...(inventory.upscale_models ?? []).map((value) => ({ value, label: value }))],
      "None",
    ),
    upscaler2Visibility: createInput("number", "rookieui-extras-upscaler-2-visibility", "0", {
      step: 0.05,
      min: 0,
      max: 1,
    }),
    colorCorrection: createCheckbox("rookieui-extras-color-correction", false),
    faceRestoration: createSelect(
      "rookieui-extras-face-restoration",
      [
        { value: "none", label: "None" },
        { value: "codeformer", label: "CodeFormer" },
        { value: "gfpgan", label: "GFPGAN" },
      ],
      "none",
    ),
    codeformerWeight: createInput("number", "rookieui-extras-codeformer-weight", "0.5", {
      step: 0.05,
      min: 0,
      max: 1,
    }),
  };

  // IMPORTANT: keep Extras Hires.fix controls wired to existing upscale fields so this section executes real postprocessing behavior.
  // On this page it is a switch row with its fields in view, without a fold.
  [elements.hiresEnabled, elements.colorCorrection].forEach((input) => {
    input.className = "rookieui-shell__switch";
    input.setAttribute("role", "switch");
  });
  const appendDivider = (parent) => {
    const rule = document.createElement("div");
    rule.className = "rookieui-shell__divider";
    rule.setAttribute("aria-hidden", "true");
    parent.appendChild(rule);
  };
  const appendRows = (parent) => {
    const rows = document.createElement("div");
    rows.className = "rookieui-shell__grid rookieui-shell__rows";
    parent.appendChild(rows);
    return rows;
  };
  const hiresSection = document.createElement("div");
  hiresSection.className = "rookieui-shell__section rookieui-shell__hires rookieui-shell__hires--integrated";
  hiresSection.id = "rookieui-extras-hires-controls";
  optionsSection.appendChild(hiresSection);
  // The label element names the switch.
  const hiresToggle = document.createElement("label");
  hiresToggle.className = "rookieui-shell__hires-toggle";
  appendTextElement(hiresToggle, "span", "rookieui-shell__field-label", "Hires. fix");
  hiresToggle.appendChild(elements.hiresEnabled);
  hiresSection.appendChild(hiresToggle);
  const extrasHiresGrid = appendRows(hiresSection);
  createField(extrasHiresGrid, "Scale Mode", elements.scaleMode);
  createField(extrasHiresGrid, "Scale By", elements.scaleBy);
  createField(extrasHiresGrid, "Target Width", elements.targetWidth);
  createField(extrasHiresGrid, "Target Height", elements.targetHeight);
  appendDivider(extrasHiresGrid);
  createField(extrasHiresGrid, "Upscaler 1", elements.upscaler1);
  createField(extrasHiresGrid, "Upscaler 2", elements.upscaler2);
  createField(extrasHiresGrid, "Upscaler 2 visibility", elements.upscaler2Visibility);
  const optionsGrid = appendRows(optionsSection);
  appendDivider(optionsGrid);
  createInlineCheckboxField(optionsGrid, "Color Correction", elements.colorCorrection);
  createField(optionsGrid, "Face Restoration", elements.faceRestoration);
  createField(optionsGrid, "CodeFormer Weight", elements.codeformerWeight);

  const actionRail = document.createElement("div");
  actionRail.className = "rookieui-shell__action-rail rookieui-shell__action-rail--extras";
  rightColumn.appendChild(actionRail);

  let extrasRailAlignRafToken = null;
  const syncExtrasActionRailAlignment = () => {
    const ownerPane = section.closest(".rookieui-shell__pane");
    if (ownerPane?.hidden) {
      return;
    }
    const sourceRect = sourceCard.getBoundingClientRect();
    const actionRailRect = actionRail.getBoundingClientRect();
    const currentMarginTop = Number.parseFloat(globalThis.getComputedStyle?.(actionRail)?.marginTop ?? "0") || 0;
    const marginTop = Math.max(0, Math.round(currentMarginTop + (sourceRect.top - actionRailRect.top)));
    // CRITICAL: keep Extras rail alignment dynamic; fixed offsets drift across Linux/Windows font metrics and cause flaky E2E top-delta checks.
    actionRail.style.marginTop = `${marginTop}px`;
  };
  const queueExtrasActionRailAlignment = () => {
    if (extrasRailAlignRafToken !== null && typeof globalThis.cancelAnimationFrame === "function") {
      globalThis.cancelAnimationFrame(extrasRailAlignRafToken);
    }
    if (typeof globalThis.requestAnimationFrame === "function") {
      extrasRailAlignRafToken = globalThis.requestAnimationFrame(() => {
        extrasRailAlignRafToken = null;
        syncExtrasActionRailAlignment();
      });
      return;
    }
    syncExtrasActionRailAlignment();
  };

  const submitButton = document.createElement("button");
  submitButton.id = "rookieui-extras-submit";
  submitButton.className = "rookieui-shell__button rookieui-shell__button--hero";
  submitButton.type = "button";
  submitButton.textContent = "Generate";
  actionRail.appendChild(submitButton);

  const generateActionRow = document.createElement("div");
  generateActionRow.className = "rookieui-shell__mini-actions";
  actionRail.appendChild(generateActionRow);
  // IMPORTANT: keep quick actions directly below Extras Generate; removing this row hides expected A1111-style emoji tools.
  const generateOpenQueue = createIconActionButton(
    "rookieui-extras-generate-open-queue",
    "pi-folder-open",
    "Queue History",
    "queue",
  );
  generateOpenQueue.addEventListener("click", () => {
    activateShellTab(formRegistry, "queue", statusNode, "Opened queue history");
  });
  generateActionRow.appendChild(generateOpenQueue);
  const generateOpenPngInfo = createIconActionButton(
    "rookieui-extras-generate-open-pnginfo",
    "pi-file",
    "PNG Info",
    "metadata",
  );
  generateOpenPngInfo.addEventListener("click", () => {
    activateShellTab(formRegistry, "pnginfo", statusNode, "Opened PNG Info");
  });
  generateActionRow.appendChild(generateOpenPngInfo);

  appendDivider(actionRail);
  const resultRow = document.createElement("div");
  resultRow.className = "rookieui-shell__extras-result";
  actionRail.appendChild(resultRow);
  const statusNode = appendTextElement(
    resultRow,
    "p",
    "rookieui-shell__status rookieui-shell__status--inline",
    "Idle",
    "rookieui-extras-status",
  );
  const statusView = createStatusView(statusNode, describeExtrasStatus);
  // The size of the saved file, once a request has worked. It stands beside the view, which is drawn anew.
  const resultSize = appendTextElement(resultRow, "span", "rookieui-shell__extras-result-size", "");

  const previewSection = document.createElement("section");
  previewSection.className = "rookieui-shell__section rookieui-shell__card";
  rightColumn.appendChild(previewSection);
  appendTextElement(previewSection, "h4", "rookieui-shell__section-title", "Preview");

  const previewBox = document.createElement("div");
  previewBox.className = "rookieui-shell__preview-box rookieui-shell__preview-box--compact";
  previewBox.id = "rookieui-extras-preview";
  previewSection.appendChild(previewBox);
  updateExtrasPreview(previewBox, "", "Extras preview will appear here after processing.");

  const previewToolbar = document.createElement("div");
  previewToolbar.className = "rookieui-shell__preview-toolbar";
  previewSection.appendChild(previewToolbar);
  // The board's full-screen key on the picture. No status node: its messages would replace the result's.
  const previewViewer = createPreviewFullscreenViewer({
    idPrefix: "rookieui-extras",
    previewBox,
    previewToolbar,
    createIconActionButton,
    labelText: "Preview",
  });

  const sendToImg2Img = createIconActionButton(
    "rookieui-extras-preview-img2img",
    "pi-image",
    "Send to Img2Img",
    "transfer",
  );
  sendToImg2Img.addEventListener("click", () => {
    const asset = state.lastResult?.preview_asset;
    if (!asset) {
      statusNode.textContent = "Run Extras before sending an output to img2img.";
      return;
    }
    const applied = applyCrossPanePayload(formRegistry, "img2img", {
      image_asset: asset,
      mode: "img2img",
      mask_asset: "",
    });
    statusNode.textContent = applied ? `Applied ${asset} to img2img` : "Img2Img form is unavailable.";
  });
  previewToolbar.appendChild(sendToImg2Img);

  const openQueue = createIconActionButton(
    "rookieui-extras-open-queue",
    "pi-folder-open",
    "Queue History",
    "queue",
  );
  openQueue.addEventListener("click", () => {
    activateShellTab(formRegistry, "queue", statusNode, "Opened queue history");
  });
  previewToolbar.appendChild(openQueue);

  const openPngInfo = createIconActionButton("rookieui-extras-open-pnginfo", "pi-file", "PNG Info", "metadata");
  openPngInfo.addEventListener("click", () => {
    activateShellTab(formRegistry, "pnginfo", statusNode, "Opened PNG Info");
  });
  previewToolbar.appendChild(openPngInfo);

  const setSingleFiles = async (files) => {
    const [entry] = await loadExtrasFiles(files);
    state.singleImage = entry ?? null;
    showSourceImage();
    resultSize.textContent = "";
    singleStatus.textContent = entry ? `Loaded ${entry.name}` : "No image selected.";
    updateExtrasPreview(
      previewBox,
      entry?.dataUrl ?? state.lastResult?.preview_data_url ?? "",
      "Extras preview will appear here after processing.",
    );
  };

  const setBatchFiles = async (files) => {
    state.batchImages = await loadExtrasFiles(files);
    populateList(batchList, state.batchImages.map((entry) => entry.name));
    batchStatus.textContent = state.batchImages.length
      ? `Loaded ${state.batchImages.length} image(s)`
      : "No batch images selected.";
  };

  singleFileInput.addEventListener("change", async () => {
    try {
      await setSingleFiles(singleFileInput.files);
    } catch (_error) {
      emitFrontendDebugWarning("shell.extras_upload", "Extras single-image input handling failed.", _error);
      statusNode.textContent = "Failed to load the selected Extras image.";
    }
  });
  batchFileInput.addEventListener("change", async () => {
    try {
      await setBatchFiles(batchFileInput.files);
    } catch (_error) {
      emitFrontendDebugWarning("shell.extras_upload", "Extras batch-image input handling failed.", _error);
      statusNode.textContent = "Failed to load the selected batch images.";
    }
  });

  [singleDropzone, batchDropzone].forEach((dropzone) => {
    dropzone.addEventListener("dragover", (event) => {
      event.preventDefault();
      dropzone.dataset.dragging = "true";
    });
    dropzone.addEventListener("dragleave", () => {
      dropzone.dataset.dragging = "false";
    });
  });
  singleDropzone.addEventListener("drop", async (event) => {
    event.preventDefault();
    singleDropzone.dataset.dragging = "false";
    try {
      await setSingleFiles(event.dataTransfer?.files);
    } catch (_error) {
      emitFrontendDebugWarning("shell.extras_upload", "Extras single-image drop handling failed.", _error);
      statusNode.textContent = "Failed to load the dropped Extras image.";
    }
  });
  batchDropzone.addEventListener("drop", async (event) => {
    event.preventDefault();
    batchDropzone.dataset.dragging = "false";
    try {
      await setBatchFiles(event.dataTransfer?.files);
    } catch (_error) {
      emitFrontendDebugWarning("shell.extras_upload", "Extras batch-image drop handling failed.", _error);
      statusNode.textContent = "Failed to load the dropped batch images.";
    }
  });

  singleButton.addEventListener("click", () => {
    state.mode = "single_image";
    syncExtrasMode([singleButton, batchButton], [singlePane, batchPane], state.mode);
    syncExtrasActionRailAlignment();
    queueExtrasActionRailAlignment();
  });
  batchButton.addEventListener("click", () => {
    state.mode = "batch_process";
    syncExtrasMode([singleButton, batchButton], [singlePane, batchPane], state.mode);
    syncExtrasActionRailAlignment();
    queueExtrasActionRailAlignment();
  });
  syncExtrasMode([singleButton, batchButton], [singlePane, batchPane], state.mode);
  queueExtrasActionRailAlignment();

  let extrasAlignObserver = null;
  if (typeof ResizeObserver === "function") {
    extrasAlignObserver = new ResizeObserver(() => {
      queueExtrasActionRailAlignment();
    });
    extrasAlignObserver.observe(modeTabs);
    extrasAlignObserver.observe(singlePane);
    extrasAlignObserver.observe(batchPane);
    section.__extrasAlignObserver = extrasAlignObserver;
  }
  globalThis.addEventListener?.("resize", queueExtrasActionRailAlignment);

  let extrasModeSnapshot = state.mode;
  const extrasStateLock = installPaneStateLock(formRegistry, "extras", elements, () => {
    state.mode = extrasModeSnapshot;
    syncExtrasMode([singleButton, batchButton], [singlePane, batchPane], state.mode);
  });
  const captureExtrasState = () => {
    extrasModeSnapshot = state.mode;
    extrasStateLock.capture();
  };
  const restoreExtrasState = () => {
    extrasStateLock.restore();
    state.mode = extrasModeSnapshot;
    syncExtrasMode([singleButton, batchButton], [singlePane, batchPane], state.mode);
  };

  formRegistry.extras = {
    applyPayload(payload) {
      const imageData = String(payload?.image_data ?? "").trim();
      if (!imageData) {
        statusNode.textContent = "Extras requires image data for preview handoff.";
        return;
      }
      state.mode = "single_image";
      state.singleImage = {
        name: String(payload?.image_asset ?? "").trim() || "preview-image.png",
        dataUrl: imageData,
      };
      singleStatus.textContent = `Loaded ${state.singleImage.name}`;
      showSourceImage();
      resultSize.textContent = "";
      updateExtrasPreview(previewBox, imageData, "Extras preview will appear here after processing.");
      syncExtrasMode([singleButton, batchButton], [singlePane, batchPane], state.mode);
      captureExtrasState();
    },
  };
  const handlePreviewHandoff = (event) => {
    if (!section.isConnected) {
      return;
    }
    event.preventDefault?.();
    formRegistry.extras.applyPayload(event.detail ?? {});
  };
  globalThis.document?.addEventListener?.("rookieui:extras:preview-handoff", handlePreviewHandoff);

  // The size of the saved file, from the picture itself.
  const showResultSize = () => {
    const image = previewBox.querySelector("img");
    const write = () => {
      resultSize.textContent = image.naturalWidth ? `${image.naturalWidth} × ${image.naturalHeight}` : "";
    };
    if (image?.complete) write();
    else image?.addEventListener("load", write, { once: true });
  };

  submitButton.addEventListener("click", async () => {
    const previousResult = state.lastResult;
    resultSize.textContent = "";
    await submitExtras(bootstrapState, state, elements, statusNode, previewBox);
    // submitExtras keeps a result only for a request that worked.
    if (state.lastResult !== previousResult) showResultSize();
    captureExtrasState();
  });

  return {
    onActivate: () => {
      restoreExtrasState();
      syncExtrasActionRailAlignment();
      queueExtrasActionRailAlignment();
    },
    onDeactivate: captureExtrasState,
    destroy: () => {
      if (extrasRailAlignRafToken !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(extrasRailAlignRafToken);
        extrasRailAlignRafToken = null;
      }
      extrasAlignObserver?.disconnect?.();
      previewViewer.destroy();
      statusView.destroy();
      globalThis.removeEventListener?.("resize", queueExtrasActionRailAlignment);
      globalThis.document?.removeEventListener?.("rookieui:extras:preview-handoff", handlePreviewHandoff);
    },
  };
}
