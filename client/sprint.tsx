import { sprintAttempts } from '../shared/sprint'
import { battleSeats, type Language, type Status } from '../shared/judge'
import { judgeLanguages } from '../shared/learning-code'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { io } from 'socket.io-client'
import { ArrowLeft, ArrowRight, Clock, Flag, Lock, Radio, Trophy, CheckCircle2 } from 'lucide-react'
import type { Lobby, Mode, Sprint } from '../shared/sprint'
import { useResource } from './state'
import { api } from './api'
import { useTranslation } from './i18n'
import { AuroraHero } from './aurora-experience'
import { useProgress, StatusMark } from './problem-progress'
import { Desk } from './code-study'
import './sprint.css'
type Role = 'student' | 'lecturer'
const root = '/learning/sprints/'
function words(hy: boolean) {
  const phases: Record<string, string> = {
    lobby: 'Սպասասրահ',
    running: 'Ընթացքում է',
    countdown: 'Հետհաշվարկ',
    judging: 'Ստուգվում է',
    finished: 'Ավարտված',
    cancelled: 'Չեղարկված',
  }
  return {
    t: (en: string, am: string) => (hy ? am : en),
    phase: (x: string) => (hy ? phases[x] || x : x),
    name: (p: { title: string; hy: string }) => (hy ? p.hy : p.title),
  }
}
function useWords() {
  return words(useTranslation().language === 'hy')
}
export default function SprintPage({ role }: { role: Role }) {
  const { id } = useParams(),
    teacher = role === 'lecturer',
    path = teacher ? '/sprints' : '/student/sprints'
  const { t } = useWords()
  return (
    <div className="br-study sprint">
      <Link to={id ? path : teacher ? '/universe' : '/student/universe'}>
        <ArrowLeft size={17} />
        {id ? t('Competitions', 'Մրցույթներ') : 'Code Universe'}
      </Link>
      {id ? <Live key={id} id={id} role={role} path={path} /> : <Setup role={role} path={path} />}
    </div>
  )
}
function Setup({ role, path }: { role: Role; path: string }) {
  const { t, phase, name } = useWords(),
    go = useNavigate(),
    [params] = useSearchParams(),
    teacher = role === 'lecturer'
  const { data, error } = useResource<Lobby>(root + role)
  const personal=useProgress(role)
  function personalRecord(version:string){
    const entry=personal.data?.versions.find(p=>p.version===version)
    return entry && personal.bySlug.get(entry.slug)
  }
  const engine = useResource<Status>('/learning/judge/' + role)
  const [code, enable] = useState(params.get('judge') === '1'),
    [mystery, hide] = useState(false),
    [languages, allow] = useState<Language[]>(['Python', 'C', 'C++'])
  const [challenge, add] = useState<{ version: string; points: number }[]>([]),
    [filter, search] = useState('')
  const [mode, modeTo] = useState<Mode>('duel'),
    [group, pick] = useState(''),
    [requested, size] = useState(4),
    [minutes, time] = useState(10)
  const [title, label] = useState(t('Algorithm sprint', 'Ալգորիթմների մրցույթ')),
    [tasks, choose] = useState([0]),
    [chain, sequence] = useState(false)
  const [pin, enter] = useState((params.get('pin') || '').slice(0, 6)),
    [team, join] = useState(1),
    [err, fail] = useState(''),
    [busy, wait] = useState(false)
  const [custom, author] = useState(false),
    [draft, edit] = useState({
      title: '',
      text: '',
      input: '',
      answer: '',
      points: 250,
    })
  const limit = code ? (engine.data ? battleSeats(engine.data.cfg) : 4) : 6
  const capacities = Array.from({length: limit}, (_, i) => i + 1)
    .filter(n => mode === 'teams' ? n >= 4 && n % 2 === 0 : n >= 2)
  const capacity = capacities.includes(requested) ? requested : (capacities.at(-1) ?? 4)
  async function launch(action: string) {
    wait(true)
    fail('')
    try {
      const body =
        action === 'join'
          ? { pin, team }
          : {
              title,
              mode,
              capacity: mode === 'duel' ? 2 : capacity,
              minutes,
              chain,
              group: teacher ? group || data?.groups[0]?.id : '',
              tasks: code ? [] : tasks,
              judged: code ? { languages, mystery, tasks: challenge } : undefined,
              custom: !code && custom ? draft : undefined,
            }
      const r = await api<{ id: string }>(root + role + '/' + action, 'POST', body)
      go(path + '/' + r.id)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (!data) return <p role="status">{error || '…'}</p>
  return (
    <>
      <AuroraHero
        scene="code"
        title={t('Live competitions', 'Ուղիղ մրցույթներ')}
        description={
          code
            ? t(
                'Submit code to check it against public and private cases.',
                'Ուղարկեք ծրագիրը։ ByteRival-ը ստուգում է բաց և թաքնված դեպքերը։',
              )
            : t(
                'Write a program, run it on your device and submit three outputs. Only the numbers are checked. Practice points stay separate from grades.',
                'Գրեք ծրագիր, գործարկեք ձեր սարքում և ուղարկեք երեք արդյունքը։ Ստուգվում են միայն թվերը։ Միավորները չեն ազդում գնահատականների վրա։',
              )
        }
      />
      {!teacher && (
        <form
          className="bs-line sp-panel"
          onSubmit={(e) => {
            e.preventDefault()
            void launch('join')
          }}
        >
          <label>
            PIN
            <input
              required
              value={pin}
              inputMode="numeric"
              maxLength={6}
              pattern="[0-9]{6}"
              onChange={(e) => enter(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <label>
            {t('Team (team mode only)', 'Թիմ (միայն թիմային խաղում)')}
            <select value={team} onChange={(e) => join(+e.target.value)}>
              <option value="1">Mint</option>
              <option value="2">Lavender</option>
            </select>
          </label>
          <button className="bs-main" disabled={busy}>
            {t('Join competition', 'Միանալ մրցույթին')} <ArrowRight size={16} />
          </button>
        </form>
      )}
      <Link to={(teacher?'/code-battle':'/student/code-battle')+'?classic=1'}>{t('Classic battle history','Նախկին մրցույթներ')}</Link>
      {err && <p role="alert">{err}</p>}
      <details className="sp-panel" open={!pin}>
        <summary>{t('Create competition', 'Ստեղծել մրցույթ')}</summary>
        <form
          className="sp-grid"
          onSubmit={(e) => {
            e.preventDefault()
            void launch('create')
          }}
        >
          <div className="bs-bar">
            {(['duel', 'teams', 'solo'] as const).map((m, i) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => {
                  if (m === 'duel') add(challenge.slice(0, 1))
                  modeTo(m)
                  size(4)
                  if (m === 'duel') {
                    author(false)
                    choose([0])
                  }
                }}
              >
                {
                  [
                    t('Duel · 1v1', 'Մենամարտ · 1v1'),
                    t('Team battle', 'Թիմային մրցույթ'),
                    t('Individual tournament', 'Անհատական մրցույթ'),
                  ][i]
                }
              </button>
            ))}
          </div>
          <div className="sp-fields">
            <label>
              {t('Title', 'Անվանում')}
              <input
                required
                minLength={2}
                maxLength={80}
                value={title}
                onChange={(e) => label(e.target.value)}
              />
            </label>
            {teacher && (
              <label>
                {t('Class group', 'Խումբ')}
                <select
                  required
                  value={group || data.groups[0]?.id || ''}
                  onChange={(e) => pick(e.target.value)}
                >
                  {data.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {mode !== 'duel' && (
              <label>
                {t('Players', 'Մասնակիցներ')}
                <select value={capacity} onChange={(e) => size(+e.target.value)}>
                  {capacities.map((n) => (
                    <option value={n} key={n}>
                      {mode === 'teams' ? n / 2 + ' vs ' + n / 2 : n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {t('Minutes', 'Րոպեներ')}
              <input
                type="number"
                min={1}
                max={60}
                value={minutes}
                required
                onChange={(e) => time(+e.target.value)}
              />
            </label>
          </div>
          <div className="bs-bar">
            <button type="button" aria-pressed={!code} onClick={() => { enable(false); if (requested > 6) size(4) }}>
              {t('Three outputs', 'Երեք արդյունք')}
            </button>
            <button type="button" aria-pressed={code} onClick={() => enable(true)}>
              Online Judge
            </button>
            <small>
              {engine.data?.ready
                ? 'WASI · ' + battleSeats(engine.data.cfg) + ' ' + t('seats', 'տեղ')
                : engine.data?.reason || engine.error}
            </small>
          </div>
          {code ? (
            <section className="sp-grid">
              {teacher && <ValidateTask refresh={engine.refresh} />}
              <div className="bs-bar">
                {judgeLanguages.map((l) => (
                  <button
                    type="button"
                    key={l}
                    aria-pressed={languages.includes(l)}
                    onClick={() =>
                      allow(languages.includes(l) ? languages.filter((v) => l !== v) : [...languages, l])
                    }
                  >
                    {l}
                  </button>
                ))}
                <button type="button" aria-pressed={mystery} onClick={() => hide(!mystery)}>
                  {t('Mystery cards', 'Գաղտնի խնդիրներ')}
                </button>
              </div>
              <input
                aria-label="Filter challenges"
                placeholder={t('Title, difficulty or topic', 'Վերնագիր, բարդություն կամ թեմա')}
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
              <select
                aria-label="Choose challenge"
                value=""
                onChange={(e) => {
                  const v = engine.data?.catalog.find((c) => c.version === e.target.value)
                  if (v)
                    add([
                      ...(mode === 'duel' ? [] : challenge),
                      {
                        version: v.version,
                        points: v.difficulty === 'easy' ? 100 : v.difficulty === 'medium' ? 250 : 500,
                      },
                    ])
                }}
              >
                <option value="">{t('Choose challenges', 'Ընտրեք խնդիրներ')}</option>
                {engine.data?.catalog
                  .filter((c) =>
                    [c.title, c.difficulty, c.topic]
                      .join(' ')
                      .toLowerCase()
                      .includes(filter.toLowerCase()),
                  )
                  .map((c) => (
                    <option
                      key={c.version}
                      value={c.version}
                      disabled={challenge.length >= 10 || challenge.some((v) => v.version === c.version)}
                    >
                      {personalRecord(c.version)?.accepted?'✓ ':''}{c.difficulty} · {c.title}
                    </option>
                  ))}
              </select>
              {challenge.map((v) => (
                <div className="bs-line" key={v.version}>
                  {!!personalRecord(v.version)?.accepted&&<StatusMark record={personalRecord(v.version)}/>}
                  <b>{engine.data?.catalog.find((c) => c.version === v.version)?.title}</b>
                  <input
                    type="number"
                    min={50}
                    max={2000}
                    aria-label="Points"
                    value={v.points}
                    onChange={(e) =>
                      add(challenge.map((x) => (x === v ? { ...v, points: +e.target.value } : x)))
                    }
                  />
                  <button type="button" onClick={() => add(challenge.filter((x) => x !== v))}>
                    ×
                  </button>
                </div>
              ))}
            </section>
          ) : (
            <>
              <h3>
                {t('Choose challenges', 'Ընտրեք խնդիրներ')} · {tasks.length + Number(custom)}
              </h3>
              <div className="sp-cards">
                {data.rounds.map((c, i) => (
                  <button
                    type="button"
                    key={i}
                    disabled={mode !== 'duel' && tasks.length >= 10 && !tasks.includes(i)}
                    aria-pressed={tasks.includes(i)}
                    onClick={() => {
                      if (mode === 'duel') {
                        choose([i])
                        author(false)
                      } else choose(tasks.includes(i) ? tasks.filter((n) => n !== i) : [...tasks, i])
                    }}
                  >
                    <span>
                      {tasks.includes(i) ? tasks.indexOf(i) + 1 + '. ' : ''}
                      {name(c)}
                    </span>
                    <b>+{c.points}</b>
                  </button>
                ))}
              </div>
              {teacher && (
                <>
                  <label className="sp-check">
                    <input
                      type="checkbox"
                      checked={custom}
                      onChange={(e) => {
                        author(e.target.checked)
                        if (mode === 'duel') choose(e.target.checked ? [] : [0])
                      }}
                    />
                    {t('Add my own challenge', 'Ավելացնել իմ խնդիրը')}
                  </label>
                  {custom && (
                    <div className="sp-grid">
                      <small>
                        {t(
                          'Give three cases, one per line. Each should start with the array length followed by its values. The three correct integers stay private.',
                          'Տվեք երեք օրինակ՝ ամեն մեկը առանձին տողով։ Սկզբում գրեք զանգվածի երկարությունը, հետո տարրերը։ Ճիշտ երեք թվերը գաղտնի են։',
                        )}
                      </small>
                      {(['title', 'text', 'input', 'answer'] as const).map((field, i) => (
                        <label key={field}>
                          {
                            [
                              t('Task title', 'Խնդրի անվանում'),
                              t('Instructions', 'Պայման'),
                              t('Input cases', 'Մուտքային տվյալներ'),
                              t('Expected outputs (three integers)', 'Սպասվող երեք ամբողջ թվերը'),
                            ][i]
                          }
                          <textarea
                            placeholder={
                              field === 'input'
                                ? '3 1 2 3\n2 5 9\n4 2 2 2 2'
                                : field === 'answer'
                                  ? '6 14 8'
                                  : undefined
                            }
                            rows={field === 'input' ? 4 : 2}
                            required
                            value={draft[field]}
                            onChange={(e) => edit({ ...draft, [field]: e.target.value })}
                          />
                        </label>
                      ))}
                      <label>
                        {t('Points', 'Միավորներ')}
                        <input
                          type="number"
                          min={50}
                          max={1000}
                          value={draft.points}
                          onChange={(e) => edit({ ...draft, points: +e.target.value })}
                        />
                      </label>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {mode !== 'duel' && (
            <label className="sp-check">
              <input type="checkbox" checked={chain} onChange={(e) => sequence(e.target.checked)} />
              {t('Unlock in order', 'Բացել հերթականությամբ')}
            </label>
          )}
          <small>
            {t(
              sprintAttempts(mode, capacity) + ' attempts per side per problem. Points, then solve count, then earliest final solve. First Blood is cosmetic. Lobbies expire in 30 minutes.',
              'Յուրաքանչյուր խնդրի համար կողմն ունի ' + sprintAttempts(mode, capacity) + ' փորձ։ Հաշվվում են միավորները, հետո լուծվածների քանակը, ապա վերջին լուծման ժամանակը։ Առաջին լուծման համար բոնուս չկա։ Մուտքը փակվում է 30 րոպեից։',
            )}
          </small>
          {code && mode !== 'duel' && capacity > 6 && (
            <small>
              {t(
                'Solutions are checked one at a time. Ranking uses the submission time, even if judging finishes after the timer.',
                'Լուծումները ստուգվում են հերթով։ Դասակարգման համար հաշվի է առնվում ուղարկելու պահը, նույնիսկ եթե ստուգումն ավարտվի ժամանակը լրանալուց հետո։',
              )}
            </small>
          )}
          {teacher && !data.groups.length && (
            <p>{t('Create an active group first.', 'Նախ ստեղծեք ակտիվ խումբ։')}</p>
          )}
          <button
            disabled={
              busy ||
              (code
                ? !challenge.length ||
                  !languages.length ||
                  !engine.data?.ready ||
                  (mode === 'duel' ? limit < 2 : capacity > limit)
                : !tasks.length && !custom) ||
              (teacher && !data.groups.length)
            }
            className="bs-main"
          >
            {t('Open lobby', 'Բացել սպասասրահը')} <Radio size={17} />
          </button>
      {err && <p role="alert">{err}</p>}
        </form>
      </details>
      <h2>{t('My competitions', 'Իմ մրցույթները')}</h2>
      {data.history.map((r) => (
        <Link className="sp-panel bs-line" key={r.id} to={path + '/' + r.id}>
          <strong>{r.title}</strong>
          <small>
            {phase(r.phase)} · {new Date(r.created).toLocaleString()}
          </small>
          <ArrowRight size={16} />
        </Link>
      ))}
      {!data.history.length && (
        <small>
          {t(
            'Your rooms and final standings will appear here.',
            'Այստեղ կերևան ձեր սենյակներն ու վերջնական արդյունքները։',
          )}
        </small>
      )}
    </>
  )
}
function Invite({ pin }: { pin: string }) {
  const link = location.origin + '/student/sprints?pin=' + pin
  const [qr, set] = useState('')
  useEffect(() => {
    let active = true
    void import('qrcode')
      .then((m) => m.default.toDataURL(link, { width: 240, margin: 3 }))
      .then((src) => {
        if (active) set(src)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [link])
  return (
    <div className="bs-line sp-panel">
      <div>
        <small>PIN</small>
        <h1>{pin}</h1>
        <a href={link}>{link}</a>
      </div>
      {qr && <img src={qr} width={130} height={130} alt="QR" />}
    </div>
  )
}
function Timer({ r }: { r: Sprint }) {
  const [time, set] = useState(r.now)
  useEffect(() => {
    const origin = performance.now()
    set(r.now)
    const timer = setInterval(() => set(r.now + performance.now() - origin), 300)
    return () => clearInterval(timer)
  }, [r.now])
  const left = Math.max(0, Math.ceil(((r.phase === 'countdown' ? r.start : r.end) || 0) - time))
  const seconds = Math.ceil(left / 1000)
  return (
    <strong className="bs-bar">
      <Clock size={18} />
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </strong>
  )
}
function Standings({ r }: { r: Sprint }) {
  const { t, name } = useWords()
  return (
    <section className="sp-grid sp-panel">
      <div className="bs-line">
        <h2>
          <Trophy size={20} /> {t('Standings', 'Դասակարգում')}
        </h2>
        {r.frozen && <b>{t('Frozen', 'Սառեցված')}</b>}
      </div>
      {r.scores.map((a) => (
        <div key={a.key} className={'bs-line sp-rank ' + (a.rank === 1 && a.count ? 'sp-gold' : '')}>
          <b>
            #{a.rank} · {a.name}
          </b>
          <span>
            {a.count}/{r.cards.length}
          </span>
          <strong>
            {a.points} {t('pts', 'միավոր')}
          </strong>
        </div>
      ))}
      {r.events.length > 0 && <h3>{t('Solve history', 'Լուծումների պատմություն')}</h3>}
      {[...r.events].reverse().map((e) => (
        <small key={e.side + ':' + e.card}>
          {e.first && '⚡ First Blood · '}
          {r.members.find((m) => m.key === e.by)?.name} · {name(r.cards[e.card])} · +{e.points} ·{' '}
          {(e.at / 1000).toFixed(1)}s
        </small>
      ))}
    </section>
  )
}
function PersonalResults({r,role}:{r:Sprint;role:Role}) {
  const {data,bySlug}=useProgress(role)
  const {t,name}=useWords()
  const entries=r.cards.flatMap(card=>{
    const problem=data?.versions.find(p=>p.version===card.open?.version)
    return problem?[{card,slug:problem.slug}]:[]
  })
  if(!entries.length)return null
  return <section className="sp-panel sp-grid"><b>{t('My Progress','Իմ առաջընթացը')}</b>
    {entries.map(({slug,card})=><Link key={card.open?.version} to={(role==='student'?'/student':'')+'/universe/'+slug}>
      <StatusMark label record={bySlug.get(slug)}/> · {name(card)}
    </Link>)}
  </section>
}
function Live({ id, role, path }: { id: string; role: Role; path: string }) {
  const go = useNavigate(),
    { t, name, phase } = useWords()
  const base = root + role + '/' + id
  const { data: r, error, refresh } = useResource<Sprint>(base, 0, true)
  const [selected, pick] = useState(0),
    [outputs, set] = useState<Record<number, string>>({}),
    [message, say] = useState('')
  const [err, fail] = useState(''),
    [feedback, status] = useState(''),
    [link, share] = useState(''),
    [busy, wait] = useState(false)
  const done = r?.phase === 'finished' || r?.phase === 'cancelled'
  useEffect(() => {
    if (done) return
    const socket = io('/sprints', { auth: { key: id, role } })
    let debounce: number | undefined
    function sync() {
      if (!debounce)
        debounce = window.setTimeout(() => {
          debounce = undefined
          refresh()
        }, 200 + Math.random() * 350)
    }
    socket.on('refresh', sync).on('connect', sync)
    const tick = window.setInterval(sync, 12000 + Math.random() * 3000)
    return () => {
      socket.disconnect()
      clearInterval(tick)
      clearTimeout(debounce)
    }
  }, [id, role, done, refresh])
  useEffect(() => {
    if (!r || done || r.phase === 'judging') return
    const boundary = r.phase === 'countdown' ? r.start : r.end
    if (!boundary) return
    const timeout = setTimeout(refresh, Math.max(100, boundary - r.now + 100))
    return () => clearTimeout(timeout)
  }, [r, refresh, done])
  async function send(op: string) {
    if (busy) return
    wait(true)
    fail('')
    status('')
    try {
      if (op === 'rematch') {
        const next = await api<{ id: string }>(base + '/rematch', 'POST', {})
        go(path + '/' + next.id)
        return
      }
      const reply = await api<{ watch?: string; correct?: boolean }>(base, 'POST', {
        op,
        ...(op === 'announce'
          ? { message }
          : op === 'submit'
            ? {
                card: selected,
                message: outputs[selected] || '',
                request: crypto.randomUUID(),
              }
            : {}),
      })
      if (op === 'leave') {
        go(path)
        return
      }
      if (reply.watch) share(location.origin + '/sprint-watch/' + id + '#' + reply.watch)
      if (op === 'revoke') share('')
      if (op === 'announce') say('')
      if (reply.correct !== undefined)
        status(
          reply.correct
            ? t('Correct!', 'Ճիշտ է։')
            : t('Wrong output. Check all three lines.', 'Սխալ արդյունք։ Ստուգեք երեք տողերն էլ։'),
        )
      refresh()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (!r) return <p role="status">{error || '…'}</p>
  const lobby = r.phase === 'lobby',
    running = r.phase === 'running',
    teacher = role === 'lecturer'
  const me = r.members.find((p) => p.key === r.mine),
    c = r.cards[selected],
    task = c?.open
  const button = (op: string, text: string, primary = false) => (
    <button
      className={primary ? 'bs-main' : ''}
      type="button"
      disabled={busy}
      onClick={() => void send(op)}
    >
      {text}
    </button>
  )
  return (
    <>
      <header className="sp-heading bs-line">
        <div>
          <small>
            {phase(r.phase)} · {r.minutes} {t('min', 'րոպե')} · {r.mode}
          </small>
          <h1>{r.title}</h1>
        </div>
        {running || r.phase === 'countdown' ? <Timer r={r} /> : <Flag />}
      </header>
      {r.announcement && (
        <p className="sp-panel" role="status">
          {r.announcement}
        </p>
      )}
      {r.host &&
        r.languages &&
        r.phase === 'finished' &&
        button('rematch', t('Rematch', 'Կրկին մրցել'), true)}
      {lobby && r.pin && <Invite pin={r.pin} />}
      {lobby && (
        <div className="sp-panel sp-grid">
          <h2>
            {t('Lobby', 'Սպասասրահ')} · {r.members.length}/{r.capacity}
          </h2>
          {r.members.map((p) => (
            <div key={p.key} className="bs-line">
              <b>
                {p.team ? (p.team === 1 ? 'Mint · ' : 'Lavender · ') : ''}
                {p.name}
              </b>
              <span>{p.ready ? '✓ ' + t('Ready', 'Պատրաստ') : t('Waiting', 'Սպասում է')}</span>
            </div>
          ))}
          <small>
            {r.languages
              ? 'Online Judge · ' + sprintAttempts(r.mode, r.capacity) + t(' attempts per side · ', ' փորձ յուրաքանչյուր կողմին · ') + r.languages.join(' / ')
              : t(
                  'Five attempts per side per problem. Run the code locally and submit three integers. Ranking uses points, then solve count, then time of the last solve.',
                  'Յուրաքանչյուր կողմը մեկ խնդրի համար ունի 5 փորձ։ Կոդը գործարկեք ձեր սարքում և ուղարկեք երեք ամբողջ թիվ։ Հաշվվում են միավորները, լուծումների քանակն ու վերջին լուծման ժամանակը։',
                )}
          </small>
          {r.chain && (
            <small>{t('Challenges unlock in sequence.', 'Խնդիրները բացվում են հերթականությամբ։')}</small>
          )}
          <div className="bs-bar">
            {me &&
              button(
                'ready',
                me.ready ? t('Not ready', 'Դեռ պատրաստ չեմ') : t('Ready', 'Պատրաստ եմ'),
                !me.ready,
              )}
            {me && !r.host && button('leave', t('Leave', 'Դուրս գալ'))}
            {r.host && button('start', t('Start countdown', 'Սկսել հետհաշվարկը'), true)}
            {r.host && button('cancel', t('Cancel room', 'Չեղարկել սենյակը'))}
          </div>
        </div>
      )}
      {r.host && r.phase !== 'cancelled' && (
        <details className="sp-panel" open={teacher && !done}>
          <summary>{t('Host controls', 'Կառավարման վահանակ')}</summary>
          <div className="sp-grid">
            <div className="bs-bar">
              {button('share', t('New spectator link', 'Դիտորդի նոր հղում'))}
              {button('revoke', t('Revoke link', 'Անջատել հղումը'))}
              {teacher &&
                running &&
                button(
                  r.frozen ? 'unfreeze' : 'freeze',
                  r.frozen
                    ? t('Reveal scores', 'Ցույց տալ միավորները')
                    : t('Freeze standings', 'Սառեցնել աղյուսակը'),
                )}
              {teacher && running && (
                <button
                  disabled={busy}
                  onClick={() => {
                    if (confirm(t('End this competition now?', 'Ավարտե՞լ մրցույթը հիմա։')))
                      void send('finish')
                  }}
                >
                  {t('End now', 'Ավարտել հիմա')}
                </button>
              )}
            </div>
            {link && (
              <>
                <a href={link} target="_blank" rel="noreferrer">
                  {link}
                </a>
                <small>
                  {t(
                    'Anyone with the link can see aliases, scores and announcements.',
                    'Հղմամբ տեսանելի են կեղծանունները, միավորներն ու հայտարարությունները։',
                  )}
                </small>
              </>
            )}
            {teacher && !done && (
              <div className="bs-bar">
                <input
                  aria-label={t('Announcement', 'Հայտարարություն')}
                  maxLength={160}
                  placeholder={t('Visible to viewers too', 'Տեսանելի է նաև դիտորդներին')}
                  value={message}
                  onChange={(e) => say(e.target.value)}
                />
                {button('announce', t('Announce', 'Հայտարարել'))}
              </div>
            )}
          </div>
        </details>
      )}
      {err && <p role="alert">{err}</p>}
      {done && (
        <>
          <Standings r={r} />
          {r.phase==='finished'&&r.languages&&<PersonalResults r={r} role={role}/>}
          <Link to={path}>
            {t('New competition', 'Նոր մրցույթ')} <ArrowRight size={17} />
          </Link>
        </>
      )}
      {r.phase !== 'cancelled' && (
        <>
          <div className="sp-cards">
            {r.cards.map((v, i) => (
              <button
                type="button"
                key={i}
                aria-pressed={i === selected}
                disabled={!v.open}
                onClick={() => {
                  pick(i)
                  status('')
                  fail('')
                }}
              >
                {v.solved ? (
                  <CheckCircle2 size={18} />
                ) : v.locked ? (
                  <Lock size={16} />
                ) : (
                  <Flag size={16} />
                )}
                <span>
                  {name(v)}
                  <small>
                    {v.count} {t('solves', 'լուծում')}
                  </small>
                </span>
                <b>+{v.points}</b>
              </button>
            ))}
          </div>
          {task && (
            <article className="sp-panel sp-grid">
              <h2>{name(task)}</h2>
              <p>{name({ title: task.text, hy: task.am })}</p>
              {task.version ? (
                <>
                  <small>
                    {task.topic} · {task.difficulty}
                  </small>
                  {task.examples?.map((v, i) => (
                    <pre key={i}>
                      {v.input} → {v.output}
                    </pre>
                  ))}
                </>
              ) : (
                <small>
                  {t(
                    'Three cases. Each line starts with n, followed by n integers. Submit one result per line in the same order.',
                    'Երեք դեպք։ Ամեն տողում նախ տրված է n-ը, ապա n ամբողջ թիվ։ Յուրաքանչյուր տողի համար ուղարկեք մեկ արդյունք՝ նույն հերթականությամբ։',
                  )}
                </small>
              )}
              <pre>{task.input}</pre>
              {me && running && !c.solved && task.version && (
                <Desk
                  key={selected}
                  prefix={'sprint:' + id + ':' + me.key + ':' + selected}
                  ctx={{
                    room: id,
                    version: task.version,
                    role,
                    card: selected,
                    languages: r.languages,
                    examples: task.examples,
                  }}
                />
              )}
              {me && !task.version && running && !c.solved && (
                <form
                  className="bs-line"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void send('submit')
                  }}
                >
                  <label>
                    {t('Three outputs', 'Երեք արդյունքներ')}
                    <input
                      required
                      placeholder="12 34 56"
                      maxLength={80}
                      value={outputs[selected] || ''}
                      onChange={(e) => set({ ...outputs, [selected]: e.target.value })}
                    />
                  </label>
                  <small>
                    {5 - c.attempts} {t('attempts left', 'փորձ է մնացել')}
                  </small>
                  <button className="bs-main" disabled={busy || c.attempts >= 5}>
                    {t('Submit outputs', 'Ուղարկել արդյունքները')}
                  </button>
                </form>
              )}
              <p role="status">{c.solved ? '✓ ' + t('Solved', 'Լուծված') : feedback}</p>
              {me && !task.version && (
                <details>
                  <summary>{t('Write and download code', 'Գրել և ներբեռնել կոդը')}</summary>
                  <Desk key={selected} prefix={'sprint:' + id + ':' + me.key + ':' + selected} />
                </details>
              )}
            </article>
          )}
        </>
      )}
      {!!r.pending && (
        <p role="status">
          ⏳ {r.pending} · {t('Judging', 'Ստուգվում է')}
        </p>
      )}
      {r.reports && (
        <details className="sp-panel">
          <summary>{t('Submissions', 'Ուղարկված լուծումներ')}</summary>
          {r.reports.map((j, i) => (
            <p key={i}>
              {j.name} · #{j.card + 1} · {j.language} · {j.status}
            </p>
          ))}
          <a
            download="results.json"
            href={
              'data:application/json;charset=utf-8,' +
              encodeURIComponent(JSON.stringify({ scores: r.scores, submissions: r.reports }))
            }
          >
            Export JSON
          </a>
        </details>
      )}
      {!done && !lobby && <Standings r={r} />}
    </>
  )
}
export function SprintWatch() {
  const { id } = useParams(),
    { t, phase } = useWords()
  const [r, set] = useState<Sprint>(),
    [err, fail] = useState('')
  useEffect(() => {
    let active = true,
      handle: number
    async function load() {
      try {
        const value = await api<Sprint>(root + 'watch/' + id, 'POST', {
          token: location.hash.slice(1),
        })
        if (active) {
          set(value)
          fail('')
        }
      } catch (e) {
        if (active) {
          set(undefined)
          fail((e as Error).message)
        }
      }
      if (active) handle = window.setTimeout(load, 4000)
    }
    void load()
    return () => {
      active = false
      clearTimeout(handle)
    }
  }, [id])
  return (
    <main className="br-study sprint sp-watch">
      {r ? (
        <>
          <header className="sp-heading bs-line">
            <div>
              <small>ByteRival · {phase(r.phase)}</small>
              <h1>{r.title}</h1>
            </div>
            {['running', 'countdown'].includes(r.phase) && <Timer r={r} />}
            <button onClick={() => void document.documentElement.requestFullscreen?.()}>
              {t('Fullscreen', 'Ամբողջ էկրան')}
            </button>
          </header>
          {r.announcement && <h2>{r.announcement}</h2>}
          <Standings r={r} />
        </>
      ) : (
        <p>{err || '…'}</p>
      )}
    </main>
  )
}

function ValidateTask({ refresh }: { refresh: () => void }) {
  const base = '/learning/judge/lecturer'
  const { t } = useWords(),
    tasks = useResource<{ id: string; title: string }[]>(base + '/custom')
  const [problem, pick] = useState(''),
    [source, edit] = useState(''),
    [language, choose] = useState('Python'),
    [message, say] = useState(''),
    [job, key] = useState(''),
    [waiting, wait] = useState(false)
  useEffect(() => {
    if (!job) return
    let live = true,
      timer: number
    async function poll() {
      try {
        const x = await api<{ status: string }>(base + '/' + job)
        if (!live) return
        say(x.status)
        if (['Queued', 'Running'].includes(x.status)) timer = window.setTimeout(poll, 1250)
        else {
          key('')
          if (x.status === 'Accepted') {
            refresh()
            edit('')
          }
        }
      } catch (e) {
        if (live) {
          say((e as Error).message)
          key('')
        }
      }
    }
    void poll()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [job, refresh])
  async function verify() {
    wait(true)
    say('')
    try {
      key(
        (
          await api<{ id: string }>(base + '/custom', 'POST', {
            problem,
            source,
            language,
            request: crypto.randomUUID(),
          })
        ).id,
      )
    } catch (e) {
      say((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <details>
      <summary>{t('Validate a custom challenge', 'Ստուգել սեփական խնդիրը')}</summary>
      <div className="sp-grid">
        <Link to="/code-battle?classic=1">
          {t(
            'Create a problem with examples and private tests',
            'Ստեղծել խնդիր՝ օրինակներով ու փակ ստուգումներով',
          )}{' '}
          ↗
        </Link>
        <select aria-label="Custom problem" value={problem} onChange={(e) => pick(e.target.value)}>
          <option value="">—</option>
          {tasks.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <select
          aria-label="Reference language"
          value={language}
          onChange={(e) => choose(e.target.value)}
        >
          {judgeLanguages.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <label>
          {t('Reference solution', 'Ստուգիչ լուծում')}
          <textarea value={source} maxLength={16000} rows={5} onChange={(e) => edit(e.target.value)} />
        </label>
        <button
          type="button"
          disabled={!!job || waiting || !source.trim() || !problem}
          onClick={() => void verify()}
        >
          {t('Verify and add to my list', 'Ստուգել ու ավելացնել իմ ցանկում')}
        </button>
        <small role="status">{message || tasks.error}</small>
      </div>
    </details>
  )
}
