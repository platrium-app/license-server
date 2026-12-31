import { bodyLimit } from "hono/body-limit"
import { HTTPException } from "hono/http-exception"
import { Failure } from "../core/failure.ts"
import { router, type Services } from "./context.ts"
import { planRoutes } from "./routes/plans.ts"
import { subscriptionRoutes } from "./routes/subscriptions.ts"
import { trialRoutes } from "./routes/trials.ts"
import { webhookRoutes } from "./routes/webhooks.ts"

const MAX_BODY = 256 * 1024

/** The whole server, which knows nothing about where it runs. */
export function createApp(services: Services) {
  const app = router()
  const tooLarge = () => {
    throw new Failure(400, "INVALID", "The request is too large.")
  }
  app.use(bodyLimit({ maxSize: MAX_BODY, onError: tooLarge }))
  app.get("/health", (c) => c.json({ ok: true, issuer_ends_at: services.issuerEndsAt.toISOString() }))
  app.route("/", planRoutes(services))
  app.route("/", trialRoutes(services))
  app.route("/", subscriptionRoutes(services))
  app.route("/", webhookRoutes(services))

  const header = (name: string, description: string) =>
    ({ type: "apiKey", in: "header", name, description }) as const
  const { registerComponent } = app.openAPIRegistry
  const security = registerComponent.bind(app.openAPIRegistry, "securitySchemes")
  security("installation", header("Platrium-Installation", "The license request of the installation."))
  security("time", header("Platrium-Time", "Now, in RFC 3339. It may be off by five minutes."))
  security(
    "signature",
    header(
      "Platrium-Signature",
      "Ed25519 with the key of the installation, in base64url without padding, over these lines: platrium_call_v1, the method, the path, Platrium-Time and the body, with \\n between them.",
    ),
  )

  app.notFound((c) => c.json({ code: "NOT_FOUND", message: "There is nothing here." }, 404))
  app.onError((error, c) => {
    if (error instanceof Failure) return c.json({ code: error.code, message: error.message }, error.status)
    if (error instanceof HTTPException)
      return c.json({ code: "INVALID", message: error.message }, error.status)
    services.telemetry.error("request.failed", error, {
      "http.request.method": c.req.method,
      "url.path": c.req.path,
    })
    return c.json({ code: "INTERNAL", message: "Something went wrong. Try again later." }, 500)
  })
  return app
}

/** The description of the API, which openapi.json is a copy of. */
export const describeApi = (app: ReturnType<typeof createApp>) =>
  app.getOpenAPI31Document({
    openapi: "3.1.0",
    info: { title: "Platrium License Server", version: "1" },
    servers: [{ url: "https://license.platrium.org" }],
  })
