# PostgreSQL 16 для ДелоАОКБ

Схема 001 создаётся при импорте или первом запуске. Для переноса нужна пустая целевая база. **Не запускайте приложение с новой базой до завершения импорта**, иначе оно создаст администратора. Автоматического переноса при обновлении кода нет.

Старый сервер остановите, закройте формы регистрации. Из корня прежней установки создайте проверенный снимок командой `python3 backend/backup.py ~/delo-before-pg.sqlite3`. При нестандартном пути добавьте `--data-dir`. Для прежней установки в Docker используйте до переключения

```bash
docker compose -f compose.local.yaml stop server
docker compose -f compose.local.yaml run --rm --no-deps server python3 backend/backup.py /app/data/before-pg.sqlite3
```

Сохраните отдельную защищённую копию снимка вне сервера. Не удаляйте каталог data и том delo-data. Выберите один из вариантов запуска.

## Ubuntu, WSL или собственный PostgreSQL

Создайте отдельную пустую базу UTF-8 и пользователя с правом создавать объекты в собственной схеме. Пример для локального PostgreSQL на Ubuntu после установки пакетов postgresql и postgresql-client

```bash
sudo -u postgres createuser --pwprompt delo_app
sudo -u postgres createdb -O delo_app -E UTF8 delo
```

В домашнем файле ~/.pgpass задайте строку `127.0.0.1:5432:delo:delo_app:ПАРОЛЬ` и установите права `chmod 600 ~/.pgpass`. На удалённом сервере используйте проверку сертификата через PGSSLMODE=verify-full и PGSSLROOTCERT. Настройки подключения должны сохраняться в окружении службы при каждом перезапуске.

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r backend/requirements.txt
export DELO_DB=postgres PGHOST=127.0.0.1 PGPORT=5432 PGUSER=delo_app PGDATABASE=delo
python3 backend/migrate_postgres.py ~/delo-before-pg.sqlite3 --dry-run
python3 backend/migrate_postgres.py ~/delo-before-pg.sqlite3
python3 backend/server.py
```

Для установки с нуля пропустите обе команды импорта. Для Office используйте `bash scripts/start-office.sh` вместо последней команды. Из исходников сначала соберите frontend через `npm ci` и `npm run build:server`. В готовом ZIP frontend уже собран. При DELO_DB=postgres сбой подключения останавливает запуск. Без этой переменной также используется PostgreSQL. SQLite включается только через DELO_DB=sqlite.

## Docker Compose 2.24.4 и новее из репозитория

Для чистой установки из репозитория выполните `docker compose up -d --build`. Дождитесь готовности server и получите первый пароль admin через `docker compose exec server cat /app-private/initial-admin`. Смените его в профиле. Удалите старый файл через `docker compose exec server unlink /app-private/initial-admin`. Обновления не сбрасывают пароль. Храните тома pg-data, db-private и app-private вместе. Сервис credentials создаёт случайные пароли базы при первом запуске. Не используйте down -v.

Для переноса SQLite из корня проекта в Bash сначала запустите только базу с генерацией секретов

```bash
delo_pg() { docker compose "$@"; }
delo_pg build
delo_pg up -d --wait db
mkdir -p -m 700 "$HOME/.delo-secrets"
```

Если PostgreSQL уже был настроен через файлы ~/.delo-secrets/admin и ~/.delo-secrets/app, сохраните прежние секреты и запускайте существующую базу командой `docker compose -f compose.server.yaml -f compose.postgres.yaml up -d --build`. Повторная миграция ей не нужна.

Для импорта из локального снимка скопируйте его с правами чтения UID 10001 в защищённый каталог. Пример для обычного Docker с root на Linux

```bash
sudo install -o 10001 -m 400 ~/delo-before-pg.sqlite3 $HOME/.delo-secrets/source.sqlite3
import_delo() {
  delo_pg run --rm --no-deps -v "$HOME/.delo-secrets/source.sqlite3:/source.sqlite3:ro" server python3 backend/migrate_postgres.py /source.sqlite3 "$@"
}
import_delo --dry-run
import_delo
```

Если снимок сделан внутри прежнего тома Docker, используйте вместо этих команд следующие, сохранив имя проекта Compose

```bash
delo_pg run --rm --no-deps -v "${COMPOSE_PROJECT_NAME:-$(basename "$PWD" | tr '[:upper:]' '[:lower:]')}_delo-data:/old:ro" server python3 backend/migrate_postgres.py /old/before-pg.sqlite3 --dry-run
```

Убедитесь, что имя тома совпадает с выводом docker volume ls. После успешной проверки повторите команду без --dry-run.

После успешного импорта используйте прежний логин и пароль.

```bash
delo_pg up -d
delo_pg ps -a
curl -fsS http://127.0.0.1:8080/health/ready
```

Для проверки входите под регистратором и получателем, сверьте журнал, старые версии, файлы, права и очередной номер до разрешения записи сотрудникам.

## Что переносится и как откатить

Импорт читает SQLite только для чтения, проверяет целостность и выполняет запись в одной транзакции. Проверяются значения всех вставленных строк, включая байты файлов, количества, связи и размеры вложений в версиях. Переносятся сотрудники с хешами паролей, права, типы, карточки с решениями и ознакомлением, версии, файлы, журнал и счётчики. Индекс участников строится заново. Нулевые символы поискового текста заменяются пробелами. Оригиналы остаются побайтно неизменными. Сеансы, попытки входа и временные резервы исключены. Повторный запуск на заполненной базе отклоняется.

До начала записи в PostgreSQL можно остановить новую службу и вернуться к прежней SQLite. После появления новых записей автоматического обратного переноса нет. Не запускайте обе версии одновременно.

Для резервирования PostgreSQL используйте `pg_dump -Fc -f ~/delo-backup.dump` с настроенным окружением либо `delo_pg exec -T db pg_dump -U postgres -d delo -Fc > ~/delo-backup.dump`. Используйте новое имя, права 600, проверьте код завершения и тестовое восстановление в отдельную базу. Дамп включает сеансы. После восстановления до запуска приложения очистите таблицы sessions, attempts и reservations в схеме приложения. Храните дампы отдельно от сервера.

В этой версии JSON карточек хранится в TEXT, вложения в BYTEA. Для совместимости с SQLite запись сериализуется транзакционной блокировкой PostgreSQL, чтение выполняется параллельно. В стандартном Docker Compose события доставляются отдельному WebSocket-сервису через Redis. В автономном режиме используйте один процесс. Тест импорта `python3 backend/check_postgres.py` предназначен исключительно для отдельной пустой тестовой базы и оставляет синтетические записи.
