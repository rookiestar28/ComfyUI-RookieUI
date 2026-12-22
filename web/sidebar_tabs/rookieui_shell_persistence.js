const ROOKIEUI_SHELL_STATE_VERSION = 1;
const memoryStateByKey = new Map();

function clonePlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeStoredState(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { version: ROOKIEUI_SHELL_STATE_VERSION, activeTopTabId: "", panes: {} };
  }
  const panes = candidate.panes && typeof candidate.panes === "object" && !Array.isArray(candidate.panes)
    ? clonePlainObject(candidate.panes)
    : {};
  return {
    version: ROOKIEUI_SHELL_STATE_VERSION,
    activeTopTabId: typeof candidate.activeTopTabId === "string" ? candidate.activeTopTabId : "",
    panes,
  };
}

function readStorageState(storage, key) {
  try {
    // IMPORTANT: feature getters can throw too; keep every method check and
    // operation guarded below so denied storage cannot break sidebar mounting.
    if (!storage?.getItem) {
      return null;
    }
    const raw = storage.getItem(key);
    if (!raw) {
      return null;
    }
    return normalizeStoredState(JSON.parse(raw));
  } catch (_error) {
    return null;
  }
}

function writeStorageState(storage, key, state) {
  try {
    if (!storage?.setItem) {
      return;
    }
    storage.setItem(key, JSON.stringify(state));
  } catch (_error) {
    // Storage can be unavailable in private or embedded host contexts.
  }
}

function resolveStorage(container) {
  try {
    return container?.ownerDocument?.defaultView?.sessionStorage ?? globalThis.sessionStorage ?? null;
  } catch (_error) {
    return null;
  }
}

function canUseStorage(storage) {
  try {
    if (!storage?.setItem || !storage?.removeItem) {
      return false;
    }
    const probeKey = "rookieui:shell-state:probe";
    storage.setItem(probeKey, "1");
    storage.removeItem(probeKey);
    return true;
  } catch (_error) {
    return false;
  }
}

function resolveStateKey(bootstrapState) {
  const clientId = String(bootstrapState?.clientId ?? "anonymous").trim() || "anonymous";
  return `rookieui:shell-state:v${ROOKIEUI_SHELL_STATE_VERSION}:${clientId}`;
}

function setElementValue(element, value) {
  if (!element || value === undefined || value === null) {
    return;
  }
  if (element.type === "checkbox") {
    element.checked = Boolean(value);
    return;
  }
  if (element.tagName === "SELECT") {
    const nextValue = String(value);
    const hasOption = Array.from(element.options ?? []).some((option) => option.value === nextValue);
    if (!hasOption) {
      return;
    }
  }
  element.value = String(value);
}

export function snapshotElementState(elements) {
  const snapshot = {};
  Object.entries(elements).forEach(([key, element]) => {
    if (!element || !element.id || element.type === "file") {
      return;
    }
    snapshot[key] = element.type === "checkbox" ? Boolean(element.checked) : String(element.value ?? "");
  });
  return snapshot;
}

export function restoreElementState(elements, snapshot, syncBoundControls = null) {
  if (!snapshot || typeof snapshot !== "object") {
    return;
  }
  Object.entries(snapshot).forEach(([key, value]) => {
    if (!(key in elements)) {
      return;
    }
    const element = elements[key];
    if (!element || element.type === "file") {
      return;
    }
    setElementValue(element, value);
    if (element.type === "range") {
      element.__syncSliderVisual?.();
    }
  });
  syncBoundControls?.(Object.values(elements));
}

export function createShellPersistenceController(container, bootstrapState) {
  const storage = resolveStorage(container);
  const storageUsable = canUseStorage(storage);
  const key = resolveStateKey(bootstrapState);
  // IMPORTANT: write probes do not prove reads work. Keep the memory fallback
  // on denied reads, or a remount silently discards the current tab and controls.
  const storedState = storageUsable ? readStorageState(storage, key) : null;
  let state = normalizeStoredState(
    storedState ?? memoryStateByKey.get(key),
  );

  const commit = () => {
    const stored = normalizeStoredState(state);
    memoryStateByKey.set(key, clonePlainObject(stored));
    if (storageUsable) {
      writeStorageState(storage, key, stored);
    }
  };

  return Object.freeze({
    readActiveTopTab() {
      return state.activeTopTabId;
    },
    writeActiveTopTab(tabId) {
      state.activeTopTabId = String(tabId ?? "").trim();
      commit();
    },
    readPaneSnapshot(paneId) {
      const normalizedId = String(paneId ?? "").trim();
      return clonePlainObject(state.panes?.[normalizedId]);
    },
    writePaneSnapshot(paneId, snapshot) {
      const normalizedId = String(paneId ?? "").trim();
      if (!normalizedId) {
        return;
      }
      state = normalizeStoredState({
        ...state,
        panes: {
          ...state.panes,
          [normalizedId]: clonePlainObject(snapshot),
        },
      });
      commit();
    },
  });
}

// IMPORTANT: an editor that keeps its value in a hidden input is built before the stored state is put back.
// It is told once, on mount; without that it shows defaults while the payload keeps sending the stored value.
// Later restores are not announced: reading the value again would drop the ControlNet preview and brush history.
function announceStateRestored(elements) {
  Object.values(elements).forEach((element) => element?.dispatchEvent?.(new Event("rookieui:state-restored")));
}

export function installPaneStateLock(formRegistry, paneId, elements, afterRestore = null, lifecycle = null) {
  const shellPersistence = formRegistry?.__shellPersistence ?? null;
  const syncBoundControls = formRegistry?.__syncBoundControls ?? null;
  const storedSnapshot = shellPersistence?.readPaneSnapshot?.(paneId);
  let snapshot = Object.keys(storedSnapshot ?? {}).length ? storedSnapshot : snapshotElementState(elements);
  const capture = () => {
    snapshot = snapshotElementState(elements);
    shellPersistence?.writePaneSnapshot?.(paneId, snapshot);
  };
  let mounted = false;
  const restore = () => {
    restoreElementState(elements, snapshot, syncBoundControls);
    if (!mounted) {
      announceStateRestored(elements);
    }
    if (typeof afterRestore === "function") {
      afterRestore();
    }
  };

  const listenerDisposers = [];
  Object.values(elements).forEach((element) => {
    if (!element || typeof element.addEventListener !== "function" || element.type === "file") {
      return;
    }
    if (lifecycle?.listen) {
      listenerDisposers.push(lifecycle.listen(element, "input", capture));
      listenerDisposers.push(lifecycle.listen(element, "change", capture));
    } else {
      element.addEventListener("input", capture);
      element.addEventListener("change", capture);
      listenerDisposers.push(() => element.removeEventListener?.("input", capture));
      listenerDisposers.push(() => element.removeEventListener?.("change", capture));
    }
  });

  if (formRegistry && paneId) {
    const shellStateContract = formRegistry.__shellStateContract;
    if (shellStateContract?.registerPaneStateLock) {
      shellStateContract.registerPaneStateLock(paneId, { capture, restore });
    } else {
      formRegistry.__paneStateLocks ??= {};
      formRegistry.__paneStateLocks[paneId] = { capture, restore };
    }
  }
  if (storedSnapshot && Object.keys(storedSnapshot).length) {
    restore();
  } else {
    capture();
  }
  mounted = true;
  const destroy = () => {
    listenerDisposers.splice(0).reverse().forEach((dispose) => dispose?.());
    if (formRegistry?.__paneStateLocks?.[paneId]?.capture === capture) {
      delete formRegistry.__paneStateLocks[paneId];
    }
  };
  return { capture, restore, destroy };
}
