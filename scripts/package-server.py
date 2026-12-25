"""Bundle only runtime code and the previously built same-origin frontend."""
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1]) if len(sys.argv) > 1 else root/'DeloAOKB-server.zip'
web = root/'dist-server'
files = list(web.glob('assets/*')) + [web/name for name in ('index.html', 'delo.svg', 'delo-aokb.svg')]
if not any(b'/api/v1' in path.read_bytes() for path in web.glob('assets/*.js')):
    raise SystemExit('Выполните npm run build:server')
files.extend(root/'backend'/name for name in (
    'server.py', 'storage.py', 'documents.py', 'incoming.py', 'workflow.py', 'backup.py'))
with ZipFile(target, 'x', ZIP_DEFLATED) as archive:
    for path in files:
        archive.write(path, 'DeloAOKB/'+path.relative_to(root).as_posix())
    archive.write(root/'docs/server.md', 'DeloAOKB/README.md')
print(target)
