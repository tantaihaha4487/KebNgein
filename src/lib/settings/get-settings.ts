import { dbConnect } from "@/lib/db/connect";
import { AppSettingsModel, APP_SETTINGS_ID, type AppSettingsDoc } from "@/lib/db/models";

/** Reads the singleton AppSettings doc, creating it with defaults on first access. */
export async function getSettings(): Promise<AppSettingsDoc & { _id: string }> {
  await dbConnect();
  const settings = (await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $setOnInsert: { _id: APP_SETTINGS_ID } },
    { upsert: true, returnDocument: "after" }
  ).lean()) as AppSettingsDoc & { _id: string };

  return settings;
}
