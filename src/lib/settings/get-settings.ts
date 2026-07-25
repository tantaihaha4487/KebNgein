import { dbConnect } from "@/lib/db/connect";
import {
  AppSettingsModel,
  APP_SETTINGS_ID,
  DEFAULT_EMAIL_BODY,
  LEGACY_DEFAULT_EMAIL_BODIES,
  type AppSettingsDoc,
} from "@/lib/db/models";

/** Reads the singleton AppSettings doc, creating it with defaults on first access. */
export async function getSettings(): Promise<AppSettingsDoc & { _id: string }> {
  await dbConnect();
  const settings = (await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $setOnInsert: { _id: APP_SETTINGS_ID } },
    { upsert: true, returnDocument: "after" }
  ).lean()) as AppSettingsDoc & { _id: string };

  // One-shot upgrade of a never-edited legacy default body (see
  // LEGACY_DEFAULT_EMAIL_BODIES). Matching the old text in the filter keeps it
  // idempotent and stops it from clobbering a concurrent admin edit.
  if (LEGACY_DEFAULT_EMAIL_BODIES.includes(settings.emailTemplateBody)) {
    const upgraded = await AppSettingsModel.findOneAndUpdate(
      { _id: APP_SETTINGS_ID, emailTemplateBody: settings.emailTemplateBody },
      { $set: { emailTemplateBody: DEFAULT_EMAIL_BODY } },
      { returnDocument: "after" }
    ).lean();
    if (upgraded) return upgraded as AppSettingsDoc & { _id: string };
  }

  return settings;
}
