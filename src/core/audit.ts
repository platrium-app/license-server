import type { Installation } from "../store/schema.ts"

export type Action =
  "trial.started" | "checkout.started" | "subscription.created" | "subscription.changed" | "license.issued"

/** Something that happened. No names, addresses or whole licenses in the details. */
export interface AuditEvent {
  action: Action
  /** Who did it. */
  actor: "installation" | "stripe"
  installation?: Installation
  subscription?: string
  license?: string
  details?: Record<string, string | number | boolean | null>
}
