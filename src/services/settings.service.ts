import { DEFAULT_SETTINGS } from "../config/constants";
import { Settings, type ISettings } from "../models";

export type SettingsData = Omit<ISettings, "key" | "lastRolloverDate">;

/** Returns the single settings document, creating it with the official defaults on first use. */
export async function getSettings(): Promise<SettingsData> {
  const doc = await Settings.findOneAndUpdate(
    { key: "singleton" },
    { $setOnInsert: { key: "singleton", ...DEFAULT_SETTINGS, lastRolloverDate: null } },
    { upsert: true, new: true, lean: true, setDefaultsOnInsert: true },
  );
  const { key: _key, lastRolloverDate: _last, ...rest } = doc as ISettings & { _id: unknown };
  const { _id: _id, createdAt: _c, updatedAt: _u, ...data } = rest as typeof rest & { _id?: unknown; createdAt?: unknown; updatedAt?: unknown };
  return data as SettingsData;
}
