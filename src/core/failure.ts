/** Why something can't be done. The code is for programs and never changes, the message is for people. */
export class Failure extends Error {
  readonly status: 400 | 401 | 404 | 409 | 429
  readonly code: string

  constructor(status: Failure["status"], code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
