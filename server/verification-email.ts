import { studentPreviewDatabase } from '../shared/student-preview'
import { sendRegistrationCode } from './account-email'

export async function sendVerificationEmail(email: string, code: string): Promise<string | undefined> {
  if (process.env.NODE_ENV === 'development' && process.env.BYTERIVAL_LOCAL_EMAIL_PREVIEW === '1'
    && process.env.DATABASE_BACKEND === 'sqlite' && process.env.DATABASE_PATH === studentPreviewDatabase) return code
  await sendRegistrationCode(email, code)
}
