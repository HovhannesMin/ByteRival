import { Problem, type DB } from './db'
import { closedLearningFlags, learningModules, type LearningModule } from '../shared/learning-modules'

function localPreview() {
  return process.env.NODE_ENV !== 'production' && process.env.BYTERIVAL_PREVIEW_MODULES === '1'
}

export async function learningFlags(db: DB) {
  const flags = { ...closedLearningFlags }
  if (localPreview()) for (const module of learningModules) flags[module] = true
  const rows = await db.all<{ module: LearningModule; enabled: number }>('SELECT module,enabled FROM learning_module_flags')
  for (const { module, enabled } of rows) flags[module] = enabled === 1
  return flags
}

export async function learningEnabled(db: DB, module: LearningModule) {
  const saved = await db.one<{ enabled: number }>('SELECT enabled FROM learning_module_flags WHERE module=?', module)
  return saved ? saved.enabled === 1 : localPreview()
}

export async function requireLearning(db: DB, module: LearningModule) {
  if (!await learningEnabled(db, module)) throw new Problem(404, 'This module is unavailable.')
}
