import { createIcon, setIcon } from "../rookieui_icons_deps.js";

export function buildPngInfoPane(parent, bootstrapState, formRegistry, context) {
  const {
    appendTextElement,
    createInput,
    createActionButton,
    createMiniActionButton,
    createIconActionButton,
    createPreviewFullscreenViewer,
    createList,
    setPreviewContent,
    setPngInfoSummaryVisibility,
    setListVisibility,
    updatePngInfoApplyButtons,
    inspectPngInfo,
    writeTextToClipboard,
    emitFrontendDebugWarning,
    applyPngInfoResult,
    readFileAsDataUrl,
  } = context;
  // A rule between two groups of a card.
  const appendRule = (parent) => {
    const rule = document.createElement("div");
    rule.className = "rookieui-shell__divider";
    rule.setAttribute("aria-hidden", "true");
    parent.appendChild(rule);
  };
  // An icon key: its name is read out and shown as a tooltip.
  const dressCopyKey = (button, label) => {
    button.replaceChildren(createIcon("copy"));
    button.title = label;
    button.setAttribute("aria-label", label);
  };

  const section = document.createElement("section");
  section.className = "rookieui-shell__section rookieui-shell__card-page";
  parent.appendChild(section);

  appendTextElement(section, "h3", "rookieui-shell__section-title rookieui-shell__sr-only", "PNG Info");

  const workspace = document.createElement("div");
  workspace.className = "rookieui-shell__workspace-grid rookieui-shell__workspace-grid--pnginfo";
  section.appendChild(workspace);

  const leftColumn = document.createElement("div");
  leftColumn.className = "rookieui-shell__workspace-column";
  workspace.appendChild(leftColumn);

  const rightColumn = document.createElement("div");
  rightColumn.className = "rookieui-shell__workspace-column";
  workspace.appendChild(rightColumn);

  // One card: the picture, the drop zone under it, the two Apply keys and the status line.
  const inspectorCard = document.createElement("section");
  inspectorCard.className = "rookieui-shell__section rookieui-shell__card";
  leftColumn.appendChild(inspectorCard);
  appendTextElement(inspectorCard, "h4", "rookieui-shell__section-title", "Image Inspector");

  const form = document.createElement("form");
  form.className = "rookieui-shell__form";
  form.id = "rookieui-pnginfo-form";
  inspectorCard.appendChild(form);

  const dropzone = document.createElement("label");
  dropzone.className = "rookieui-shell__dropzone";
  dropzone.id = "rookieui-pnginfo-dropzone";
  form.appendChild(dropzone);
  setIcon(appendTextElement(dropzone, "span", "rookieui-shell__dropzone-icon", ""), "upload");
  appendTextElement(
    dropzone,
    "span",
    "rookieui-shell__dropzone-text",
    "Drop a PNG here or browse for an image to auto-read metadata.",
  );

  const fileInput = createInput("file", "rookieui-pnginfo-image-file", "", {
    className: "rookieui-shell__file-input",
  });
  fileInput.accept = "image/png,image/webp,image/jpeg";
  dropzone.appendChild(fileInput);

  appendRule(form);

  const actions = document.createElement("div");
  actions.className = "rookieui-shell__pnginfo-apply-rail";
  actions.id = "rookieui-pnginfo-apply-rail";
  form.appendChild(actions);

  const applyTxt2ImgButton = createActionButton("rookieui-pnginfo-apply-txt2img", "Apply to Txt2Img");
  const applyImg2ImgButton = createActionButton("rookieui-pnginfo-apply-img2img", "Apply to Img2Img");
  applyTxt2ImgButton.classList.add("rookieui-shell__button--apply");
  applyImg2ImgButton.classList.add("rookieui-shell__button--apply");
  applyTxt2ImgButton.disabled = true;
  applyImg2ImgButton.disabled = true;
  applyTxt2ImgButton.classList.add("rookieui-shell__button--accent");
  actions.appendChild(applyImg2ImgButton);
  actions.appendChild(applyTxt2ImgButton);

  const statusNode = document.createElement("p");
  statusNode.id = "rookieui-pnginfo-status";
  statusNode.className = "rookieui-shell__status";
  statusNode.textContent = "";
  form.appendChild(statusNode);

  const previewBox = document.createElement("div");
  previewBox.className = "rookieui-shell__preview-box rookieui-shell__preview-box--compact";
  previewBox.id = "rookieui-pnginfo-preview";
  // IMPORTANT: keep the PNG Info preview at the top of the input block, above the drop zone; users expect the picture first.
  inspectorCard.insertBefore(previewBox, form);
  setPreviewContent(
    previewBox,
    "",
    "Imported PNG preview will appear here after selecting an image.",
  );
  // The board's full-screen key. The factory asks for a toolbar; the key itself goes on the picture.
  const previewViewer = createPreviewFullscreenViewer({
    idPrefix: "rookieui-pnginfo",
    previewBox,
    previewToolbar: inspectorCard,
    createIconActionButton,
    statusNode,
    labelText: "Preview",
  });

  const metadataSection = document.createElement("section");
  metadataSection.className = "rookieui-shell__section rookieui-shell__card";
  metadataSection.id = "rookieui-pnginfo-metadata";
  rightColumn.appendChild(metadataSection);
  const summaryHeader = document.createElement("div");
  summaryHeader.className = "rookieui-shell__pnginfo-header";
  metadataSection.appendChild(summaryHeader);
  appendTextElement(summaryHeader, "h4", "rookieui-shell__section-title", "Generation Summary");
  const sourceBadge = appendTextElement(
    summaryHeader, "span", "rookieui-shell__pnginfo-source rookieui-shell__chip", "",
  );
  sourceBadge.hidden = true;

  const summaryText = appendTextElement(
    metadataSection,
    "p",
    "rookieui-shell__pnginfo-summary-text",
    "Generation summary will appear after metadata is loaded.",
  );

  const metadataCards = document.createElement("div");
  metadataCards.className = "rookieui-shell__pnginfo-cards";
  metadataCards.id = "rookieui-pnginfo-cards";
  metadataSection.appendChild(metadataCards);

  const promptsGrid = document.createElement("div");
  promptsGrid.className = "rookieui-shell__pnginfo-prompts";
  metadataSection.appendChild(promptsGrid);

  const promptCard = document.createElement("article");
  promptCard.className = "rookieui-shell__pnginfo-prompt-card";
  promptsGrid.appendChild(promptCard);
  const promptHeader = document.createElement("div");
  promptHeader.className = "rookieui-shell__pnginfo-prompt-header";
  promptCard.appendChild(promptHeader);
  appendTextElement(promptHeader, "span", "rookieui-shell__pnginfo-prompt-label", "Prompt");
  const copyPromptButton = createMiniActionButton("rookieui-pnginfo-copy-prompt", "Copy");
  copyPromptButton.classList.add("rookieui-shell__pnginfo-copy");
  dressCopyKey(copyPromptButton, "Copy Prompt");
  copyPromptButton.disabled = true;
  promptHeader.appendChild(copyPromptButton);
  const promptTextNode = appendTextElement(
    promptCard,
    "pre",
    "rookieui-shell__pnginfo-prompt-text",
    "Prompt is unavailable in this metadata payload.",
  );

  const negativePromptCard = document.createElement("article");
  negativePromptCard.className = "rookieui-shell__pnginfo-prompt-card";
  promptsGrid.appendChild(negativePromptCard);
  const negativePromptHeader = document.createElement("div");
  negativePromptHeader.className = "rookieui-shell__pnginfo-prompt-header";
  negativePromptCard.appendChild(negativePromptHeader);
  appendTextElement(negativePromptHeader, "span", "rookieui-shell__pnginfo-prompt-label", "Negative Prompt");
  const copyNegativePromptButton = createMiniActionButton("rookieui-pnginfo-copy-negative-prompt", "Copy");
  copyNegativePromptButton.classList.add("rookieui-shell__pnginfo-copy");
  dressCopyKey(copyNegativePromptButton, "Copy Negative Prompt");
  copyNegativePromptButton.disabled = true;
  negativePromptHeader.appendChild(copyNegativePromptButton);
  const negativePromptTextNode = appendTextElement(
    negativePromptCard,
    "pre",
    "rookieui-shell__pnginfo-prompt-text",
    "Negative prompt is unavailable in this metadata payload.",
  );

  // The raw parameter text lies folded below the plates; without one, the waiting sentence stays in view.
  const rawFold = document.createElement("details");
  rawFold.className = "rookieui-shell__pnginfo-raw";
  rawFold.hidden = true;
  const rawTitle = appendTextElement(rawFold, "summary", "rookieui-shell__field-label", "");
  setIcon(appendTextElement(rawTitle, "span", "rookieui-shell__adetailer-subsection-caret", ""), "chevron-right");
  appendTextElement(rawTitle, "span", "", "Raw parameters");
  metadataSection.appendChild(rawFold);
  const waitingSentence = summaryText.textContent;
  const placeSummaryText = () => {
    const raw = summaryText.textContent !== waitingSentence;
    if (raw) rawFold.appendChild(summaryText);
    else metadataSection.insertBefore(summaryText, metadataCards);
    rawFold.hidden = !raw;
  };
  appendRule(metadataSection);

  const unsupportedHeading = appendTextElement(
    metadataSection,
    "h4",
    "rookieui-shell__subsection-title",
    "Unsupported Fields",
  );
  const unsupportedList = createList("rookieui-pnginfo-unsupported");
  unsupportedList.hidden = true;
  unsupportedHeading.hidden = true;
  metadataSection.appendChild(unsupportedList);

  const warningsHeading = appendTextElement(
    metadataSection,
    "h4",
    "rookieui-shell__subsection-title",
    "Warnings",
  );
  const warningList = createList("rookieui-pnginfo-warnings");
  warningList.hidden = true;
  warningsHeading.hidden = true;
  metadataSection.appendChild(warningList);

  const state = {
    imageData: "",
    inspectionResult: null,
  };

  const runAutoInspection = async () => {
    if (!state.imageData) {
      state.inspectionResult = null;
      setListVisibility(unsupportedHeading, unsupportedList, []);
      setListVisibility(warningsHeading, warningList, []);
      setPngInfoSummaryVisibility(
        {
          sourceBadge,
          summaryText,
          cards: metadataCards,
          promptText: promptTextNode,
          negativePromptText: negativePromptTextNode,
          copyPrompt: copyPromptButton,
          copyNegativePrompt: copyNegativePromptButton,
        },
        null,
      );
      updatePngInfoApplyButtons(state, {
        txt2img: applyTxt2ImgButton,
        img2img: applyImg2ImgButton,
      });
      statusNode.textContent = "";
      placeSummaryText();
      return;
    }
    try {
      await inspectPngInfo(
        bootstrapState,
        state,
        statusNode,
        {
          summary: {
            sourceBadge,
            summaryText,
            cards: metadataCards,
            promptText: promptTextNode,
            negativePromptText: negativePromptTextNode,
            copyPrompt: copyPromptButton,
            copyNegativePrompt: copyNegativePromptButton,
          },
          unsupportedHeading,
          unsupported: unsupportedList,
          warningsHeading,
          warnings: warningList,
        },
        {
          txt2img: applyTxt2ImgButton,
          img2img: applyImg2ImgButton,
        },
      );
    } finally {
      placeSummaryText();
    }
    warningList.querySelectorAll("li").forEach((item) => {
      const words = document.createElement("span");
      words.textContent = item.textContent;
      item.replaceChildren(createIcon("warning"), words);
    });
  };

  const syncFileSelection = async (file) => {
    if (!file) {
      return;
    }
    state.imageData = await readFileAsDataUrl(file);
    setPreviewContent(previewBox, state.imageData, "");
    statusNode.textContent = `Loaded ${file.name}; reading metadata...`;
  };

  fileInput.addEventListener("change", async () => {
    const [file] = Array.from(fileInput.files ?? []);
    if (!file) {
      return;
    }
    try {
      await syncFileSelection(file);
      await runAutoInspection();
    } catch (_error) {
      emitFrontendDebugWarning("shell.pnginfo_upload", "PNG Info file input handling failed.", _error);
      statusNode.textContent = "Failed to read the selected image.";
    }
  });
  dropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.stopPropagation();
    dropzone.dataset.dragging = "true";
  });
  dropzone.addEventListener("dragleave", (event) => {
    event.stopPropagation();
    dropzone.dataset.dragging = "false";
  });
  dropzone.addEventListener("drop", async (event) => {
    event.preventDefault();
    // DEBUG HOTSPOT: without containment, the same A1111 PNG drop bubbles to ComfyUI's canvas importer and creates a native workflow behind PNG Info.
    event.stopPropagation();
    dropzone.dataset.dragging = "false";
    const [file] = Array.from(event.dataTransfer?.files ?? []);
    if (!file) {
      return;
    }
    try {
      await syncFileSelection(file);
      await runAutoInspection();
    } catch (_error) {
      emitFrontendDebugWarning("shell.pnginfo_upload", "PNG Info file drop handling failed.", _error);
      statusNode.textContent = "Failed to read the dropped image.";
    }
  });
  copyPromptButton.addEventListener("click", async () => {
    const copied = await writeTextToClipboard(promptTextNode.textContent);
    statusNode.textContent = copied ? "Copied prompt text." : "Prompt text is unavailable to copy.";
  });
  copyNegativePromptButton.addEventListener("click", async () => {
    const copied = await writeTextToClipboard(negativePromptTextNode.textContent);
    statusNode.textContent = copied ? "Copied negative prompt text." : "Negative prompt text is unavailable to copy.";
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void runAutoInspection();
  });

  formRegistry.pnginfo = {
    applyPayload(payload) {
      const imageData = String(payload?.image_data ?? "").trim();
      if (!imageData) {
        statusNode.textContent = "PNG Info requires image data for preview handoff.";
        return;
      }
      state.imageData = imageData;
      setPreviewContent(previewBox, state.imageData, "");
      statusNode.textContent = "Imported preview image; inspecting PNG metadata...";
      void runAutoInspection().catch((error) => {
        emitFrontendDebugWarning("shell.pnginfo_preview_handoff", "PNG Info preview handoff inspection failed.", error);
        statusNode.textContent = "Failed to inspect the preview image.";
      });
    },
  };
  const handlePreviewHandoff = (event) => {
    if (!section.isConnected) {
      return;
    }
    event.preventDefault?.();
    formRegistry.pnginfo.applyPayload(event.detail ?? {});
  };
  globalThis.document?.addEventListener?.("rookieui:pnginfo:preview-handoff", handlePreviewHandoff);

  applyTxt2ImgButton.addEventListener("click", () => {
    applyPngInfoResult(formRegistry, "txt2img", state, statusNode);
  });
  applyImg2ImgButton.addEventListener("click", () => {
    applyPngInfoResult(formRegistry, "img2img", state, statusNode);
  });
  return {
    destroy: () => {
      globalThis.document?.removeEventListener?.("rookieui:pnginfo:preview-handoff", handlePreviewHandoff);
      previewViewer.destroy();
    },
  };
}
