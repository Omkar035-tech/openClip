"""Run with the packaged interpreter, using a temporary WebView2 profile."""
import sys, os, time, tempfile, traceback
from pathlib import Path

root = Path(sys.executable).parent.parent
os.chdir(root / "clipper")
sys.path.insert(0, str(root / "clipper/src"))
os.environ["PATH"] = str(root / "runtime") + os.pathsep + os.environ["PATH"]
from clipper.desktop import launch_desktop_app, webview

create = webview.create_window
passed = []

def test_window(*args, **kwargs):
    window = create(*args, **dict(kwargs, hidden=True, confirm_close=False))
    def check():
        def wait_for(js):
            for _ in range(100):
                if window.evaluate_js(js):
                    return
                time.sleep(.1)
            raise AssertionError(js + " " + window.evaluate_js("document.body.innerText.slice(0,300)"))
        def click(label, scope="button"):
            wait_for(f"Array.from(document.querySelectorAll('{scope}')).some(b => b.innerText.trim() === '{label}' && (b.click(),true))")
        try:
            for tab in ["Source","Clips","Captions","Audio","Effects","Promos"]:
                click(tab, "#studio-grid button")
                wait_for(f"document.querySelector('#studio-grid button[aria-pressed=true]')?.innerText.trim() === '{tab}'")
                passed.append(tab)
            click("Custom Editor", "aside button")
            for label in ["Media & preview","Preview & inspector","Preview & timeline","Full studio"]:
                click(label)
                passed.append(label)
            click("Text")
            wait_for("document.body.innerText.includes('Bold Heading')")
            click("Add")
            wait_for("""document.querySelector('button[title^="Undo"]:enabled') !== null""")
            window.evaluate_js("""document.querySelector('button[title^="Undo"]').click()""")
            wait_for("""document.querySelector('button[title^="Redo"]:enabled') !== null""")
            window.evaluate_js("""document.querySelector('button[title^="Redo"]').click()""")
            wait_for("""document.querySelector('button[title^="Undo"]:enabled') !== null""")
            passed.append("Title, undo and redo")
            click("Quick Clip")
            wait_for("document.body.innerText.includes('Selected Moments')")
            passed.append("Quick Clip")
            click("Video Editor")
            wait_for("document.body.innerText.includes('Full studio')")
            passed.append("Video Editor")
            click("Long-Form Studio", "aside button")
            wait_for("document.querySelector('h1')?.textContent === 'Long-Form Studio'")
            passed.append("Long-Form Studio")
        except Exception:
            traceback.print_exc()
        finally:
            print(passed, flush=True)
            window.destroy()
    window.events.loaded += check
    return window

webview.create_window = test_window
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    os.environ["LOCALAPPDATA"] = profile
    launch_desktop_app()
assert len(passed) == 14
