import { z } from 'zod'
import { identifiers, quizSchema, type QuizStatus } from './model'

export const publicationAccessSchema = z.strictObject({
  official: z.boolean(),
  registeredSolo: z.boolean(),
  guest: z.boolean(),
  studentLive: z.strictObject({ enabled: z.boolean(), guests: z.boolean() }).optional(),
  groups: z.array(z.strictObject({ group: identifiers, solo: z.boolean(), private: z.boolean() }))
    .refine((groups) => new Set(groups.map((group) => group.group)).size === groups.length, 'Choose each group once.'),
})

export const publicationRequest = z.discriminatedUnion('published', [
  z.strictObject({ published: z.literal(false) }),
  z.strictObject({ published: z.literal(true), quiz: quizSchema.optional(), access: publicationAccessSchema.optional() }),
])

export type PublicationAccess = z.infer<typeof publicationAccessSchema>
export type PublicationInfo = PublicationAccess & {
  rankingMode: import('./ranking').RankingMode; title: string;
  version: string | null; publishedAt: number | null; course: string; pending: boolean
}
export type PublicationResult = { status: QuizStatus; publication: PublicationInfo }
