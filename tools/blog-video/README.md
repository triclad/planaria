# Making the blog's videos

Each lesson mixes explainer slides with a recording of the real Planaria window. A narrator speaks every line, and
the picture follows the words. Linux only (Xvfb); used on Ubuntu 24.04 with Node 22, Python 3.13 and ffmpeg 6.

| File | What it does |
| --- | --- |
| `tour.mjs` … `intro.mjs` | One lesson each: what is said, the notes beside the window, what to highlight, the camera, the slides (layouts in `kit.mjs`) |
| `clicks.mjs`, `clicks-accounts.mjs` | The real clicks for each filmed line; the second holds the lessons about accounts, domains, Android and the launch check |
| `worlds.mjs`, `chrome.cjs`, `bundle.mjs` | Stand-ins for Google, GitHub, Cloudflare's shop and Google Play, a stand-in Chrome window whose bar says that the page is simulated, and a tiny signed Android file |
| `tts.mjs` → `batches.jsonl`, `cut.py` | The narration in batches, and cutting a finished batch into lines (`aud/`, `audio.json`) |
| `check.py` | Transcribes each line back and prints the ones heard differently |
| `record.mjs`, `lane.sh` | Walk through the app and film one lesson; `lane.sh` gives each lesson its own screen and home folder |
| `walkthrough.mjs` | Steps that lead up to a lesson without being filmed |
| `timing.py`, `mkslides.mjs`, `slides.html`, `slides.cjs`, `frames.sh` | When each word is spoken, and the slide frames drawn to it |
| `compose.py`, `adjust.json` | Window, notes, highlights, subtitles, labels and sound → `video/<lesson>.mp4`; hand corrections of highlight boxes, and waits left out of a film (`skip`, in seconds of the recording) |
| `slidepeek.sh`, `peek.sh`, `marks.py`, `verify.sh` | Contact sheets and checks to look at before anything is used |
| `standin.mjs` | The local program that answers instead of Cloudflare (from the app's `scripts/walkthrough.mjs`) |
| `x.py`, `xwatch.py` | Find, centre and press the system's own question windows |
| `pictures.py`, `posters.sh` | The tutorial's still pictures and the still shown before each video plays |
| `web/` | The text of the tutorial and the introduction, and `build.py`, which writes the pages in `site/blog/` |

## Set up

1. `PLANARIA_APP`: an app checkout with its lockfile installed and built.
2. `PACKING_LIST`: a Git checkout of the example product 出门清单. `clicks.mjs` uses its two release commits.
3. `PY`: a Python with sherpa-onnx, soundfile, numpy, pillow, opencv-python-headless and python-xlib.
4. For the word times and `check.py`: `sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17` from the
   [sherpa-onnx releases](https://github.com/k2-fsa/sherpa-onnx/releases) in `work/ear/`.
5. For the account lessons: `gnome-keyring` and `dbus`. `lane.sh` unlocks a throwaway keychain in a session of its own.
6. [Noto Sans CJK SC](https://github.com/notofonts/noto-cjk/releases) (OFL) in `~/.fonts/`.

## Make a lesson

```sh
node tts.mjs >> batches.jsonl                # the lines not spoken yet, a few hundred characters per batch
# Speak each batch with a text-to-speech service: model speech-2.8-hd, voice presenter_male (a stock voice, not a clone).
# This sends the narration text to that service.
python cut.py tour.0 <audio address>         # one call per batch
python check.py tour
Xvfb :77 -screen 0 2560x1600x24 & Xvfb :78 -screen 0 2560x1600x24 &
./lane.sh 77 tour && ./frames.sh tour
./slidepeek.sh tour; ./peek.sh tour          # look at /tmp/sl-tour.png and /tmp/pk-tour.png
python compose.py tour && ./verify.sh tour
python web/build.py                          # after copying video/<lesson>.mp4 to site/blog/video/ under the name in its `file`
```

`record.mjs` empties `/home/me` and uses it as the example person's home folder. It removes Claude, Anthropic, Git and
token variables from the app's environment, so no real account shows up. The stand-in accounts belong to an invented person (mina@kite.example). Look at `shots/` and the finished
videos before you publish them: no account names, addresses or tokens may be visible.
