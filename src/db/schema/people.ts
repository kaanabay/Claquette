import { customType, pgTable, text } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { updatedAt } from "./columns";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

// Profile photos: one per person, cut square and made small (256 px) in the browser before upload, so
// a row is a few dozen kilobytes. Shown to whoever may see the person's profile (`/api/avatars/<id>`);
// `users.avatar_version` names the current one, so pages link it without reading this table.
export const avatars = pgTable("avatars", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  image: bytea("image").notNull(),
  /** image/webp, image/jpeg or image/png (checked against the bytes on upload). */
  contentType: text("content_type").notNull(),
  updatedAt: updatedAt(),
});
