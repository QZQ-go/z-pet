import { FILE_TOOL_NAMES, PROCESS_TOOL_NAMES, MAX_TOOL_CALLS, validateFileArguments } from "./file-tools.mjs";
import { WEB_SEARCH_TOOL_NAME, WEB_FETCH_TOOL_NAME, validateSearchArguments, validateWebFetchArguments } from "./web-tools.mjs";
import { IMAGE_MATERIAL_TOOL_NAMES, validateImageMaterialArguments } from "./image-material-tools.mjs";
import { APP_TOOL_NAMES, validateAppToolArguments } from "./app-tools.mjs";
import { PET_ACTION_TOOL_NAME, validatePetActionArguments } from "./pet-action-tool.mjs";

export const MAX_MODEL_TURNS = MAX_TOOL_CALLS + 2;

const isMaterialTool = (name) => IMAGE_MATERIAL_TOOL_NAMES.includes(name);
export const isDailyTool = (name) => PROCESS_TOOL_NAMES.includes(name) || name === WEB_FETCH_TOOL_NAME || isMaterialTool(name);
export const isWorkTool = (name) => FILE_TOOL_NAMES.includes(name) || isDailyTool(name) || name === WEB_SEARCH_TOOL_NAME;

export function validateTurnToolArguments(name, value) {
  if (FILE_TOOL_NAMES.includes(name) || PROCESS_TOOL_NAMES.includes(name)) return validateFileArguments(name, value);
  if (name === WEB_SEARCH_TOOL_NAME) return validateSearchArguments(value);
  if (name === WEB_FETCH_TOOL_NAME) return validateWebFetchArguments(value);
  if (isMaterialTool(name)) return validateImageMaterialArguments(name, value);
  if (name === PET_ACTION_TOOL_NAME) return validatePetActionArguments(value);
  if (APP_TOOL_NAMES.includes(name)) return validateAppToolArguments(name, value);
  return undefined;
}
