import { importRevisionedModule } from "./rookieui_asset_revision.js";

const iconsModule = await importRevisionedModule("./rookieui_icons.js", import.meta.url);

export const { ROOKIEUI_ICON_NAMES, createIcon, setIcon } = iconsModule;
