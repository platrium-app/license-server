export type Attributes = Record<string, string | number | boolean | null | undefined>

/** Where the server says what it does. Another destination is another implementation of this. */
export interface Telemetry {
  info(event: string, attributes?: Attributes): void
  warn(event: string, attributes?: Attributes): void
  error(event: string, error: unknown, attributes?: Attributes): void
}
