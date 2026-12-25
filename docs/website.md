# planaria.dev

The Cloudflare Pages project `planaria` serves a static home page, the tutorials and cases under `site/docs/` and the blog under `site/blog/`. The home page speaks to developers who work for several clients: one profile per client.

- `scripts/build-site.sh` builds `_site/` (adds the Search Console file, the noindex header while
  `launch.yaml` has `noindex: true`, and `release.json` when `DMG_URL` is set).
- Deploy: the `site` workflow deploys on push to main once the repo has `CLOUDFLARE_API_TOKEN` (Cloudflare
  Pages: Edit) and `CLOUDFLARE_ACCOUNT_ID` secrets. `launch deploy` from a cloud environment whose token is a
  proxy secret fails (the proxy overwrites Pages' upload JWT, code 8000013). There, run
  `scripts/deploy-pages-api.sh`: it packs the site into one `_worker.js` and deploys it with a single API call
  that needs no upload JWT (noindex from `_headers` is applied by the worker).
- The home page reads `/release.json`. Keep the public download links empty during a preview. A local,
  ad-hoc Mac build belongs in `dist/` and must stay out of `site/`. See [Mac packaging](mac-package.md).
- The example at `#demo` runs locally with four tasks in both AI and manual mode. It has no account
  access and makes no provider calls. `checklist_view` keeps the existing event name when a visitor
  selects an example. The product value is always `example`. Download clicks use `install_copy`.
- `site/assets/text.js` contains Simplified Chinese, Traditional Chinese and English. Match the
  Simplified Chinese fallback in `site/index.html` when editing headings, descriptions or controls.

- `#film` shows the times of one real launch and links to its record. Change the numbers only together with
  `docs/learn/*/case-real-launch.md`.

## Tutorials and cases

`docs/learn/` holds the Markdown in Simplified Chinese and English. `node tools/site-docs/build.mjs` turns it into
`site/docs/`, and adds the changelog from `CHANGELOG.md`. It has no dependencies. Run it again after changing a page,
the changelog or the logo in `site/index.html`. `tests/site-docs.test.ts` fails when the pages are out of date, a
language is missing, a link is broken or a case has no label. New pages also need an entry in `site/sitemap.xml`.

Community links appear only after their address is in `docs/learn/links.json`.

## Blog

`site/blog/` holds plain HTML pages in Simplified Chinese (the app screenshots are too): an index, a product
introduction to the workspace and a historical first-launch tutorial. They share `blog.css`, which follows the home page's colours and type.
The home page links to `/blog/` in its footer. The blog describes 0.3.3, before profiles linked Chrome.

- Screenshots and videos are recordings of the real app. `tools/blog-video/` films them again after the app
  changes: see its README. Stand-ins (sample market data, prepared code, a local program instead of Cloudflare)
  are labelled in the picture and in the text. Keep it that way.
- Videos are too big for the single-worker deploy (`scripts/deploy-pages-api.sh`). Put `site/blog/video/*.mp4` in the
  public R2 bucket first, for example under `planaria-downloads/blog/2026-12-22/`, then deploy with
  `BLOG_VIDEO_URL=https://<bucket address>/blog/2026-12-22`: `wrangler pages deploy` can carry them as they are.
- The narration is a synthetic stock voice; the footer says so. The transcript under each video comes from the lesson
  files, so change those and run `tools/blog-video/web/build.py` instead of editing the pages.
- The fifteen videos show Planaria 0.3.3 (`claude/guided-setup`, c8b5248), filmed on December 22, 2026.
- Google Cloud, GitHub, buying a domain and Google Play are shown with stand-ins: no real sign-in, order or upload has
  been filmed. Each film and each caption says so. Take a real one before you drop the label.
- A lesson that changes after going live gets a new file name (`file` in its lesson file, for example `tour-0.3.3`), so nobody
  is served the old film from a cache. Upload it beside the others; `BLOG_VIDEO_URL` stays the same.
- The prices and free tiers in the hosting, analytics and later-services tables were read on each provider's own page
  on 22 Dec 2026, and the pages say so. Check them again when the date is old.
- PostHog has been tried with a real account (22 Dec 2026); GA4 and GTM have not. The pages don't claim otherwise.

## Screenshots

The current home page uses `workspace.webp`, `resources.webp`, `skills.webp` and `permission.webp` from
`site/assets/shots/{zh,tw,en}/`. They show the real 0.3.5-preview.12 app with fictional accounts,
a test CLI and a simulated MCP endpoint. They do not show a live provider or model response.

After `pnpm build`, capture all three languages from the development build. To test a packaged
executable, pass its path after the output directory in the workspace test or after the language
and before `--checklist` in the infrastructure test. The drivers create temporary profiles and use the local
[workspace test](workbench.md). Check the captures before copying them.

```sh
node scripts/workbench-walk.mjs /tmp/planaria-workspace-shots
for lang in zh tw en; do
  case "$lang" in
    zh) locale=zh-CN ;;
    tw) locale=zh-TW ;;
    en) locale=en ;;
  esac
  node scripts/infrastructure-walk.mjs /tmp/planaria-resources-"$lang" "$locale" --checklist
  cp /tmp/planaria-resources-"$lang"/resources.webp site/assets/shots/"$lang"/
  cp /tmp/planaria-workspace-shots/"$lang"/*.webp site/assets/shots/"$lang"/
done
python3 tools/blog-video/web/build.py
scripts/build-site.sh _site
```

The task captures are 1650 × 1050. Update `site/assets/shots/sizes.js` when dimensions change.
The first-launch tutorial retains earlier 0.3.3 examples. To refresh those legacy examples on
Linux, install Xvfb, Noto Sans CJK and Pillow and unlock gnome-keyring. Use a fresh home for each run.

```sh
export PLANARIA_APP=<app checkout> PLANARIA_PASSWORD_STORE=gnome-libsecret
xvfb-run -a -s "-screen 0 2560x1600x24" node tools/site-shots/shots.mjs shots-$l $l /home/<new folder>
for w in guided accounts domain android; do
  WORLD=$w xvfb-run -a -s "-screen 0 2560x1600x24" node tools/site-shots/accounts.mjs shots-$l $l /home/<new folder>
done
python3 tools/site-shots/pictures.py shots-$l site/assets/shots/$l     # l = en, tw, then zh
```

The historical examples use sample market numbers, stand-in providers and prepared code. Keep
these labels with the examples. Old downloads were paused after packages through 0.3.2 carried
source files. Inspect each replacement package, verify the signing and installation requirements
for that system, then update its release metadata.

## Downloads for three systems

The download section has a switch for Mac, Windows and Linux and starts on the visitor's own system
(`/?os=windows#download` forces one). `site/release.json` holds the Mac file at the top level, `windows`, and `linux`
with the AppImage under `also`. An empty `url` makes the button say that the download opens soon, so an entry can be
prepared before its file is in the bucket. For Mac downloads, follow [the acceptance procedure](iterative-release.md).
Once the approved DMG and matching in-app update ZIP have direct public HTTPS addresses,
`pnpm qa:gate` with `--stage-url` and `--update-url` checks both downloads and prepares
`site/release.json` and `releases/mac.json` for review. See [the update feed](updates.md). CI and the Pages API script verify
the link against that record. The proof stays outside the public site. The `DMG_URL` override is for local
previews. For Windows and Linux, set `url`, `size`, `version` and `sha256` together.

The `os` entries in the three text tables give installation steps for each system. When a platform
has `updating: true`, the page hides its links, installation steps and checksums even if a stale URL
is still present. Keep the system-specific notices in sync with each verified package.
