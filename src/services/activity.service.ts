import type { ActivityAction } from "../config/constants";
import type { AuthUser } from "../middleware/auth";
import { ActivityLog } from "../models";

/**
 * Records an administrative action (who, what, when, previous and new value).
 * Called after the change succeeded. A failure here is logged loudly but does not undo the change.
 */
export async function logActivity(
  actor: Pick<AuthUser, "id" | "name">,
  action: ActivityAction,
  previousValue: string,
  newValue: string,
  params?: Record<string, string | number>,
): Promise<void> {
  try {
    await ActivityLog.create({
      action,
      ...(params ? { params } : {}),
      adminId: actor.id,
      adminName: actor.name,
      previousValue: previousValue.slice(0, 300),
      newValue: newValue.slice(0, 300),
    });
  } catch (err) {
    console.error("[audit] FAILED to write activity log entry", action, err);
  }
}
