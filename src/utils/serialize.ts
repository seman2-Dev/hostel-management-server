import type { Role } from "../config/constants";

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  residentId?: string;
  mustChangePassword: boolean;
}

interface UserLike {
  _id: unknown;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  residentId?: unknown;
  mustChangePassword?: boolean;
}

/** Only these fields ever leave the server for a user – never the password hash or lock state. */
export function toPublicUser(u: UserLike): PublicUser {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    active: u.active,
    ...(u.residentId ? { residentId: String(u.residentId) } : {}),
    mustChangePassword: Boolean(u.mustChangePassword),
  };
}
