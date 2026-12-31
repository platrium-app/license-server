import { and, desc, eq } from "drizzle-orm"
import type { BatchItem } from "drizzle-orm/batch"
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1"
import type { AuditEvent } from "../core/audit.ts"
import type { Identity } from "../license/request.ts"
import type { Telemetry } from "../telemetry/telemetry.ts"
import {
  auditEvents,
  type Installation,
  installations,
  licenses,
  type Subscription,
  subscriptions,
  type Trial,
  trials,
} from "./schema.ts"

type Write = BatchItem<"sqlite">

/** Everything that is kept. Nothing else talks to the database. */
export class Store {
  readonly #db: DrizzleD1Database
  readonly #telemetry: Telemetry

  constructor(database: D1Database, telemetry: Telemetry) {
    this.#db = drizzle(database)
    this.#telemetry = telemetry
  }

  /** Saves changes together with what happened, or none of it, and then tells the telemetry. */
  async commit(event: AuditEvent, ...writes: Write[]): Promise<void> {
    const at = new Date().toISOString()
    const { installation, details = {}, ...rest } = event
    await this.#db.batch([
      this.#db.insert(auditEvents).values({
        ...rest,
        at,
        installation: installation?.id,
        installationId: installation?.installationId,
        details,
      }),
      ...writes,
    ])
    this.#telemetry.info(event.action, {
      "platrium.actor": event.actor,
      "platrium.installation.id": installation?.installationId,
      "platrium.subscription.id": event.subscription,
      "platrium.license.id": event.license,
      ...Object.fromEntries(Object.entries(details).map(([k, v]) => [`platrium.${k}`, v])),
    })
  }

  async installation({ installation, installationKey }: Identity): Promise<Installation | undefined> {
    const [row] = await this.#db
      .select()
      .from(installations)
      .where(
        and(eq(installations.installationId, installation), eq(installations.publicKey, installationKey)),
      )
    return row
  }

  async installationById(id: string): Promise<Installation | undefined> {
    const [row] = await this.#db.select().from(installations).where(eq(installations.id, id))
    return row
  }

  /** Does nothing if another call was faster. */
  async addInstallation(row: Installation): Promise<void> {
    await this.#db.insert(installations).values(row).onConflictDoNothing()
  }

  async seen(id: string, version: string, at: Date): Promise<void> {
    await this.#db
      .update(installations)
      .set({ version, lastSeenAt: at.toISOString() })
      .where(eq(installations.id, id))
  }

  async trial(installationId: string): Promise<Trial | undefined> {
    const [row] = await this.#db.select().from(trials).where(eq(trials.installationId, installationId))
    return row
  }

  addTrial(row: Trial): Write {
    return this.#db.insert(trials).values(row)
  }

  async subscription(id: string): Promise<Subscription | undefined> {
    const [row] = await this.#db.select().from(subscriptions).where(eq(subscriptions.id, id))
    return row
  }

  /** The subscriptions of an installation, the newest first. */
  async subscriptionsOf(installation: string): Promise<Subscription[]> {
    return this.#db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.installation, installation))
      .orderBy(desc(subscriptions.createdAt))
  }

  saveSubscription(row: Subscription): Write {
    const { id, installation, createdAt, ...changes } = row
    return this.#db
      .insert(subscriptions)
      .values(row)
      .onConflictDoUpdate({ target: subscriptions.id, set: changes })
  }

  addLicense(row: typeof licenses.$inferInsert): Write {
    return this.#db.insert(licenses).values(row)
  }
}
