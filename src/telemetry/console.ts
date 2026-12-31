import type { Attributes, Telemetry } from "./telemetry.ts"

/**
 * One line of JSON for each event. Cloudflare indexes the fields and can send them on over
 * OTLP, and CloudWatch reads the same lines from a Lambda, so there is no SDK in between.
 * Names are those of OpenTelemetry where it has one.
 */
export class ConsoleTelemetry implements Telemetry {
  readonly #common: Attributes

  constructor(common: Attributes = {}) {
    this.#common = common
  }

  info(event: string, attributes?: Attributes) {
    console.log(this.#line("INFO", event, attributes))
  }

  warn(event: string, attributes?: Attributes) {
    console.warn(this.#line("WARN", event, attributes))
  }

  error(event: string, error: unknown, attributes?: Attributes) {
    const known = error instanceof Error
    console.error(
      this.#line("ERROR", event, {
        ...attributes,
        "exception.type": known ? error.name : typeof error,
        "exception.message": known ? error.message : String(error),
        "exception.stacktrace": known ? error.stack : undefined,
      }),
    )
  }

  #line(severity: string, event: string, attributes: Attributes = {}): string {
    return JSON.stringify({ severity_text: severity, "event.name": event, ...this.#common, ...attributes })
  }
}
