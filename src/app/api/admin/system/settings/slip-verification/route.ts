import {
  createSlipVerificationSettingsGet,
  createSlipVerificationSettingsPatch,
} from "./handler";

export const GET = createSlipVerificationSettingsGet();
export const PATCH = createSlipVerificationSettingsPatch();
