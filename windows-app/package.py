import os, shutil, zipfile
from pathlib import Path
os.chdir(Path(__file__).resolve().parent)
exe = Path("build/openClipStudio.exe")
shutil.copyfile("build/host.exe",exe)
# Reuse compressed local file records. Rebuild offsets after the Windows PE stub.
with zipfile.ZipFile("build/runtime.zip") as runtime, zipfile.ZipFile(exe,"a",zipfile.ZIP_DEFLATED) as z:
    entries = runtime.infolist()
    for index, info in enumerate(entries):
        if any(token in info.filename for token in ("/tests/", "/test/", "/include/", "/~", "/pip/", "/direct_url.json")):
            continue
        end = entries[index+1].header_offset if index+1 < len(entries) else runtime.start_dir
        remaining = end - info.header_offset
        runtime.fp.seek(info.header_offset)
        info.header_offset = z.fp.tell()
        while remaining:
            data = runtime.fp.read(min(remaining, 1024*1024))
            if not data: raise EOFError(info.filename)
            z.fp.write(data)
            remaining -= len(data)
        z.filelist.append(info)
        z.NameToInfo[info.filename] = info
    z.start_dir = z.fp.tell()
    z.write("start.py")
    z.write("../clipper/config.yaml","clipper/config.yaml")
    for root,target in [("../clipper/src/clipper","clipper/src/clipper"),("build/ui","clipper/src/clipper/web/dist")]:
        for f in Path(root).rglob("*"):
            if not f.is_file() or "__pycache__" in f.parts or "dist" in f.parts: continue
            if f.suffix in (".py",".html",".svg",".js",".css",".json",".png",".ico",".woff2"):
                z.write(f,Path(target)/f.relative_to(root))
print(exe.stat().st_size)
