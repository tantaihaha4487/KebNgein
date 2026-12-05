import { createCohortSettingsPost, hasSystemSettingsFields } from "./handler";

export { hasSystemSettingsFields };

/** Cohort settings only. System settings live at /admin/system/settings. */
export const POST = createCohortSettingsPost();
