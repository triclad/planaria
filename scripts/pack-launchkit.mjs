// Packs vendor/launchkit with its own Python into out/launchkit, one folder that runs on a computer without Python.
// Runs on the system it is for: pnpm build:launchkit. Needs Python 3.11 or newer on the machine that builds.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const windows = process.platform === 'win32'
const source = resolve('vendor/launchkit')
const work = resolve('.cache/launchkit')
const out = resolve('out/launchkit')

function run(file, args, options = {}) {
  const result = spawnSync(file, args, { encoding: 'utf8', ...options })
  return { code: result.error ? -1 : result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim() }
}
function must(what, result) {
  if (result.code !== 0) throw new Error(what + '\n' + result.output)
  return result.output
}

/** The first Python new enough. The Windows launcher `py` picks the newest one itself. */
export function findPython(probe = run, env = process.env) {
  const names = env.PLANARIA_PYTHON ? [[env.PLANARIA_PYTHON]]
    : [['python3.13'], ['python3.12'], ['python3.11'], ['python3'], ['python'], ...(windows ? [['py', '-3']] : [])]
  for (const [file, ...args] of names) {
    const { code, output } = probe(file, [...args, '-c', 'import sys;print("%d.%d" % sys.version_info[:2])'])
    const [major, minor] = output.split('.').map(Number)
    if (code === 0 && major === 3 && minor >= 11) return { file, args, version: output }
  }
  throw new Error('Launchkit is packed with Python 3.11 or newer, and this machine has none. Install one, or name it in PLANARIA_PYTHON.')
}

// Not used, so not carried. GNU readline and gdbm must stay out in any case: their licence (GPL) is not one Planaria can meet.
const left = ['readline', '_gdbm', 'gdbm', 'curses', '_curses', 'sqlite3', '_sqlite3', 'bz2', '_bz2', 'lzma', '_lzma', 'tkinter', '_tkinter', 'setuptools', 'pkg_resources']

const licences = `
import importlib.metadata as m, pathlib, shutil, sys, sysconfig
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
for d in m.distributions():
    for f in d.files or []:
        if f.name.upper().startswith(("LICENSE", "LICENCE", "COPYING", "NOTICE")) and f.locate().is_file():
            shutil.copy(f.locate(), out / (d.metadata["Name"] + "-" + "-".join(f.parts[-2:] if f.parent.name == "licenses" else f.parts[-1:])))
for p in (pathlib.Path(sysconfig.get_path("stdlib"), "LICENSE.txt"), pathlib.Path(sys.base_prefix, "LICENSE.txt")):
    if p.is_file():
        shutil.copy(p, out / "Python-LICENSE.txt"); break
`

// Launchkit is ours too. Its explanations stay in the repository; the program needs none of them but the first text of the
// command line, which --help shows. Whole lines of comment go from the Terraform files, which stay text.
const withoutNotes = `
import ast, pathlib, re, shutil, sys
source, target = map(pathlib.Path, sys.argv[1:])
shutil.copytree(source, target, ignore=shutil.ignore_patterns("tests", "__pycache__", "*.md"))
for f in target.rglob("*.py"):
    tree = ast.parse(f.read_text("utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and ast.get_docstring(node) is not None:
            if not (isinstance(node, ast.Module) and f.name == "cli.py"):
                node.body = node.body[1:] or [ast.Pass()]
    f.write_text(ast.unparse(tree) + "\\n", "utf-8")
for f in target.rglob("*.tf"):
    f.write_text(re.sub(r"(?m)^[ \\t]*#.*\\n", "", f.read_text("utf-8")), "utf-8")
`

function pack() {
  const python = findPython()
  const env = join(work, 'env')
  const inside = join(env, windows ? 'Scripts/python.exe' : 'bin/python')
  const wanted = python.version + '\n' + readFileSync(join(source, 'requirements.txt'), 'utf8')
  const stamp = join(work, 'installed.txt')
  if (!existsSync(inside) || !existsSync(stamp) || readFileSync(stamp, 'utf8') !== wanted) {
    rmSync(env, { recursive: true, force: true })
    mkdirSync(work, { recursive: true })
    must('No Python environment could be made.', run(python.file, [...python.args, '-m', 'venv', env]))
    // Exact versions with their checksums, ready-made packages only: nothing is compiled or chosen here.
    must('Launchkit’s packages could not be fetched.', run(inside,
      ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--require-hashes', '--only-binary', ':all:', '-r', join(source, 'requirements.txt')]))
    writeFileSync(stamp, wanted)
  }
  if (process.platform === 'darwin') {
    const target = must('Python does not say which macOS it is for.', run(inside, ['-c', 'import sysconfig;print(sysconfig.get_config_var("MACOSX_DEPLOYMENT_TARGET") or 0)']))
    if (tooNewForMacs(target)) throw new Error(`This Python only runs on macOS ${target} and later, and so would Launchkit. Use the one from python.org or actions/setup-python, or name it in PLANARIA_PYTHON.`)
  }
  const built = join(work, 'dist'), bare = join(work, 'source')
  rmSync(bare, { recursive: true, force: true })
  must('Launchkit could not be prepared.', run(inside, ['-c', withoutNotes, source, bare]))
  must('PyInstaller failed.', run(inside, ['-m', 'PyInstaller', '--noconfirm', '--clean', '--log-level', 'WARN', '--onedir', '--console',
    '--name', 'launch', '--python-option', 'X utf8=1', '--paths', bare, '--collect-data', 'launchkit',
    '--add-data', join(bare, 'launchkit/terraform') + (windows ? ';' : ':') + 'launchkit/terraform',
    '--hidden-import', 'google.oauth2.credentials', '--hidden-import', 'google.auth.impersonated_credentials',
    ...left.flatMap(name => ['--exclude-module', name]),
    '--distpath', built, '--workpath', join(work, 'work'), '--specpath', work, join(bare, 'entry.py')]))
  rmSync(out, { recursive: true, force: true })
  cpSync(join(built, 'launch'), out, { recursive: true, verbatimSymlinks: true })
  must('The licences could not be collected.', run(inside, ['-c', licences, join(out, 'licenses')]))
  check()
}

/** The packed program in `folder` reads the five criteria of a product that has only a launch.yaml, with no network and no Python. */
export function tryPacked(folder) {
  const cli = join(folder, windows ? 'launch.exe' : 'launch')
  const dir = mkdtempSync(join(tmpdir(), 'launchkit-check-'))
  try {
    writeFileSync(join(dir, 'launch.yaml'), 'version: 1\nproduct:\n  slug: rocket-notes\n  name: Rocket Notes 火箭\n')
    const report = join(dir, 'report.json')
    const bare = Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(SystemRoot|TEMP|TMP|TMPDIR|HOME|USERPROFILE)$/i.test(name)))
    const { code, output } = run(cli, ['ready', '-f', join(dir, 'launch.yaml'), '--no-cloudflare', '--no-web', '--no-google', '--json', report], { cwd: dir, env: bare })
    if (code !== 2 || !existsSync(report)) throw new Error('The packed Launchkit does not run.\n' + output)
    const { product, criteria } = JSON.parse(readFileSync(report, 'utf8'))
    if (product !== 'Rocket Notes 火箭' || Object.keys(criteria).length !== 5) throw new Error('The packed Launchkit gave an unexpected report.')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

/** Python from Homebrew is built for the Mac it sits on, and a program packed with it does not open on an older macOS. Electron's own limit is 12. */
export function tooNewForMacs(target) { return Number.parseInt(target, 10) > 12 }

function check() {
  tryPacked(out)
  const files = readdirSync(out, { recursive: true }).map(String)
  const unwanted = files.filter(file => /(?:^|[\\/])(?:lib)?(?:readline|gdbm)/i.test(file))
  if (unwanted.length) throw new Error('These may not be in the package: ' + unwanted.join(', '))
  for (const name of ['Python', 'requests', 'certifi', 'google-auth', 'cryptography', 'urllib3', 'ruamel.yaml', 'pyinstaller']) {
    if (!files.some(file => file.toLowerCase().replace('_', '-').startsWith(join('licenses', name).toLowerCase()))) throw new Error('The licence of ' + name + ' is missing.')
  }
  const size = dir => readdirSync(dir, { withFileTypes: true }).reduce((sum, item) => sum +
    (item.isDirectory() ? size(join(dir, item.name)) : item.isFile() ? statSync(join(dir, item.name)).size : 0), 0)
  const libc = process.report?.getReport?.().header.glibcVersionRuntime
  console.log(`Launchkit packed: ${out}, ${Math.round(size(out) / 1e6)} MB` + (libc ? `. It needs glibc ${libc} or newer (Ubuntu 22.04 has 2.35).` : ''))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) pack()
