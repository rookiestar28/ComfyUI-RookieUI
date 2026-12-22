// Token rows and summary cards of the Prompt Workbench. Its shell builds them through these.
import {
  adjustPromptTokenWeight,
  normalizePromptEntry,
  normalizeTokenText,
  serializeTokenPayload,
  updateTokenText,
} from "./rookieui_prompt_workbench_tokens.js";

export function createSummaryCards({ appendTextElement, idPrefix, summaryGrid, summaryLabels }) {
  return (key, label) => {
    const card = document.createElement("article");
    card.className = "rookieui-shell__prompt-workbench-card";
    const labelNode = appendTextElement(card, "span", "rookieui-shell__prompt-workbench-card-label", label);
    summaryLabels.set(key, labelNode);
    const value = document.createElement("strong");
    value.id = `${idPrefix}-${key}`;
    value.className = "rookieui-shell__prompt-workbench-card-value";
    card.appendChild(value);
    summaryGrid.appendChild(card);
    return value;
  };
}

// One per Workbench instance: the dragged token id is that instance's own state.
export function createTokenRows({
  addTokenToBlacklist,
  addTokensToTranslationBlacklist,
  bootstrapState,
  configState,
  createActionButton,
  favoritesCache,
  getActiveNamespace,
  getActiveScope,
  getTokenHighlight,
  idPrefix,
  isAsyncEpochLive,
  normalizeLanguageCode,
  normalizedFixedScope,
  rebuildPromptFromEditor,
  syncUi,
  translateTokenBatch,
  updateStatus,
  workbenchController,
}) {
  let dragTokenId = "";

  return (list, tokens) => {
    tokens.forEach((token, index) => {
      const row = document.createElement("div");
      row.className = "rookieui-shell__prompt-workbench-token rookieui-shell__prompt-workbench-token-chip";
      if (normalizedFixedScope) {
        row.classList.add("rookieui-shell__prompt-workbench-token--inline-tag");
      }
      row.dataset.pwUi = "token-chip";
      row.dataset.pwTokenUi = normalizedFixedScope ? "inline-token-tag" : "token-chip";
      row.dataset.disabled = String(token.disabled);
      row.dataset.keywordFamily = String(token.keyword_family ?? "plain");
      row.dataset.highlight = getTokenHighlight(token);
      row.draggable = true;
      row.tabIndex = 0;
      row.id = `${idPrefix}-token-${token.id}`;
      row.addEventListener("dragstart", () => {
        dragTokenId = token.id;
      });
      row.addEventListener("dragover", (event) => {
        event.preventDefault();
      });
      row.addEventListener("drop", (event) => {
        event.preventDefault();
        const draggedIndex = tokens.findIndex((entry) => entry.id === dragTokenId);
        const dropIndex = tokens.findIndex((entry) => entry.id === token.id);
        if (draggedIndex < 0 || dropIndex < 0 || draggedIndex === dropIndex) {
          return;
        }
        const [draggedToken] = tokens.splice(draggedIndex, 1);
        tokens.splice(dropIndex, 0, draggedToken);
        rebuildPromptFromEditor("Reordered prompt tokens");
      });

      const dragHandle = document.createElement("span");
      dragHandle.className = "rookieui-shell__prompt-workbench-token-handle";
      dragHandle.textContent = "::";
      row.appendChild(dragHandle);

      const selectedCheckbox = document.createElement("input");
      selectedCheckbox.type = "checkbox";
      selectedCheckbox.id = `${idPrefix}-token-select-${index}`;
      selectedCheckbox.className = "rookieui-shell__prompt-workbench-token-select";
      selectedCheckbox.setAttribute("aria-label", `Select prompt token ${index + 1}`);
      selectedCheckbox.checked = Boolean(token.selected);
      selectedCheckbox.addEventListener("change", () => {
        token.selected = selectedCheckbox.checked;
        updateStatus(token.selected ? "Selected prompt token" : "Deselected prompt token");
        syncUi();
      });
      row.appendChild(selectedCheckbox);

      const valueInput = document.createElement("input");
      valueInput.type = "text";
      valueInput.className = "rookieui-shell__input rookieui-shell__prompt-workbench-token-input";
      valueInput.value = token.raw_text ?? token.text;
      valueInput.addEventListener("change", () => {
        updateTokenText(token, valueInput.value);
        rebuildPromptFromEditor("Edited prompt token");
      });
      row.appendChild(valueInput);

      const translatedText = String(token.translated_text ?? "").trim();
      const localLanguage = normalizeLanguageCode(configState.language ?? "en");
      const translationDetail = document.createElement("span");
      translationDetail.id = `${idPrefix}-token-translation-${index}`;
      translationDetail.className =
        "rookieui-shell__prompt-workbench-token-translation rookieui-shell__prompt-workbench-token-local-language";
      translationDetail.dataset.pwUi = "token-local-language";
      translationDetail.dataset.hasTranslation = String(Boolean(translatedText));
      translationDetail.textContent = translatedText ? `${localLanguage}: ${translatedText}` : `${localLanguage}: not translated`;
      row.appendChild(translationDetail);

      const controls = document.createElement("div");
      controls.className = "rookieui-shell__prompt-workbench-token-actions rookieui-shell__prompt-workbench-token-quick-actions";
      controls.dataset.pwUi = "token-quick-actions";
      controls.setAttribute("aria-label", "Prompt token quick actions");
      row.appendChild(controls);

      const toggleButton = createActionButton(`${idPrefix}-token-toggle-${index}`, token.disabled ? "Enable" : "Disable");
      toggleButton.addEventListener("click", () => {
        token.disabled = !token.disabled;
        rebuildPromptFromEditor(token.disabled ? "Disabled prompt token" : "Enabled prompt token");
      });
      controls.appendChild(toggleButton);

      const upButton = createActionButton(`${idPrefix}-token-up-${index}`, "Up");
      upButton.addEventListener("click", () => {
        if (index <= 0) {
          return;
        }
        [tokens[index - 1], tokens[index]] = [tokens[index], tokens[index - 1]];
        rebuildPromptFromEditor("Moved prompt token up");
      });
      controls.appendChild(upButton);

      const downButton = createActionButton(`${idPrefix}-token-down-${index}`, "Down");
      downButton.addEventListener("click", () => {
        if (index >= tokens.length - 1) {
          return;
        }
        [tokens[index], tokens[index + 1]] = [tokens[index + 1], tokens[index]];
        rebuildPromptFromEditor("Moved prompt token down");
      });
      controls.appendChild(downButton);

      const weightUpButton = createActionButton(`${idPrefix}-token-weight-up-${index}`, "Weight +");
      weightUpButton.addEventListener("click", () => {
        updateTokenText(token, adjustPromptTokenWeight(token.raw_text ?? token.text, 0.1));
        rebuildPromptFromEditor("Increased prompt token weight");
      });
      controls.appendChild(weightUpButton);

      const weightDownButton = createActionButton(`${idPrefix}-token-weight-down-${index}`, "Weight -");
      weightDownButton.addEventListener("click", () => {
        updateTokenText(token, adjustPromptTokenWeight(token.raw_text ?? token.text, -0.1));
        rebuildPromptFromEditor("Decreased prompt token weight");
      });
      controls.appendChild(weightDownButton);

      const copyButton = createActionButton(`${idPrefix}-token-copy-${index}`, "Copy");
      copyButton.addEventListener("click", () => {
        const tokenText = normalizeTokenText(token.raw_text ?? token.text);
        if (navigator?.clipboard?.writeText) {
          void navigator.clipboard.writeText(tokenText);
        }
        updateStatus("Copied prompt token");
      });
      controls.appendChild(copyButton);

      const deleteButton = createActionButton(`${idPrefix}-token-delete-${index}`, "Delete");
      deleteButton.addEventListener("click", () => {
        tokens.splice(index, 1);
        rebuildPromptFromEditor("Deleted prompt token");
      });
      controls.appendChild(deleteButton);

      const favoriteButton = createActionButton(`${idPrefix}-token-favorite-${index}`, "Favorite");
      favoriteButton.addEventListener("click", () => {
        const item = {
          label: token.raw_text ?? token.text,
          prompt_text: token.raw_text ?? token.text,
          tag_tokens: [token.raw_text ?? token.text],
          token_payloads: [serializeTokenPayload(token, index, getActiveScope())],
        };
        const requestEpoch = workbenchController.beginAsyncEpoch();
        void bootstrapState?.updatePromptWorkbenchFavoritesRequest?.(getActiveNamespace(), "push", { item }).then((result) => {
          if (!isAsyncEpochLive(requestEpoch)) return;
          favoritesCache.set(
            getActiveNamespace(),
            Array.isArray(result?.data?.items) ? result.data.items.map(normalizePromptEntry) : [],
          );
          updateStatus("Saved token to favorites");
          syncUi();
        });
      });
      controls.appendChild(favoriteButton);

      const translateButton = createActionButton(`${idPrefix}-token-translate-${index}`, "Translate");
      translateButton.addEventListener("click", () => {
        translateTokenBatch([token], String(configState.language ?? "en").trim() || "en");
      });
      controls.appendChild(translateButton);

      const blacklistButton = createActionButton(`${idPrefix}-token-blacklist-${index}`, "Blacklist");
      blacklistButton.addEventListener("click", () => {
        addTokenToBlacklist(token.raw_text ?? token.text);
      });
      controls.appendChild(blacklistButton);

      const translationBlacklistButton = createActionButton(`${idPrefix}-token-translation-blacklist-${index}`, "Skip Translate");
      translationBlacklistButton.addEventListener("click", () => {
        addTokensToTranslationBlacklist([token.raw_text ?? token.text]);
      });
      controls.appendChild(translationBlacklistButton);

      list.appendChild(row);
    });
  };
}
