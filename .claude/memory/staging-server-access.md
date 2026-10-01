---
name: staging-server-access
description: "Вход пользователя на staging-сервер (с 29.09.2026): ssh tema-staging — ключ ~/.ssh/tema_staging у deploy; id_ed25519 с забытым паролем; логи и psql через deploy.sh compose"
metadata:
  node_type: memory
  type: reference
  originSessionId: 67c85ecb-bc73-403c-a858-bbf068ed7e11
  modified: 2026-09-30T09:03:16.611Z
---

**Вход (29.09.2026):** `ssh tema-staging` — запись в `~/.ssh/config` пользователя (HostName 5.42.107.126, User deploy, IdentityFile `~/.ssh/tema_staging`, IdentitiesOnly, UseKeychain). Ключ `tema_staging` создан и добавлен в `authorized_keys` пользователя `deploy` 29.09.2026.

- `~/.ssh/id_ed25519` на Mac защищён паролем, который пользователь не помнит, — для сервера не годится.
- `~/.ssh/tema_ci_staging` — ключ CI (GitHub Actions, `DEPLOY_SSH_KEY`), без пароля; для входа руками не использовать, только чтобы добавить другой ключ.
- Раньше `deploy` не пускал личные ключи (`Permission denied (publickey)`): его `authorized_keys` — копия root на момент `prepare-server.sh` плюс ключ CI.

**На сервере** (`cd /opt/tema/staging`):
- логи — `current/deploy/deploy.sh compose logs --since 1h worker bot | grep …`; ошибки и предупреждения pino — `grep -E '"level":(40|50)'`;
- SQL — `current/deploy/deploy.sh compose exec -u postgres postgres psql -U tema -d tema`;
- `deploy.sh compose …` можно и под root: блокировку `.deploy.lock` берут только deploy/rollback/infra, секреты расшифровываются в tmpfs. `deploy`/`rollback` — только под `deploy`.
- SQL без расшифровки секретов (для частых опросов): `docker exec -u postgres tema-staging-postgres-1 psql -U tema -d tema -X -t -A -c "…"`; SQL из файла с Mac — `ssh tema-staging '… psql …' < файл.sql` (`compose exec -T`).
- Машина (30.09.2026): hostname `temamarketplace-prod`, но это staging (контейнеры `tema-staging-*`); 2 vCPU, 1,9 ГБ RAM + 2 ГБ swap, диск 38 ГБ — после `docker builder prune -af` 30.09.2026 свободно ~28 ГБ (образы собирает CI, сервер только тянет из registry — build cache серверу не нужен). Штатный ключ age — `/etc/tema/age.key` (440); лишнюю копию `~deploy/tema-staging-age.key` (совпадала) удалил `shred -u` по просьбе пользователя 30.09.2026. Копии на Mac тоже больше нет (удалена 30.09.2026) — ключ у пользователя в менеджере паролей.
- Ловушки: `pgrep -f "<строка>"` внутри `ssh '…'` находит саму оболочку; фоновые задачи — через `nohup … > лог 2>&1 < /dev/null &` (ssh при этом может ждать конца задачи).

**Why:** 29.09.2026 полчаса ушло на вход: пароль ключа, чужие ключи у `deploy`.

**How to apply:** когда нужно что-то проверить на staging — давать пользователю команды для `ssh tema-staging`. Самому на сервер не ходить без явной просьбы. Связано: [[github-ci]], [[local-toolchain]].
