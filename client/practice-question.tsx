import { useState } from 'react'
import type { AnswerInput, AnswerReceipt } from '../shared/answer-policy'
import { AnswerSaveStatus, PartialFeedback, useAnswerDraft, type AnswerDraft } from './answer-draft'
import { shapes, type Interaction, type PublicQuestion } from '../shared/model'
import type { PracticeState } from '../shared/practice'
import { useTranslation } from './i18n'
import { InteractivePlay } from './interactive'
import { Countdown } from './practice-effects'
import { QuestionCode, QuizMedia } from './ui'

type QuestionState = Pick<PracticeState, 'id' | 'phase' | 'mode' | 'index' | 'total' | 'deadline' | 'serverTime' | 'question' | 'selected' | 'reveal' | 'answerPolicy' | 'draft'>

const imageFor = (url: string | null | undefined, room: string, type: 'practice' | 'guest') => url ? url + '?' + type + '=' + room : url

export function attachMedia(q: PublicQuestion, room: string, kind: 'practice' | 'guest' = 'practice'): PublicQuestion {
  const match = q.interaction?.kind === 'match' ? {
    ...q.interaction,
    left: q.interaction.left.map((item) => ({ ...item, image: imageFor(item.image, room, kind) })),
    right: q.interaction.right.map((item) => ({ ...item, image: imageFor(item.image, room, kind) })),
  } : q.interaction
  return { ...q, image: imageFor(q.image, room, kind), answers: q.answers.map((answer) => ({ ...answer, image: imageFor(answer.image, room, kind) })), interaction: match }
}
export function solution(value: Interaction | undefined, room: string, kind: 'practice' | 'guest' = 'practice') {
  if (value?.kind !== 'match') return value
  return { ...value, left: value.left.map((item) => ({ ...item, image: imageFor(item.image, room, kind) })),
    right: value.right.map((item) => ({ ...item, image: imageFor(item.image, room, kind) })) }
}
type QuestionProps = {
  state: QuestionState; busy: boolean; submit: (selected: string[]) => void; timeout: () => void
  media?: 'practice' | 'guest'; seconds?: number
  save: (update: AnswerInput) => Promise<AnswerReceipt>
}
export function PracticeQuestion(props: QuestionProps) {
  return props.state.answerPolicy === 2 ? <EditablePracticeQuestion {...props} /> : <PracticeAnswers {...props} />
}
function EditablePracticeQuestion(props: QuestionProps) {
  const { state, save } = props
  const draft = useAnswerDraft({ question: state.question!.id, round: state.index,
    active: state.phase === 'question', saved: state.draft, send: save })
  return <PracticeAnswers {...props} draft={draft} />
}
function PracticeAnswers({ state, busy, submit, timeout, media = 'practice', seconds, draft }: QuestionProps & { draft?: AnswerDraft }) {
  const { t } = useTranslation()
  const q = attachMedia(state.question!, state.id, media)
  const [choices, setChoices] = useState<string[]>([])
  const disabled = state.phase !== 'question' || (!draft && (busy || Boolean(state.selected)))
  const update = draft?.change ?? submit
  const current = state.phase === 'question' ? draft?.selected ?? state.selected ?? choices : state.selected ?? []
  const reveal = state.reveal && { ...state.reveal, interaction: solution(state.reveal.interaction, state.id, media) }
  return <section className="panel universe-card universe-question" data-phase={state.phase}>
    <div className="universe-tools">
      <strong>{t('Question')} {state.index + 1}/{state.total}</strong>
      {state.phase === 'question' && state.deadline !== null && <Countdown deadline={state.deadline} serverTime={state.serverTime}
        duration={(seconds ?? q.seconds) * 1000} lightning={state.mode === 'lightning'} timeout={timeout} />}
    </div>
    <h2>{q.text}</h2>{q.image && <QuizMedia src={q.image} alt={q.imageAlt ?? ''} caption={q.caption} />}
    {q.code && <QuestionCode code={q.code} language={q.language} />}
    {q.interaction
      ? <InteractivePlay state={{ id: state.id, me: { selected: state.selected }, reveal }} q={q} disabled={disabled} host={false} submit={update} editable={Boolean(draft)} selected={draft?.selected} />
      : <div className="universe-answers">{q.answers.map((answer) => {
        const selected = current.includes(answer.id)
        const correct = reveal?.correct.includes(answer.id)
        const wrong = Boolean(reveal?.yourCorrect === false && selected && !correct)
        return <button key={answer.id} aria-pressed={selected} data-color={answer.canonicalIndex} className={'universe-answer' + (correct ? ' correct' : wrong ? ' wrong' : '')}
          disabled={disabled} onClick={() => {
            if (q.type !== 'multiple') { update([answer.id]); return }
            const next = selected ? current.filter((a) => a !== answer.id) : [...current, answer.id]
            if (draft) update(next)
            else setChoices(next)
          }}>
          <span aria-hidden="true">{shapes[answer.canonicalIndex] ?? '•'}</span>
          <span>{answer.text}{answer.code && <QuestionCode code={answer.code} language={q.language} inline />}{correct && <small> · {t('Correct')}</small>}{wrong && <small> · {t('Your answer was incorrect')}</small>}
          {answer.image && <QuizMedia src={answer.image} alt={answer.imageAlt ?? ''} caption={answer.caption} />}</span>
        </button>
      })}</div>}
    {!draft && q.type === 'multiple' && !disabled && <button className="button primary" disabled={!choices.length} onClick={() => submit(choices)}>{t('Submit answer')}</button>}
    {draft && state.phase === 'question' && <AnswerSaveStatus draft={draft} />}
    {reveal && draft && <p>{t(state.selected?.length ? 'Time is up. Your answer is locked.' : 'Time is up. No answer was saved.')}</p>}
    {!draft && state.selected && state.phase === 'question' && <p role="status">{t('Answer locked')}</p>}
    {reveal && <p className="practice-feedback" data-correct={reveal.partial ? undefined : reveal.yourCorrect}
      data-partial={Boolean(reveal.partial)} role="status">{reveal.partial ? <PartialFeedback partial={reveal.partial} />
        : t(state.selected ? (reveal.yourCorrect === undefined ? 'Answer recorded' : reveal.yourCorrect ? 'Correct' : 'Incorrect') : 'Time is up')}
      {reveal.explanation && ' · ' + reveal.explanation}</p>}
  </section>
}
