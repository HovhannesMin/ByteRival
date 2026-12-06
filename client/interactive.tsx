import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from 'lucide-react'
import { uid } from './api'
import { useTranslation } from './i18n'
import { QuestionCode, QuizMedia, UploadInput } from './ui'
import { codeLanguages, difficulties, type GameState, type Interaction, type PublicQuestion, type Question } from '../shared/model'

export const interactiveTitles = { puzzle: 'Code Puzzle', typed: 'Type the Answer', match: 'Match the Pairs' } as const
export function newInteraction(kind: Interaction['kind']): Interaction {
  if (kind === 'typed') return { kind, accepted: [''], caseSensitive: true, collapseSpaces: false }
  const newItem = () => ({ id: uid(), text: '' })
  const items = Array.from({ length: 3 }, newItem)
  if (kind === 'puzzle') return { kind, items, sequences: [items.map((item) => item.id)] }
  const right = Array.from({ length: 3 }, newItem)
  return { kind, left: items, right, pairs: items.map((item, index) => [item.id, right[index].id]) }
}
function moved<T>(list: T[], from: number, to: number) {
  if (to < 0 || to >= list.length || from === to) return list
  const copy = [...list]
  copy.splice(to, 0, copy.splice(from, 1)[0])
  return copy
}

export function QuestionMetadata({ question, update }: { question: Question; update: (q: Question) => void }) {
  const { t } = useTranslation()
  return <div className="form-stack question-metadata">
    <label>{t('Topic')}<input maxLength={100} value={question.topic ?? ''} onChange={(e) => update({ ...question, topic: e.target.value })} /></label>
    <label>{t('Tags (comma-separated)')}<input defaultValue={question.tags?.join(', ')} maxLength={480}
      onBlur={(e) => update({ ...question, tags: [...new Set(e.target.value.split(',').map((tag) => tag.trim().slice(0, 40)).filter(Boolean))].slice(0, 12) })} /></label>
    <label>{t('Difficulty')}<select value={question.difficulty ?? 'unspecified'} onChange={(e) => update({ ...question, difficulty: e.target.value as Question['difficulty'] })}>
      {difficulties.map((level) => <option key={level} value={level}>{t(level)}</option>)}</select></label>
  </div>
}

export function InteractiveEditor({ question, update }: { question: Question; update: (q: Question) => void }) {
  const { t } = useTranslation()
  const value = question.interaction
  if (!value) return null
  const save = (interaction: Interaction) => update({ ...question, interaction })
  const language = <label>{t('Programming language')}<select value={question.language ?? 'Plain text'}
    onChange={(e) => update({ ...question, language: e.target.value as Question['language'] })}>
    {codeLanguages.map((lang) => <option key={lang}>{lang}</option>)}
  </select></label>
  if (value.kind === 'typed') return <section className="interactive-editor form-stack">
    <h3>{t('Accepted answers')}</h3>
    {value.accepted.map((answer, i) => <div className="inline-input" key={i}>
      <input aria-label={t('Accepted answer {0}', i + 1)} value={answer} maxLength={500}
        onChange={(e) => save({ ...value, accepted: value.accepted.map((a, j) => j === i ? e.target.value : a) })} />
      <button type="button" className="icon-button" aria-label={t('Remove answer')} disabled={value.accepted.length === 1}
        onClick={() => save({ ...value, accepted: value.accepted.filter((_, j) => j !== i) })}><X size={16} /></button>
    </div>)}
    <button type="button" className="button secondary" disabled={value.accepted.length >= 12}
      onClick={() => save({ ...value, accepted: [...value.accepted, ''] })}>{t('Add accepted answer')}</button>
    <label className="checkbox-label"><input type="checkbox" checked={value.caseSensitive}
      onChange={(e) => save({ ...value, caseSensitive: e.target.checked })} /> {t('Match letter case')}</label>
    <label className="checkbox-label"><input type="checkbox" checked={value.collapseSpaces}
      onChange={(e) => save({ ...value, collapseSpaces: e.target.checked })} /> {t('Collapse internal whitespace')}</label>
    {language}
  </section>
  if (value.kind === 'puzzle') {
    const sorted = value.sequences[0].map((id) => value.items.find((item) => item.id === id)!)
    const order = (from: number, to: number) => save({ ...value, sequences: [moved(value.sequences[0], from, to), ...value.sequences.slice(1)] })
    return <section className="interactive-editor form-stack">
      {language}
      <h3>{t('Correct order')}</h3>
      {sorted.map((item, index) => <div className="interactive-item" key={item.id}>
        <label>{t('Code item {0}', index + 1)}
          <textarea className="monospace" rows={2} maxLength={500} value={item.text}
            onChange={(e) => save({ ...value, items: value.items.map((line) => line.id === item.id ? { ...line, text: e.target.value } : line) })} />
        </label>
        <MoveControls index={index} length={sorted.length} move={order} />
        <button type="button" className="icon-button" aria-label={t('Remove item')} disabled={sorted.length <= 2}
          onClick={() => save({ ...value, items: value.items.filter((line) => line.id !== item.id),
            sequences: value.sequences.map((sequence) => sequence.filter((id) => id !== item.id)) })}><X size={16} /></button>
      </div>)}
      <button type="button" className="button secondary" disabled={sorted.length >= 8} onClick={() => {
        const item = { id: uid(), text: '' }
        save({ ...value, items: [...value.items, item], sequences: value.sequences.map((sequence) => [...sequence, item.id]) })
      }}><Plus size={16} />{t('Add code item')}</button>
      <AlternativeOrders key={value.items.map((item) => item.id).join(',')} value={value} save={save} />
    </section>
  }
  const editItem = (side: 'left' | 'right', id: string, patch: Partial<Extract<Interaction, { kind: 'match' }>['left'][number]>) =>
    save({ ...value, [side]: value[side].map((item) => item.id === id ? { ...item, ...patch } : item) })
  const labels = [...value.left, ...value.right].map((item) => item.text.trim().toLowerCase())
  const duplicate = value.left.some((_, i) => labels[i] && labels.slice(0, value.left.length).indexOf(labels[i]) !== i)
    || value.right.some((_, i) => { const right = labels.slice(value.left.length); return right[i] && right.indexOf(right[i]) !== i })
  return <section className="interactive-editor form-stack">
    <h3>{t('Correct pairs')}</h3>
    {value.pairs.map(([left, right], index) => <div className="match-editor-row" key={left}>
      {(['left', 'right'] as const).map((side) => {
        const item = value[side].find((item) => item.id === (side === 'left' ? left : right))!
        return <div className="form-stack" key={side}>
          <label>{t(side === 'left' ? 'Left item {0}' : 'Right item {0}', index + 1)}<input maxLength={500} value={item.text}
            onChange={(e) => editItem(side, item.id, { text: e.target.value })} /></label>
          <details><summary>{t('Item image')}</summary>
            <UploadInput label={t('Item image')} value={item.image} onChange={(image) => editItem(side, item.id, { image })} />
            {item.image && <label>{t('Accessible description')}<input maxLength={300} value={item.imageAlt ?? ''}
              onChange={(e) => editItem(side, item.id, { imageAlt: e.target.value })} /></label>}
          </details>
        </div>
      })}
      <MoveControls index={index} length={value.pairs.length} move={(from, to) => save({ ...value, pairs: moved(value.pairs, from, to) })} />
      <button type="button" className="icon-button" aria-label={t('Remove pair')} disabled={value.pairs.length <= 2}
        onClick={() => save({ ...value, pairs: value.pairs.filter(([id]) => id !== left),
          left: value.left.filter((item) => item.id !== left), right: value.right.filter((item) => item.id !== right) })}><X size={16} /></button>
    </div>)}
    {duplicate && <p role="status">{t('Some items in the same column have identical labels.')}</p>}
    <button type="button" className="button secondary" disabled={value.pairs.length >= 8} onClick={() => {
      const left = { id: uid(), text: '' }, right = { id: uid(), text: '' }
      save({ ...value, left: [...value.left, left], right: [...value.right, right], pairs: [...value.pairs, [left.id, right.id]] })
    }}><Plus size={16} />{t('Add pair')}</button>
  </section>
}

function AlternativeOrders({ value, save }: { value: Extract<Interaction, { kind: 'puzzle' }>; save: (value: Interaction) => void }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState(false)
  const primary = value.sequences[0]
  const current = value.sequences.slice(1).map((sequence) => sequence.map((id) => primary.indexOf(id) + 1).join(' ')).join('\n')
  function apply() {
    if (draft === undefined) return
    const alternatives = draft.trim() ? draft.trim().split(/\n+/u).map((line) => line.trim().split(/\s+/u).map(Number)) : []
    const valid = alternatives.length <= 7 && alternatives.every((line) =>
      line.length === primary.length && new Set(line).size === primary.length && line.every((n) => Number.isInteger(n) && n > 0 && n <= primary.length))
    setError(!valid)
    if (valid) {
      save({ ...value, sequences: [primary, ...alternatives.map((line) => line.map((n) => primary[n - 1]))] })
      setDraft(undefined)
    }
  }
  return <div className="form-stack">
    <label>{t('Accepted alternative orders')}<textarea rows={2} maxLength={500} value={draft ?? current}
      onChange={(e) => setDraft(e.target.value)} onBlur={apply} /></label>
    <small>{t('Use one order per line, with item numbers separated by spaces. Include any other valid orders.')}</small>
    {error && <p role="alert">{t('Each alternative must contain every item number exactly once.')}</p>}
  </div>
}

function MoveControls({ index, length, move }: { index: number; length: number; move: (from: number, to: number) => void }) {
  const { t } = useTranslation()
  return <div className="move-controls">
    <button type="button" className="icon-button" disabled={!index} aria-label={t('Move item {0} up', index + 1)}
      onClick={() => move(index, index - 1)}><ArrowUp size={18} /></button>
    <button type="button" className="icon-button" disabled={index === length - 1} aria-label={t('Move item {0} down', index + 1)}
      onClick={() => move(index, index + 1)}><ArrowDown size={18} /></button>
  </div>
}

export function InteractionSolution({ value, selected, language }: {
  value: Interaction; selected?: string[]; language?: Question['language']
}) {
  const { t } = useTranslation()
  if (value.kind === 'typed') return <div className="interactive-reveal">
    {selected?.length ? <p>{t('Your answer')} <code>{selected[0]}</code></p> : null}
    <p>{t('Accepted answers')}</p><ul>{value.accepted.map((answer, index) => <li key={index}><code>{answer}</code></li>)}</ul>
  </div>
  if (value.kind === 'puzzle') return <div className="interactive-reveal">
    {value.sequences.map((sequence, index) => <div key={index}>
      <strong>{t(index === 0 ? 'Correct order' : 'Accepted alternative')}</strong>
      <QuestionCode language={language} code={sequence.map((id) => value.items.find((item) => item.id === id)?.text).join('\n')} />
    </div>)}
    {selected?.length ? <><strong>{t('Your answer')}</strong>
      <QuestionCode language={language} code={selected.map((id) => value.items.find((item) => item.id === id)?.text).join('\n')} /></> : null}
  </div>
  return <div className="interactive-reveal">
    <strong>{t('Correct pairs')}</strong>
    {selected && <p>{t('{0} of {1} pairs matched', value.pairs.filter(([left, right]) => selected.includes(left + ':' + right)).length, value.pairs.length)}</p>}
    <ol className="reveal-pairs">{value.pairs.map(([left, right]) => {
      const l = value.left.find((item) => item.id === left)!
      const r = value.right.find((item) => item.id === right)!
      const matched = selected?.includes(left + ':' + right)
      return <li key={left}><MatchItem item={l} /><span aria-hidden="true">↔</span><MatchItem item={r} />
        {selected && <small>{t(matched ? 'Correct' : 'Incorrect')}</small>}</li>
    })}</ol>
  </div>
}
function MatchItem({ item }: { item: { text: string; image?: string | null; imageAlt?: string } }) {
  const { t } = useTranslation()
  return <span>{item.text}{item.image && <QuizMedia src={item.image} alt={item.imageAlt || item.text || t('Answer illustration')} />}</span>
}

export function InteractivePlay({ state, q, disabled, host, submit, editable = false, selected }: {
  state: { id: string; me?: Pick<NonNullable<GameState['me']>, 'selected'>; reveal?: Pick<NonNullable<GameState['reveal']>, 'interaction'> };
  q: PublicQuestion; disabled: boolean; host: boolean; submit?: (answer: string[]) => void
  editable?: boolean; selected?: string[]
}) {
  const { t } = useTranslation()
  const value = q.interaction!
  const storage = 'qa.draft.' + state.id + '.' + q.id
  const [draft, setDraft] = useState<string[]>(() => {
    try {
      const saved: unknown = editable ? null : JSON.parse(sessionStorage.getItem(storage) ?? 'null')
      if (Array.isArray(saved) && saved.every((part) => typeof part === 'string')) return saved
    } catch { /* browsers may restrict storage */ }
    return value.kind === 'puzzle' ? value.items.map((item) => item.id) : []
  })
  const [left, setLeft] = useState('')
  const moving = useRef(-1)
  const composing = useRef(false)
  const [composition, setComposition] = useState<string>()
  const saved = state.me?.selected ?? selected ?? draft
  const puzzleList = useRef<HTMLOListElement>(null)
  const puzzlePositions = useRef(new Map<string, number>())
  const puzzleOrder = value.kind === 'puzzle' ? (host || !saved.length ? value.items.map((item) => item.id) : saved) : []
  const orderKey = puzzleOrder.join(',')
  useLayoutEffect(() => {
    const list = puzzleList.current
    if (!editable || !list || window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.dataset.motion === 'reduced') return
    const next = new Map<string, number>()
    const animations: Animation[] = []
    for (const item of list.querySelectorAll<HTMLElement>('[data-puzzle-item]')) {
      const id = item.dataset.puzzleItem!
      const top = item.offsetTop
      const previous = puzzlePositions.current.get(id)
      next.set(id, top)
      if (previous !== undefined && previous !== top) animations.push(item.animate(
        [{ transform: 'translateY(' + (previous - top) + 'px)' }, { transform: 'translateY(0)' }],
        { duration: 180, easing: 'ease-out' },
      ))
    }
    puzzlePositions.current = next
    return () => animations.forEach((animation) => animation.cancel())
  }, [editable, orderKey])
  function update(list: string[]) {
    if (editable) { submit?.(list); return }
    setDraft(list)
    try { sessionStorage.setItem(storage, JSON.stringify(list)) } catch { /* storage is optional */ }
  }
  if (state.reveal?.interaction) return <InteractionSolution value={state.reveal.interaction} selected={state.me?.selected} language={q.language} />
  if (value.kind === 'typed') return host ? <p>{t('Students type their answer on their own devices.')}</p> :
    <form className="interactive-play form-stack" onSubmit={(event) => {
      event.preventDefault()
      if (!editable && !composing.current && !disabled && saved[0]?.trim()) submit?.(saved)
    }}>
      <label>{t('Your answer')}<input value={composition ?? saved[0] ?? ''} maxLength={500} autoComplete="off" spellCheck={false} autoCapitalize="off"
        readOnly={disabled} onCompositionStart={(event) => {
          composing.current = true
          setComposition(event.currentTarget.value)
        }} onCompositionEnd={(event) => {
          composing.current = false
          setComposition(undefined)
          if (!disabled) update([event.currentTarget.value])
        }}
        onKeyDown={(event) => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || composing.current)) event.preventDefault() }}
        onChange={(event) => composing.current ? setComposition(event.target.value) : update([event.target.value])} /></label>
      {!editable && !state.me?.selected && <button className="button arena-primary" disabled={disabled || !saved[0]?.trim()}>{t('Submit answer')}</button>}
    </form>
  if (value.kind === 'puzzle') {
    const order = puzzleOrder
    const move = (from: number, to: number) => { if (!disabled && !host && from >= 0) update(moved(order, from, to)) }
    return <div className="interactive-play form-stack"><ol className="puzzle-order" ref={puzzleList}>
      {order.map((id, index) => {
        const item = value.items.find((item) => item.id === id)
        if (!item) return null
        return <li className="interactive-item" key={id} data-puzzle-item={id} draggable={!disabled && !host} onDragStart={(event) => {
          moving.current = index
          event.dataTransfer.setData('text/plain', id)
        }} onDragOver={(event) => { if (!disabled && !host) event.preventDefault() }} onDrop={(event) => {
          event.preventDefault()
          move(moving.current, index)
          moving.current = -1
        }}><GripVertical aria-hidden="true" size={18} /><QuestionCode language={q.language} code={item.text} />
          {!disabled && !host && <MoveControls index={index} length={order.length} move={move} />}</li>
      })}
    </ol>
    {!editable && !host && !state.me?.selected && <button type="button" className="button arena-primary" disabled={disabled}
      onClick={() => submit?.(order)}>{t('Submit puzzle')}</button>}</div>
  }
  const match = new Map(saved.map((entry) => entry.split(':') as [string, string]))
  const numberFor = (side: 'left' | 'right', id: string) => {
    const key = side === 'left' ? id : [...match].find(([, right]) => right === id)?.[0]
    return key && match.has(key) ? value.left.findIndex((item) => item.id === key) + 1 : undefined
  }
  return <div className="interactive-play form-stack">
    <p>{t('Choose a left item, then its partner. Select a matched left item again to clear it.')}</p>
    <div className="match-columns">{(['left', 'right'] as const).map((side) => <div className="form-stack" key={side}>
      <strong>{t(side === 'left' ? 'Left items' : 'Right items')}</strong>
      {value[side].map((item) => <button type="button" className="button match-option" key={item.id}
        data-paired={Boolean(numberFor(side, item.id))}
        aria-pressed={side === 'left' ? item.id === left : Boolean(numberFor(side, item.id))}
        disabled={disabled || host || (side === 'right' && !left)} onClick={() => {
          if (side === 'left') {
            if (left === item.id) { match.delete(left); update([...match].map(([a, b]) => a + ':' + b)); setLeft('') }
            else setLeft(item.id)
          } else {
            for (const [a, b] of match) if (b === item.id) match.delete(a)
            match.set(left, item.id)
            setLeft('')
            update([...match].map(([a, b]) => a + ':' + b))
          }
        }}>
        <MatchItem item={item} /> {numberFor(side, item.id) && <b className="match-number">{numberFor(side, item.id)}</b>}
      </button>)}</div>)}</div>
    {!editable && !host && !state.me?.selected && <button type="button" className="button arena-primary" disabled={disabled || match.size !== value.left.length}
      onClick={() => submit?.(saved)}>{t('Submit matches')}</button>}
  </div>
}
