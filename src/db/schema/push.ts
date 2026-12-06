import { sql } from "drizzle-orm";
import { boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sessions, users } from "./auth";
import { createdAt } from "./columns";

// Phone notifications (Web Push, see src/modules/push). A browser that allows them gives an address at
// its push service (Google, Mozilla, Apple, Microsoft) and two keys; messages to it are encrypted for
// that browser alone. A subscription belongs to the session it was made in: signing out (or a revoked
// session) deletes it, so a shared device stops getting someone's notifications.
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    // "Android · Chrome", from the browser's user agent when it was turned on (the agent isn't kept).
    label: text("label").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

// What a person wants on their devices; no row means both on. `reminded_keys` are the tasks the last
// daily reminder spoke of, so the next one is sent only when something new is waiting.
export const pushSettings = pgTable("push_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  activity: boolean("activity").notNull().default(true),
  reminders: boolean("reminders").notNull().default(true),
  remindedKeys: text("reminded_keys")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  remindedAt: timestamp("reminded_at", { withTimezone: true }),
});
