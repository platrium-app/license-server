// Writes openapi.json. With "--check" it only says whether that is up to date.
import { readFileSync, writeFileSync } from "node:fs"
import { createApp, describeApi } from "../src/http/app.ts"
import type { Services } from "../src/http/context.ts"

// Nothing is called, so there is nothing to put in.
const text = `${JSON.stringify(describeApi(createApp({ trials: {} } as Services)), null, 2)}\n`
if (!process.argv.includes("--check")) {
  writeFileSync("openapi.json", text)
} else if (readFileSync("openapi.json", "utf8") !== text) {
  console.error('openapi.json is old. Run "npm run openapi".')
  process.exit(1)
}
