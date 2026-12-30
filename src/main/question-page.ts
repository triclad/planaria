import palette from '../renderer/src/ui/theme.css?raw'
import controls from '../renderer/src/ui/controls.css?raw'
import materials from '../renderer/src/ui/materials.css?raw'
import { layout, type Question } from './domain/question'
import { defaultTransparency, validTransparency, type Transparency, type Theme } from './domain/theme'

export const answers = { accept: 'https://question.invalid/accept', cancel: 'https://question.invalid/cancel' }
const plain = (text: string) => text.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const look = palette + controls + materials + String.raw`
* { box-sizing: border-box; }
html:root { height: 100%; background: transparent; }
body { height: 100%; margin: 0; display: grid; place-items: center; padding: 24px; cursor: default; user-select: none; }
main { width: min(540px, 100%); max-height: calc(100dvh - 48px); display: flex; flex-direction: column; overflow: hidden; }
header { display: flex; gap: 14px; align-items: center; padding: 22px 24px 18px; }
header .surface-icon { width: 42px; height: 42px; padding: 9px; border-radius: 12px; }
header > div { min-width: 0; }
h1 { margin: 0; font-size: 18px; line-height: 1.4; font-weight: 600; overflow-wrap: anywhere; }
header small { display: block; margin-top: 3px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
section { overflow-y: auto; min-height: 0; padding: 0 24px; display: grid; gap: 12px; user-select: text; cursor: auto; scrollbar-color: var(--hover) transparent; scrollbar-width: thin; }
dl, pre { margin: 0; padding: 4px 15px; border: 1px solid var(--surface-line); border-radius: 11px; background: var(--dialog-inset); }
dl div { display: grid; grid-template-columns: minmax(84px, max-content) minmax(0, 1fr); gap: 16px; padding: 10px 0; }
dl div + div { border-top: 1px solid var(--surface-line); }
dt { color: var(--muted); max-width: 150px; overflow-wrap: anywhere; }
dd { margin: 0; overflow-wrap: anywhere; }
p, pre { margin: 0; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
pre { padding: 12px 14px; font: 12px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
form { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 12px; margin-top: 20px; padding: 16px 24px; background: var(--dialog-bar); border-top: 1px solid var(--surface-line); }
form { flex: none; }
`

/** A page without any script. An answer is a form that asks for an address which does not exist; the main process sees it and stops it. */
export function questionPage(question: Question, theme: Theme, language: string, transparency: Transparency = defaultTransparency): string {
  const amount = validTransparency(transparency) ? transparency.dialogs : defaultTransparency.dialogs
  const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux'
  const { title, blocks } = layout(question)
  return '<!doctype html><html lang="' + plain(language) + '" data-theme="' + plain(theme) +
    '" data-platform="' + platform + '" style="--dialog-transparency:' + amount + '%"><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action https://question.invalid">' +
    '<title>' + plain(title) + '</title><style>' + look + '</style><body class="question-scrim">' +
    '<main class="surface-dialog" role="alertdialog" aria-modal="true" aria-labelledby="t" aria-describedby="d"><header>' +
    '<svg class="surface-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6q0 6-8 9-8-3-8-9V6ZM8.5 12l2.5 2.5 4.5-5"/></svg>' +
    '<div><h1 id="t">' + plain(title) + '</h1>' + (question.place ? '<small>' + plain(question.place) + '</small>' : '') + '</div></header>' +
    '<section id="d">' + blocks.map(block => block.kind === 'facts'
      ? '<dl>' + block.rows.map(([label, value]) => '<div><dt>' + plain(label) + '</dt><dd>' + plain(value) + '</dd></div>').join('') + '</dl>'
      : block.kind === 'code' ? '<pre>' + plain(block.text) + '</pre>' : '<p>' + plain(block.text) + '</p>').join('') + '</section>' +
    '<form><div class="button-pair"><button formaction="' + answers.cancel + '" autofocus>' + plain(question.cancel) + '</button>' +
    '<button class="primary" formaction="' + answers.accept + '">' + plain(question.accept) + '</button></div></form></main></body></html>'
}
