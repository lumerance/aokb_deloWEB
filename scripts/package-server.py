"""Bundle only runtime code and the previously built same-origin frontend."""
from pathlib import Path
import sys
from importlib.metadata import distribution
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1]) if len(sys.argv) > 1 else root/'DeloAOKB-server.zip'
web = root/'dist-server'
files = list(web.glob('assets/*')) + [web/name for name in ('index.html', 'delo.svg', 'delo-aokb.svg')]
if not any(b'/api/v1' in path.read_bytes() for path in web.glob('assets/*.js')):
    raise SystemExit('Выполните npm run build:server')
files.extend(root/'backend'/name for name in (
    'server.py', 'postgres.py', 'migrate_postgres.py', '001_postgres.sql', 'requirements.txt', 'preview.py', 'realtime.py', 'storage.py', 'documents.py', 'incoming.py', 'workflow.py', 'backup.py'))
with ZipFile(target, 'x', ZIP_DEFLATED) as archive:
    # Include the portable Python implementation, without native speedups.
    package = distribution('websockets')
    if 'websockets=='+package.version not in (root/'backend/requirements.txt').read_text().splitlines():
        raise SystemExit('Установите зависимости из backend/requirements.txt')
    for file in package.files:
        if file.parts[0] == 'websockets' and file.suffix == '.py':
            archive.write(file.locate(), 'DeloAOKB/backend/'+str(file))
        elif file.name == 'LICENSE':
            archive.write(file.locate(), 'DeloAOKB/backend/websockets/LICENSE')
    for path in files:
        archive.write(path, 'DeloAOKB/'+path.relative_to(root).as_posix())
    archive.write(root/'scripts/start-office.sh', 'DeloAOKB/scripts/start-office.sh')
    archive.write(root/'docs/postgres.md', 'DeloAOKB/postgres.md')
    archive.write(root/'docs/server.md', 'DeloAOKB/README.md')
print(target)
