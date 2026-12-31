#!/usr/bin/env python3
"""Records `validationroom demo` for the README and the homepage.

Runs the built command in a real terminal session, keeps what it prints with its
colours, and draws that as a video and a GIF. The words are the command's own.
Only the pauses, so that it can be read, are added here.

  python3 scripts/record-demo.py packages/cli/dist/cli.js

Needs Google Chrome, Playwright for Python, ffmpeg and the DejaVu fonts. Run it again when what the
demo prints changes. Writes docs/brand/demo.gif, docs/brand/demo.png,
apps/web/public/demo.mp4 and apps/web/public/demo.png.
"""
import html, os, pty, re, select, shutil, struct, subprocess, sys, tempfile, termios, fcntl, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
COLUMNS, ROWS = 92, 30
COMMAND = "npx validationroom demo"
PROMPT = "Press Enter to"


def run(cli):
    """What the command prints, in one piece for each time it stops and waits."""
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(tempfile.gettempdir())
        env = {k: v for k, v in os.environ.items() if k not in ("CI", "NO_COLOR")}
        env.update(TERM="xterm-256color", NO_PROXY="127.0.0.1,localhost")
        os.execvpe("node", ["node", str(cli), "demo"], env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLUMNS, 0, 0))
    pieces, heard, last = [], "", time.time()
    while True:
        ready, _, _ = select.select([fd], [], [], 0.2)
        if ready:
            try:
                data = os.read(fd, 65536)
            except OSError:
                break
            if not data:
                break
            heard += data.decode("utf-8", "replace")
            last = time.time()
        elif heard.count(PROMPT) > 0 and time.time() - last > 0.4:
            pieces.append(heard)
            heard = ""
            os.write(fd, b"\r")
        elif time.time() - last > 20:
            raise SystemExit("The command stopped answering.")
    pieces.append(heard)
    _, status = os.waitpid(pid, 0)
    if status != 0 or len(pieces) != 3:
        raise SystemExit(f"The demo didn't run as it should ({status}, {len(pieces)} parts).")
    return pieces


def lines_of(text):
    """Lines of (character, style) from terminal output, wrapped as a terminal wraps."""
    style, lines, line = set(), [], []
    names = {"1": "bold", "2": "dim", "31": "red", "32": "green", "33": "amber", "90": "dim"}
    ends = {"22": {"bold", "dim"}, "39": {"red", "green", "amber", "dim"}, "0": set(names.values())}
    for code, char in re.findall(r"\x1b\[([0-9;?]*[A-Za-z])|(.|\n)", text.replace("\r", "")):
        if code:
            if code.endswith("m"):
                for part in code[:-1].split(";"):
                    if part in names:
                        style = style | {names[part]}
                    elif part in ends:
                        style = style - ends[part]
        elif char == "\n":
            lines.append(line)
            line = []
        else:
            if len(line) == COLUMNS:
                lines.append(line)
                line = []
            line.append((char, " ".join(sorted(style))))
    return lines + ([line] if line else [])


def markup(lines, cursor):
    rows = []
    for line in lines[-ROWS:]:
        out, now = "", None
        for char, style in line:
            if style != now:
                out += ("</span>" if now is not None else "") + f'<span class="{style}">'
                now = style
            out += html.escape(char)
        rows.append(out + ("</span>" if now is not None else ""))
    if cursor:
        rows[-1] += '<i></i>'
    return "\n".join(rows)


def story(pieces):
    """(lines, cursor, seconds) for each picture."""
    start = [(c, "dim") for c in "$ "]
    shown = [start]
    yield shown, True, 0.8
    for end in range(2, len(COMMAND) + 1, 2):
        yield [start + [(c, "") for c in COMMAND[:end]]], True, 0.07
    shown = [start + [(c, "") for c in COMMAND]]
    yield shown, True, 0.5
    shown = shown + [[]]
    holds = [3.2, 7.0, 5.0]
    for index, piece in enumerate(pieces):
        for line in lines_of(piece.lstrip("\r\n") if index else piece):
            shown = shown + [line]
            words = "".join(char for char, _ in line).strip()
            # A beat at each step's title and at the line that matters.
            pause = 0.9 if re.match(r"\d\. |Now try|Opened up|✗", words) else 0.6 if words.startswith("Nothing looks") else 0.06
            yield shown, False, pause
        yield shown, index < 2, holds[index]
        shown = shown + [[]]


PAGE = """<style>
@font-face{font-family:M;src:url(%s)} @font-face{font-family:M;font-weight:700;src:url(%s)}
*{margin:0} body{background:#111;color:#e9e9e9;width:1200px;height:%dpx;padding:28px 30px;box-sizing:border-box}
pre{font:20.4px/%dpx M;white-space:pre;font-variant-ligatures:none}
.bold{font-weight:700}.dim{color:#9a9a9a}.red{color:#f0666a}.green{color:#5bbd6c}.amber{color:#ffb224}
i{display:inline-block;width:11px;height:22px;margin-left:2px;background:#e9e9e9;vertical-align:-4px}</style><pre id=t></pre>"""


def main():
    # The face Menlo comes from, so it looks as it does in a Mac's own terminal.
    font = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono"
    height, step = 28 * 2 + ROWS * 28, 28
    work = Path(tempfile.mkdtemp())
    script, count = [], 0
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("google-chrome"), args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 1200, "height": height})
        (work / "p.html").write_text(PAGE % (f"file://{font}.ttf", f"file://{font}-Bold.ttf", height, step))
        page.goto(f"file://{work}/p.html")
        page.evaluate("document.fonts.ready")
        for lines, cursor, seconds in story(run(Path(sys.argv[1]).resolve())):
            page.eval_on_selector("#t", "(e, h) => { e.innerHTML = h }", markup(lines, cursor))
            page.screenshot(path=str(work / f"{count}.png"))
            script.append((count, seconds))
            count += 1
        browser.close()
    listing = "".join(f"file '{n}.png'\nduration {s}\n" for n, s in script) + f"file '{script[-1][0]}.png'\n"
    (work / "list.txt").write_text(listing)
    brand, public = ROOT / "docs/brand", ROOT / "apps/web/public"
    public.mkdir(exist_ok=True)
    source = ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(work / "list.txt")]
    subprocess.run([*source, "-vf", "fps=12,format=yuv420p", "-c:v", "libx264", "-crf", "27", "-preset", "veryslow",
                    "-tune", "animation", "-movflags", "+faststart", str(public / "demo.mp4")], check=True)
    subprocess.run([*source, "-vf", "fps=8,split[a][b];[a]palettegen=max_colors=24[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
                    str(brand / "demo.gif")], check=True)
    # The still is the moment the hole shows, for people who don't want movement.
    still = next(n for n, s in reversed(script[:-1]) if s == 7.0)
    for place in (brand, public):
        shutil.copy(work / f"{still}.png", place / "demo.png")
    print(f"{sum(s for _, s in script):.0f} seconds")
    shutil.rmtree(work)


main()
