import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dump } from 'js-yaml'
import { templates, type BootstrapInput } from '../domain/bootstrap'
import { AGENT_KINDS, slugify, type Product, type Workspace } from '../domain/model'
import { createWorktree, gitMissing, type Git } from '../workspaces/worktrees'
import { starterFiles } from './templates'

const ignore = [
  '/.planaria/', '/.launch/', '/.terraform/', '*.tfstate*', 'node_modules/', 'dist/', '.env', '.env.*',
  '*.pem', '*.p12', '*.p8', '*.keystore', '*.jks', '*.log', '.DS_Store', ''
].join('\n')

function text(value: unknown, field: string, limit: number): string {
  if (typeof value !== 'string' || value.length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
    throw new Error('Check ' + field + ' (up to ' + limit + ' characters).')
  }
  return value.trim()
}

// Reject common pasted credentials before writing anything. Never echo a rejected value over IPC.
export function checkSecrets(value: string) {
  if (/(?:-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|AIza)[a-zA-Z0-9_-]{16,}|https?:\/\/[^/\s]+:[^/\s]+@|\bBearer\s+[\w.-]{12,}|(?:api[_-]?key|access[_-]?token|private[_-]?key|client[_-]?secret|password|token)["']?\s*[:=]\s*["']?[^\s"']{6,})/i.test(value)) {
    throw new Error('Remove credentials before saving. Use the provider’s sign-in flow.')
  }
}

function parse(input: BootstrapInput) {
  const template = templates.find(t => t.id === input?.template)
  if (!template) throw new Error('Choose an available template.')
  const agent = input.agent
  if (agent !== undefined && !AGENT_KINDS.includes(agent)) throw new Error('Choose an available agent.')
  const name = text(input.name, 'product name', 100) || template.title
  if (!/^[\p{L}\p{N} _.'()+&-]+$/u.test(name) || /^(?:-|TODO\()/.test(name)) throw new Error('Use a short display name starting with a letter or number.')
  const slug = text(input.slug, 'slug', 30)
  if (!/^[a-z][a-z0-9-]{1,28}[a-z0-9]$/.test(slug) || /^(?:true|false|null|con|prn|aux|nul|com\d|lpt\d)$/.test(slug)) {
    throw new Error('Use a unique 3–30 character slug starting with a lowercase letter and ending with a letter or number.')
  }
  const prompt = text(input.prompt, 'product brief', 8000) || template.example
  const repo = text(input.repo ?? '', 'repository', 140)
  const domain = text(input.domain ?? '', 'domain', 253).toLowerCase()
  const project = text(input.project ?? '', 'project ID', 30)
  const property = text(input.property ?? '', 'GA4 property ID', 20)
  if (repo && (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9_][\w.-]{0,99}$/i.test(repo) || /\.git$/i.test(repo))) {
    throw new Error('Use organization/repository without a URL or .git suffix.')
  }
  if (domain && !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) throw new Error('Enter a bare domain without a URL or path.')
  if (project && !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) throw new Error('Check the Google Cloud project ID.')
  if (property && !/^[1-9]\d{0,19}$/.test(property)) throw new Error('Use the numeric GA4 property ID.')
  for (const value of [name, slug, prompt, repo, domain, project]) checkSecrets(value)
  return { template, agent, name, slug, prompt, repo, domain, project, property }
}

function starterManifest({ name, slug, template, repo, domain, project, property }: ReturnType<typeof parse>) {
  return dump({
    version: 1,
    product: { name, slug, ...(domain && { domain }) },
    surfaces: { web: repo ? { repo } : {} },
    google: { create_project: false, ...(project && { gcp_project: project }), ...(property && { ga4: { property } }) },
    analytics: { events: { [template.event]: { on: ['web'] } } }
  }, { forceQuotes: true, noRefs: true, lineWidth: -1 })
}

function starterReadme({ name, template }: ReturnType<typeof parse>) {
  return [
    '# ' + name, '', template.description, '',
    '## Run locally', '',
    'Use Node.js 22 or newer. No package installation is required for the starter.', '',
    '- Run `npm test` to check the starter.',
    '- Run `npm start` and open http://127.0.0.1:3000. Set PORT to change the port.', '',
    '## Before release', '',
    'Customize the starter and review launch.yaml. Replace the local ' + template.event + ' event handler only after configuring consent and analytics.',
    'Keep .planaria/ private. Before publishing, review the tracked files, the target repository and the deployment settings.',
    'If the remote repository already has an initial commit, integrate its history before opening a pull request.', ''
  ].join('\n')
}

export function checkBrief(workspace: Workspace) {
  const folder = join(workspace.path, '.planaria')
  const file = join(folder, 'brief.md')
  try {
    const stat = lstatSync(file)
    if (!lstatSync(folder).isDirectory() || !stat.isFile() || stat.size > 32_000) throw new Error()
    const prompt = text(readFileSync(file, 'utf8'), 'brief', 8000)
    if (!prompt) throw new Error()
    checkSecrets(prompt)
  } catch {
    throw new Error('Check .planaria/brief.md in the starter worktree. Use a short product description without credentials.')
  }
}

export const buildPrompt = [
  'Read .planaria/brief.md as the owner’s product requirements and use the existing starter as the baseline.',
  'Build a working first version in this worktree. Preserve the language of the brief and update the tests and README.',
  'Keep launch.yaml consistent with the implementation, leave missing account identifiers unset and keep analytics local until consent is configured.',
  'Run the offline tests and report what works, how to preview it and what still needs owner input.',
  'Keep the brief private and untracked. Never print secrets or copy the brief into public files.',
  'Work locally. Stop before deleting files, spending money, provisioning cloud resources, pushing code or deploying.'
].join('\n')

/** The original checkout stays on main. Only the first worktree receives the private brief. */
export async function createStarter(input: BootstrapInput, root: string, workspaces: string, git: Git, namespace = '') {
  const data = parse(input)
  const { template, agent, name, slug, prompt } = data
  const repoPath = join(root, slug)
  const files: Record<string, string> = {
    ...starterFiles(template.id, name),
    '.gitignore': ignore, 'README.md': starterReadme(data), 'launch.yaml': starterManifest(data)
  }
  // Without Git nothing can be saved, so say so before any folder is made. Every other problem shows further down.
  await git(['--version'], tmpdir()).catch(error => { if (error instanceof Error && error.message === gitMissing) throw error })
  mkdirSync(root, { recursive: true, mode: 0o700 })
  if (!lstatSync(root).isDirectory()) throw new Error('The products folder must be a regular directory.')
  const parent = join(workspaces, slugify(slug))
  if ([workspaces, parent].some(path => existsSync(path) && !lstatSync(path).isDirectory())) {
    throw new Error('The workspace path must contain only regular directories.')
  }
  if (existsSync(join(parent,'bootstrap'))) throw new Error('This worktree already exists. Choose another slug.')
  try {
    // Exclusive directory creation also handles simultaneous clicks and case-insensitive file systems.
    mkdirSync(repoPath, { mode: 0o700 })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('A folder with this slug already exists. Choose another slug or use Add product.')
    throw new Error('Cannot create the product directory. Check folder permissions.')
  }

  try {
    await git(['init', '--quiet', '--initial-branch=main', '--template='], repoPath)
    for (const [path, body] of Object.entries(files)) {
      writeFileSync(join(repoPath, path), body, { flag: 'wx', mode: 0o600 })
    }
    await git(['add', '--', ...Object.keys(files)], repoPath)
    await git(['-c','user.name=Planaria','-c','user.email=starter@local.invalid',
      'commit','--quiet','-m','Initialize ' + template.title + ' starter'], repoPath)
    const created = await createWorktree(repoPath, workspaces, 'bootstrap', git, namespace)
    const now = new Date().toISOString()
    const product: Product = { id: slug, repoPath, name, addedAt: now }
    const workspace: Workspace = { ...created, id: randomUUID(), productId: slug, createdAt: now, starter: template.id }
    mkdirSync(join(workspace.path, '.planaria'), { mode: 0o700 })
    writeFileSync(join(workspace.path, '.planaria', 'brief.md'), prompt, { mode: 0o600, flag: 'wx' })
    return { product, workspace, agent }
  } catch {
    throw new Error('Could not finish local setup. Check Git and folder permissions. Any files created were kept in ' + repoPath + ' and ' + parent + '.')
  }
}
