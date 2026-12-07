import { studentPreviewDatabase } from '../shared/student-preview'
import { sendRegistrationCode } from './account-email'

export function localVerificationPreview() {
  return process.env.NODE_ENV === 'development' && process.env.BYTERIVAL_LOCAL_EMAIL_PREVIEW === '1'
    && process.env.DATABASE_BACKEND === 'sqlite' && process.env.DATABASE_PATH === studentPreviewDatabase
}

export async function sendVerificationEmail(email: string, code: string, expires: number): Promise<string | undefined> {
  if (localVerificationPreview()) return code
  await sendRegistrationCode(email, code, expires)
}
