import { useId, useState, type ClipboardEvent } from 'react'
import { useTranslation } from './i18n'

export const pinLength = 6
const digits = (value: string) => value.replace(/[^0-9]/g, '').slice(0, pinLength)

export function SegmentedPinInput({ pin, setPin, invalid, describedBy }: {
  pin: string; setPin: (value: string) => void; invalid: boolean; describedBy?: string
}) {
  const { t } = useTranslation()
  const id = useId()
  const [selectedStart, setSelectedStart] = useState(0)
  const [selectedEnd, setSelectedEnd] = useState(0)
  const position = (field: HTMLInputElement) => {
    setSelectedStart(field.selectionStart ?? pin.length)
    setSelectedEnd(field.selectionEnd ?? pin.length)
  }
  function paste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault()
    const field = event.currentTarget
    const selection = digits(event.clipboardData.getData('text'))
    if (!selection) return
    const start = field.selectionStart ?? pin.length
    const end = field.selectionEnd ?? start
    const next = selection.length === pinLength ? selection : digits(pin.slice(0, start) + selection + pin.slice(end))
    const caret = selection.length === pinLength ? pinLength : Math.min(next.length, start + selection.length)
    setPin(next)
    field.value = next
    field.setSelectionRange(caret, caret)
    position(field)
  }

  return <div className="neural-form-field">
    <label htmlFor={id}>{t('Game PIN')}</label>
    <div className="neural-pin" data-complete={pin.length === pinLength} data-invalid={invalid}>
      <input id={id} name="pin" type="text" className="pin-input" value={pin} required
        pattern="[0-9]{6}" inputMode="numeric" autoComplete="off"
        aria-describedby={describedBy} aria-invalid={invalid || undefined}
        onFocus={(event) => position(event.currentTarget)}
        onSelect={(event) => position(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.shiftKey || (event.key !== 'Home' && event.key !== 'End')) return
          event.preventDefault()
          const caret = event.key === 'Home' ? 0 : pin.length
          event.currentTarget.setSelectionRange(caret, caret)
          position(event.currentTarget)
        }}
        onClick={(event) => {
          const field = event.currentTarget
          if (event.detail !== 1 || field.selectionStart !== field.selectionEnd) return
          const bounds = field.getBoundingClientRect()
          const requested = Math.floor((event.clientX - bounds.left) * pinLength / bounds.width + .5)
          const caret = Math.max(0, Math.min(pin.length, requested))
          field.setSelectionRange(caret, caret)
          position(field)
        }}
        onPaste={paste} onChange={(event) => {
          const field = event.currentTarget
          const raw = field.value
          const next = digits(raw)
          if (raw !== next) {
            const caret = digits(raw.slice(0, field.selectionStart ?? raw.length)).length
            field.value = next
            field.setSelectionRange(caret, caret)
          }
          setPin(next)
          position(field)
        }} />
      <div className="neural-pin-cells" aria-hidden="true">
        {Array.from({ length: pinLength }, (_, index) => <span key={index} className="neural-pin-cell"
          data-caret={index === Math.min(selectedStart, pinLength - 1)}
          data-highlighted={index >= selectedStart && index < selectedEnd}
          data-filled={Boolean(pin[index])}>{pin[index] ? <b key={pin[index]}>{pin[index]}</b> : '–'}</span>)}
      </div>
    </div>
  </div>
}
