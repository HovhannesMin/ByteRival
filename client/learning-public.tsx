import { Link } from 'react-router-dom'
import { useLearningFlags } from './learning-context'
import { useTranslation } from './i18n'
import { Empty, Header } from './ui'
import './learning-workspace.css'
export function LearningPublic() {
  const flags=useLearningFlags()
  const {t}=useTranslation()
  return <div className="learning-space">
    <Header title={t('Explore learning tools')}/>
    <div className="learning-columns">
      {flags.analytics&&<section className="panel learning-panel"><h2>{t('Learning Analytics')}</h2><p>{t('Track quiz accuracy and topic mastery.')}</p></section>}
      {flags.interview&&<section className="panel learning-panel"><h2>{t('AI Interview')}</h2><p>{t('Practice job interviews and receive educational feedback.')}</p></section>}
      {flags.code&&<section className="panel learning-panel"><h2>ByteRival Code</h2><p>{t('Practice C, C++ and Python with original programming problems.')}</p></section>}
    </div>
    {flags.analytics||flags.interview||flags.code ? <Link to="/student">{t('Student sign in')}</Link> : <Empty title={t('This module is unavailable.')}/>}
  </div>
}
