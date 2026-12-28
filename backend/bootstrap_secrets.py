"""Initialize private Docker volumes once, without printing credentials."""
import os
from pathlib import Path
import secrets


def generate(path, owner):
    if not path.exists():
        temp = path.with_suffix('.tmp')
        temp.write_text(secrets.token_hex(32)+'\n')
        temp.replace(path)
    if not path.read_text().strip():
        raise SystemExit(f'Empty credential: {path}')
    path.chmod(0o400)
    os.chown(path, owner, owner)


if __name__ == '__main__':
    os.umask(0o077)
    admin = Path('/db-private/db_admin')
    app = Path('/app-private/db_app')
    copy = Path('/db-private/db_app')
    if copy.exists() and (not admin.exists() or not app.exists() or app.read_bytes()!=copy.read_bytes()):
        raise SystemExit('Проверьте соответствие томов db-private и app-private')
    generate(admin, 999)
    generate(app, 10001)
    # The PostgreSQL entrypoint needs this copy when it creates the app role.
    if not copy.exists():
        temp = copy.with_suffix('.tmp')
        temp.write_bytes(app.read_bytes())
        temp.replace(copy)
    copy.chmod(0o400)
    os.chown(copy, 999, 999)
    os.chown('/app-private', 10001, 10001)

    # Older standalone nginx containers created the local TLS files as root.
    tls = Path('/etc/delo-tls')
    os.chown(tls, 10001, 10001)
    for name in ('privkey.pem', 'fullchain.pem'):
        if (tls/name).exists():
            os.chown(tls/name, 10001, 10001, follow_symlinks=False)
