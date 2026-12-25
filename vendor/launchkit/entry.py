"""What Planaria starts as `launch`: Launchkit's own command line, with text that prints the same on every system."""
import sys

for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        stream.reconfigure(encoding="utf-8", errors="replace")

from launchkit.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
