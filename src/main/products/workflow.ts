import { existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { parseWorkflow, workflowFile, type Workflow } from '../domain/workflow'
import { boundedFile } from '../release/manifest'

export function readWorkflow(root: string): Workflow | null {
  const dir = join(root, '.planaria'), path = join(root, workflowFile)
  if (!existsSync(dir)) return null
  try {
    if (!lstatSync(dir).isDirectory()) throw new Error()
    if (!existsSync(path)) return null
    return parseWorkflow(JSON.parse(boundedFile(path, 64 * 1024)))
  } catch { throw new Error('Invalid product workflow. Check .planaria/workflow.json.') }
}
