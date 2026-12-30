# Planaria desktop controls

Import the React controls from `./ui` in renderer pages. The entry point loads
`ui/controls.css` once. It supplies dimensions, focus rings and interaction states
for native fields and buttons. Colors come from `ui/theme.css`. Use `surface-card` and `surface-icon` in
`ui/materials.css` for cards and their leading icons. That file also styles
ordinary dialogs and the isolated approval page. Adjust background alpha only.
Preserve reduced-transparency and forced-color overrides.
Keep feature-specific layout in the page stylesheet.

| Control | Usage |
| --- | --- |
| `Button` | Defaults to `type="button"`. Set `type="submit"` explicitly on a form's submit action. Native `disabled`, refs, ARIA and data attributes pass through. |
| `Button variant` | Use `primary` for the main action, `ghost` for a low-emphasis action, `danger` for destructive choices and `icon` for icon-only actions. Give an icon a localized accessible label or title. |
| `Button size` | Use `compact` (28 px) in dense tools, `regular` (32 px) in forms and `large` (36 px) for prominent actions. These are minimum heights so long translations can wrap. |
| `ButtonPair` | Group exactly two confirmation actions. Use the safer action first. Both buttons share the longest label’s width, row height and inset focus style. The scriptless approval page uses the same CSS class directly. |
| `Choice` | Native select for a fixed map of values to display names. Supply the current value and `onValue`. Dynamic or grouped lists can use native `select` with the same field styles. |
| `SegmentedControl` | Label the group and use `Segment` children. Mark exactly one as selected. Tab enters the selected segment. Left, Right, Home and End move and select. |
| `Dialog` | Mount to open. Give it an accessible name, an `onDismiss` handler and optionally `dismissDisabled`. Use `data-initial-focus` on a field to focus it when opened. |
| `DialogControls` | Import from `./WindowControls`. Place inside the dialog header, with a stable name and localized close label. The same dismissal rules apply to the close button, Escape and the native close command. |
| `SplitBody` | Import from `./ui/SplitBody`. Keep two panels as direct children. Give the host its default CSS grid. Add `single` to the class list when showing only one panel. |
| `Desktop` and `PanelGrip` | Import from `./ui/Dock`. Register a stable region name. The dock positions the original React nodes to keep focus and session state. |
| `onEnter` | Use in composers and quick-entry fields. Shift+Enter stays available for a new line. IME candidate selection and key repeat never submit. |

Normal editable text fields automatically get the shared voice control on focus. Use
`type="password"` for secrets, `autoComplete="one-time-code"` for verification codes
and `data-no-voice` on any other private field or container. Keep the native input event
path and never auto-submit transcripts. A terminal uses its own reviewed, single-line draft.

Keep drafts in the owning page while a dialog is minimized. Review prompts for
privileged actions run separately in the main process. Never render those prompts
or answer them through this library.

Run `pnpm typecheck` and `pnpm test`. After `pnpm build`, run `pnpm qa:menu`
for native shortcuts, language selection, focus return and draft protection.
