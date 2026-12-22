import { importRevisionedModule } from "./rookieui_asset_revision.js";

const layoutModule = await importRevisionedModule("./rookieui_layout.js", import.meta.url);

export const { arrangeGenerationPane, createStatusView, installTabKeys } = layoutModule;
