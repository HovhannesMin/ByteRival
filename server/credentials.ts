import { randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'

const scrypt = promisify(derive)
const expectedFormat = /^[a-f0-9]{32}:[a-f0-9]{128}$/
const dummy = '0'.repeat(32) + ':' + '0'.repeat(128)
export const accountEmail = z.email().max(200).transform((value) => value.toLowerCase())
export const accountPassword = z.string().min(12).max(128)
export const currentPassword = z.string().min(1).max(128)
export const capability = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const passwordFields = { password: accountPassword, confirmPassword: accountPassword }
export const samePassword = (input: { password: string; confirmPassword: string }) => input.password === input.confirmPassword

export async function digestPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await scrypt(password, salt, 64) as Buffer).toString('hex')
}
export async function matchesPassword(password: string, digest?: string) {
  const valid = Boolean(digest && expectedFormat.test(digest))
  const [salt, expected] = (valid ? digest! : dummy).split(':')
  const check = await scrypt(password, salt, 64) as Buffer
  return timingSafeEqual(check, Buffer.from(expected, 'hex')) && valid
}
