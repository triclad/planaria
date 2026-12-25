# Launchkit inside Planaria

The part of Launchkit, NGMOB's launch tool, that Planaria's release pages run, so that nobody has
to find, download or install it. `pnpm build:launchkit` packs it with its own Python into `out/launchkit`, and the
installers carry that folder. It needs no Python on the owner's computer.

Copied from Launchkit commit `f8a498eb`. The full tool is not public.

## What is here

| Kept | For |
| --- | --- |
| `launch ready` and what it reads | Readiness, and the first step of Cloud setup |
| `launch plan` and `launch apply` for Google, with the Terraform module | Infrastructure, and the Google step of Cloud setup |

Left out: `init`, `deploy`, `report`, `track`, `audit`, `doctor`, `validate`, `verify` as commands, everything that
changes Cloudflare (domain purchases too), paid AI-answer checks, the site template with its agent instructions, workflows, routines and
setup notes for one organisation.

## Changed from the original

- `cli.py`: only the three commands above. `--auto-approve` is gone, so `apply` always asks. A refused Google sign-in and a
  lost connection end in one sentence.
- `github.py`: only reads.
- `tf.py`: Terraform always works on a copy of the module, because the installed app must not change (a changed file would
  break its signature on a Mac), and the state path is written so that Windows paths work.
- `readiness.py`: the certificate check also trusts certifi's list. A packed Python looks for the computer's own list where the
  building computer keeps it, finds none on most others, and would report every site's certificate as invalid.
- `terraform/google/variables.tf`: one description reworded.
- `entry.py`: new. Text comes out as UTF-8 on every system.

Everything else is unchanged. To take a newer Launchkit, copy the same files, make these changes again, update the commit
above and run the tests.

## Packages

`requirements.txt` holds exact versions with checksums. After a change in `requirements.in`:

```
uv pip compile requirements.in --universal --python-version 3.11 --generate-hashes --no-header -o requirements.txt
```
