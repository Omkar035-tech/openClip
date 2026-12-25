import os, sys, shutil, zipfile
from pathlib import Path
os.chdir(Path(__file__).resolve().parent)
build=Path('build')
build.mkdir(exist_ok=True)
base=Path(sys.base_prefix)
def tree(root,target,skip=()):
    for d,dirs,files in os.walk(root):
        dirs[:]=sorted(set(dirs)-set(skip)-{'__pycache__','.git'})
        for f in sorted(files):
            if f.startswith('_editable') or f.endswith(('.pyc','.env')): continue
            src=Path(d)/f
            z.write(src,Path(target)/src.relative_to(root))
with zipfile.ZipFile(build/'runtime.zip','w',zipfile.ZIP_DEFLATED,compresslevel=2) as z:
    for p in base.iterdir():
        if p.suffix in ('.exe','.dll') or p.name=='LICENSE.txt': z.write(p,'runtime/'+p.name)
    for folder in ('DLLs','Lib','tcl'):
        tree(base/folder,'runtime/'+folder,['site-packages'])
    tree('../clipper/.venv/Lib/site-packages','runtime/Lib/site-packages')
    for name in ('ffmpeg.exe','ffprobe.exe'): z.write(shutil.which(name),'runtime/'+name)
    for name in ('assets','fonts','music_library','styles'): tree('../clipper/'+name,'clipper/'+name)
print((build/'runtime.zip').stat().st_size)
