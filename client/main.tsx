import { initializeAuroraMotion } from './aurora-motion-preference'
import { useTranslation } from './i18n'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useSearchParams } from 'react-router-dom'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/space-grotesk'
import './styles.css'
import './arena.css'
import './experience.css'
import './v13.css'
import './aurora.css'
import './universe.css'
import './universe-motion.css'
import './ranking.css'
import './guest.css'
import { BrandLoading } from './brand'
import { Empty } from './ui'
import { LearningProvider } from './learning-context'
import { PwaTools } from './pwa'

initializeAuroraMotion()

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
function LegacyStudentJoin() {
  const [search] = useSearchParams()
  const params = new URLSearchParams(search)
  const pin = params.get('pin') ?? params.get('livePin')
  if (pin && /^\d{6}$/.test(pin)) params.set('pin', pin)
  params.delete('livePin')
  return <Navigate to={{ pathname:'/join', search:params.toString() }} replace />
}

const Join = lazy(() => import('./arena-entry').then((m) => ({ default: m.Join })))
const Enrollment = lazy(() => import('./enrollment').then(m => ({ default: m.Enrollment })))
const StudentRequests = lazy(() => import('./enrollment').then(m => ({ default: m.StudentRequests })))
const StudentLive = lazy(() => import('./enrollment').then(m => ({ default: m.StudentLive })))

const GuestShell = lazy(() => import('./guest').then((m) => ({ default: m.GuestShell })))
const GuestWorkspace = lazy(() => import('./guest').then((m) => ({ default: m.GuestWorkspace })))
const GuestLibrary = lazy(() => import('./guest').then((m) => ({ default: m.GuestLibrary })))
const GuestSetup = lazy(() => import('./guest').then((m) => ({ default: m.GuestSetup })))
const GuestSolo = lazy(() => import('./guest').then((m) => ({ default: m.GuestSolo })))

const StudentShell = lazy(() => import('./student').then((m) => ({ default: m.StudentShell })))
const StudentHome = lazy(() => import('./student').then((m) => ({ default: m.StudentHomePage })))
const StudentLibrary = lazy(() => import('./student').then((m) => ({ default: m.PracticeLibrary })))
const StudentQuizStudio = lazy(() => import('./learning-quiz-ai').then(m => ({ default: m.StudentQuizStudio })))
const PersonalQuizLibrary = lazy(() => import('./personal-quiz-library').then(m => ({ default: m.PersonalQuizLibrary })))
const StudentLeaderboard = lazy(() => import('./student').then((m) => ({ default: m.StudentLeaderboard })))
const StudentSettings = lazy(() => import('./student').then((m) => ({ default: m.StudentSettings })))
const StudentRoom = lazy(() => import('./practice-room').then((m) => ({ default: m.StudentPracticeRoom })))
const AccountEntry = lazy(() => import('./account-entry').then((m) => ({ default:m.AccountEntry })))
const ControlCenter = lazy(() => import('./control-center').then((m) => ({ default:m.ControlCenter })))
const PlatformNotices = lazy(() => import('./platform-notices').then((m) => ({ default:m.PlatformNotices })))
const StudentAccounts = lazy(() => import('./student-staff').then((m) => ({ default: m.StudentAccounts })))
const PracticePermissions = lazy(() => import('./student-staff').then((m) => ({ default: m.PracticePermissions })))
const PracticeRooms = lazy(() => import('./student-staff').then((m) => ({ default: m.PracticeRooms })))
const StaffMonthly = lazy(() => import('./student-staff').then((m) => ({ default: m.StaffMonthly })))
const ArchiveTrash = lazy(() => import('./student-staff').then((m) => ({ default: m.ArchiveTrash })))
const ImportStudents = lazy(() => import('./student-staff').then((m) => ({ default: m.ImportStudents })))

const StudentAnalytics = lazy(() => import('./learning-analytics').then(m => ({ default: m.StudentAnalytics })))
const LecturerLearningAnalytics = lazy(() => import('./learning-analytics').then(m => ({ default: m.LecturerLearningAnalytics })))

const QuizAI = lazy(() => import('./learning-quiz-ai').then(m => ({ default:m.QuizAI })))

const LearningInterview = lazy(() => import('./learning-interview').then(m => ({ default:m.LearningInterview })))

const SprintPage=lazy(()=>import('./sprint'))
const SprintWatch=lazy(()=>import('./sprint').then(m=>({default:m.SprintWatch})))
const CodeStudy = lazy(()=>import('./code-study'))
const CodeBattle = lazy(() => import('./code-battle').then(m => ({default:m.CodeBattle})))
const LearningCode = lazy(() => import('./learning-code').then(m => ({ default:m.LearningCode })))

const LecturerCodingAssignments = lazy(() => import('./learning-assignments').then(m => ({ default:m.LecturerCodingAssignments })))
const LearningPublic = lazy(() => import('./learning-public').then(m => ({ default:m.LearningPublic })))

function GuestJoinRedirect() {
  const [params] = useSearchParams()
  const query = new URLSearchParams(params)
  query.set('guest', '1')
  return <Navigate to={'/join?' + query} replace />
}

function App() {
  const { t } = useTranslation()
  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <BrandLoading>{t('Loading ByteRival…')}</BrandLoading>
        }
      >
        <PwaTools />
        <PlatformNotices />
        <Routes>
          <Route path="/sprint-watch/:id" element={<SprintWatch/>}/>
          <Route path="/leaderboard/share/:token" element={<SharedLeaderboard />} />
          <Route path="/join" element={<Join />} />
          <Route path="/student/join" element={<LegacyStudentJoin />} />
          <Route path="/account/lecturer/apply" element={<AccountEntry />} />
          <Route path="/account/lecturer/resend" element={<AccountEntry />} />
          <Route path="/account/verify/lecturer" element={<AccountEntry />} />
          <Route path="/account/verify/student" element={<AccountEntry />} />
          <Route path="/account/verify/student-registration" element={<AccountEntry />} />
          <Route path="/account/forgot/lecturer" element={<AccountEntry />} />
          <Route path="/account/forgot/student" element={<AccountEntry />} />
          <Route path="/account/reset/lecturer" element={<AccountEntry />} />
          <Route path="/account/reset/student" element={<AccountEntry />} />
          <Route path="/account/change/lecturer" element={<AccountEntry />} />
          <Route path="/platform-admin" element={<Navigate to="/admin" replace />} />
          <Route path="/admin/*" element={<ControlCenter />} />
          <Route path="/guest/join" element={<GuestJoinRedirect />} />
          <Route path="/play/:id" element={<Arena role="student" />} />
          <Route path="/host/:id" element={<Arena role="host" />} />
          <Route path="/student-host/:id" element={<Arena role="host" studentHost />} />
          <Route path="/guest" element={<GuestShell />}>
            <Route index element={<GuestWorkspace />} />
            <Route path="library" element={<GuestLibrary />} />
            <Route path="library/:quiz" element={<GuestSetup />} />
            <Route path="learning" element={<LearningPublic />} />
            <Route path="solo/:room" element={<GuestSolo />} />
          </Route>
          <Route path="/student" element={<StudentShell />}>
            <Route index element={<StudentHome />} />
            <Route path="activate" element={<StudentHome />} />
            <Route path="register" element={<StudentHome />} />
            <Route path="library" element={<StudentLibrary />} />
            <Route path="enrollment" element={<Enrollment />} />
            <Route path="live" element={<StudentLive />} />
            <Route path="practice" element={<StudentLibrary arena />} />
            <Route path="quiz-studio/:quiz?" element={<StudentQuizStudio />} />
            <Route path="my-quizzes" element={<PersonalQuizLibrary />} />
            <Route path="room/:room" element={<StudentRoom />} />
            <Route path="leaderboard" element={<StudentLeaderboard />} />
            <Route path="results" element={<StudentHome results />} />
            <Route path="analytics" element={<StudentAnalytics />} />
            <Route path="interview" element={<LearningInterview />} />
            <Route path="sprints/:id?" element={<SprintPage role="student"/>}/>
            <Route path="universe/:slug?" element={<CodeStudy role="student"/>}/>
            <Route path="code-battle/:id?" element={<CodeBattle role="student" />} />
            <Route path="code/:id?" element={<LearningCode />} />
            <Route path="settings" element={<StudentSettings />} />
          </Route>
          <Route element={<Admin />}>
            <Route path="/student-accounts" element={<StudentAccounts />} />
            <Route path="/student-requests" element={<StudentRequests />} />
            <Route path="/practice-permissions" element={<PracticePermissions />} />
            <Route path="/practice-rooms" element={<PracticeRooms />} />
            <Route path="/monthly-leaderboard" element={<StaffMonthly />} />
            <Route path="/archive" element={<ArchiveTrash />} />
            <Route path="/import-students" element={<ImportStudents />} />
            <Route index element={<Overview />} />
            <Route path="/courses" element={<Courses />} />
            <Route path="/courses/:id" element={<CoursePage />} />
            <Route path="/groups" element={<Groups />} />
            <Route path="/groups/:id" element={<GroupPage />} />
            <Route path="/students" element={<Students />} />
            <Route path="/students/:id" element={<StudentPage />} />
            <Route path="/quizzes" element={<QuizLibrary />} />
            <Route path="/quizzes/ai" element={<QuizAI />} />
            <Route path="/quizzes/new" element={<NewQuiz />} />
            <Route path="/quizzes/:id/edit" element={<QuizEditor />} />
            <Route path="/question-bank" element={<QuestionBank />} />
            <Route path="/learning-analytics" element={<LecturerLearningAnalytics />} />
            <Route path="/sprints/:id?" element={<SprintPage role="lecturer"/>}/>
            <Route path="/universe/:slug?" element={<CodeStudy role="lecturer"/>}/>
            <Route path="/code-battle/:id?" element={<CodeBattle role="lecturer" />} />
            <Route path="/coding-assignments" element={<LecturerCodingAssignments />} />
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

const container=document.getElementById('root')!
const root=import.meta.hot?.data.root as ReturnType<typeof createRoot> | undefined
const application=root??createRoot(container)
if(import.meta.hot)import.meta.hot.data.root=application
application.render(<LearningProvider><App /></LearningProvider>)
