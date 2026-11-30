import { useTranslation } from './i18n'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/space-grotesk'
import './styles.css'
import './arena.css'
import './experience.css'
import './v13.css'
import './aurora.css'
import { BrandLoading } from './brand'
import { Empty } from './ui'

const Admin = lazy(() => import('./admin').then((m) => ({ default: m.Admin })))
const Overview = lazy(() => import('./admin').then((m) => ({ default: m.Overview })))
const Settings = lazy(() => import('./admin').then((m) => ({ default: m.Settings })))
const Courses = lazy(() => import('./academy').then((m) => ({ default: m.Courses })))
const CoursePage = lazy(() => import('./academy').then((m) => ({ default: m.CoursePage })))
const Groups = lazy(() => import('./academy').then((m) => ({ default: m.Groups })))
const GroupPage = lazy(() => import('./academy').then((m) => ({ default: m.GroupPage })))
const Students = lazy(() => import('./academy').then((m) => ({ default: m.Students })))
const StudentPage = lazy(() => import('./academy').then((m) => ({ default: m.StudentPage })))
const Leaderboards = lazy(() => import('./academy').then((m) => ({ default: m.Leaderboards })))
const QuizLibrary = lazy(() => import('./editor').then((m) => ({ default: m.QuizLibrary })))
const NewQuiz = lazy(() => import('./editor').then((m) => ({ default: m.NewQuiz })))
const QuizEditor = lazy(() => import('./editor').then((m) => ({ default: m.QuizEditor })))
const QuestionBank = lazy(() => import('./question-bank').then((m) => ({ default: m.QuestionBank })))
const QuestionAnalytics = lazy(() => import('./question-analytics').then((m) => ({ default: m.QuestionAnalyticsPage })))
const IntegrityPage = lazy(() => import('./integrity').then((m) => ({ default: m.IntegrityPage })))
const Reports = lazy(() => import('./reports').then((m) => ({ default: m.Reports })))
const ReportPage = lazy(() => import('./reports').then((m) => ({ default: m.ReportPage })))
const Arena = lazy(() => import('./game').then((m) => ({ default: m.Arena })))
const SharedLeaderboard = lazy(() => import('./leaderboard-share').then((m) => ({ default: m.SharedLeaderboard })))
const Join = lazy(() => import('./game').then((m) => ({ default: m.Join })))

function App() {
  const { t } = useTranslation()
  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <BrandLoading>{t('Loading Auriqade…')}</BrandLoading>
        }
      >
        <Routes>
          <Route path="/leaderboard/share/:token" element={<SharedLeaderboard />} />
          <Route path="/join" element={<Join />} />
          <Route path="/play/:id" element={<Arena role="student" />} />
          <Route path="/host/:id" element={<Arena role="host" />} />
          <Route element={<Admin />}>
            <Route index element={<Overview />} />
            <Route path="/courses" element={<Courses />} />
            <Route path="/courses/:id" element={<CoursePage />} />
            <Route path="/groups" element={<Groups />} />
            <Route path="/groups/:id" element={<GroupPage />} />
            <Route path="/students" element={<Students />} />
            <Route path="/students/:id" element={<StudentPage />} />
            <Route path="/quizzes" element={<QuizLibrary />} />
            <Route path="/quizzes/new" element={<NewQuiz />} />
            <Route path="/quizzes/:id/edit" element={<QuizEditor />} />
            <Route path="/question-bank" element={<QuestionBank />} />
            <Route path="/question-analytics" element={<QuestionAnalytics />} />
            <Route path="/sessions" element={<Reports live />} />
            <Route path="/leaderboards/:id?" element={<Leaderboards />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/integrity/:id" element={<IntegrityPage />} />
            <Route path="/reports/:id" element={<ReportPage />} />
            <Route path="/settings" element={<Settings />} />
            <Route
              path="*"
              element={
                <Empty title={t('Page unavailable')}>
                  <Link className="button secondary" to="/">
                    {t('Back to overview')}
                  </Link>
                </Empty>
              }
            />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
