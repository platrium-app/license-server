import type { Period } from "../store/schema.ts"

const DAY = 86_400_000

/** How long a license still works after what is paid for. */
const EXTRA_DAYS: Record<Period, number> = { month: 14, year: 30 }

/** A signed license can't be taken back, so none is valid for longer than this. */
const MAX_DAYS = 45

export const addDays = (from: Date, days: number) => new Date(from.getTime() + days * DAY)

/** Until when a license works that is issued now, or null if that would be over already. */
export function endOf(paidUntil: Date, period: Period, now: Date, issuerEndsAt: Date): Date | null {
  const end = Math.min(
    addDays(paidUntil, EXTRA_DAYS[period]).getTime(),
    addDays(now, MAX_DAYS).getTime(),
    issuerEndsAt.getTime(),
  )
  return end > now.getTime() ? new Date(end) : null
}
