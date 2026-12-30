export class RunnerMissingError extends Error {
  readonly code = 'RUNNER_MISSING'
  readonly command: string
  constructor(command: string, cause?: unknown) {
    super(`Runner executable could not be started: ${command}`, cause === undefined ? undefined : { cause })
    this.name = 'RunnerMissingError'
    this.command = command
  }
}

export class ProfileError extends Error {
  readonly code = 'INVALID_PROFILE'
  constructor(message: string) {
    super(message)
    this.name = 'ProfileError'
  }
}
