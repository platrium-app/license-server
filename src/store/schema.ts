import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { Billing } from "../license/license.ts"

// The tables as migrations/ makes them, which also says what they are for.

export const installations = sqliteTable("installations", {
  id: text().primaryKey(),
  installationId: text("installation_id").notNull(),
  publicKey: text("public_key").notNull(),
  version: text(),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
})

export const trials = sqliteTable("trials", {
  installationId: text("installation_id").primaryKey(),
  installation: text().notNull(),
  customer: text().notNull(),
  startedAt: text("started_at").notNull(),
  endsAt: text("ends_at").notNull(),
})

export const subscriptions = sqliteTable("subscriptions", {
  id: text().primaryKey(),
  installation: text().notNull(),
  customerId: text("customer_id").notNull(),
  customer: text().notNull(),
  plan: text().notNull(),
  billing: text().$type<Billing>().notNull(),
  period: text().$type<Period>().notNull(),
  users: integer(),
  state: text().$type<SubscriptionState>().notNull(),
  paidUntil: text("paid_until").notNull(),
  cancelsAt: text("cancels_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
})

export const licenses = sqliteTable("licenses", {
  id: text().primaryKey(),
  installation: text().notNull(),
  subscription: text(),
  customer: text().notNull(),
  plan: text().notNull(),
  trial: integer({ mode: "boolean" }).notNull(),
  billing: text().$type<Billing>().notNull(),
  users: integer(),
  issuedAt: text("issued_at").notNull(),
  paidUntil: text("paid_until").notNull(),
  endsAt: text("ends_at").notNull(),
})

export const auditEvents = sqliteTable("audit_events", {
  id: integer().primaryKey({ autoIncrement: true }),
  at: text().notNull(),
  action: text().notNull(),
  actor: text().notNull(),
  installation: text(),
  installationId: text("installation_id"),
  subscription: text(),
  license: text(),
  details: text({ mode: "json" }).$type<Record<string, unknown>>().notNull(),
})

export type Period = "month" | "year"
export type SubscriptionState = "active" | "past_due" | "cancelled"
export type Installation = typeof installations.$inferSelect
export type Subscription = typeof subscriptions.$inferSelect
export type Trial = typeof trials.$inferSelect
