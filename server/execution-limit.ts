import { Problem } from './db'

// An individual retry limit must never allow one participant to void the match.
export class LearnerExecutionLimit extends Problem {
  constructor(){super(429,'The code execution limit has been reached. Please try again later.')}
}
