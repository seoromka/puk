---
id: TASK-1.2
title: Воркер проекта и очередь задач Backlog.md
status: Done
assignee:
  - '@codex'
created_date: '2026-12-28T14:42:25Z'
updated_date: '2026-12-28T15:02:33Z'
field_updated_at:
  status: '2026-12-28T14:59:32.849Z'
  assignee: '2026-12-28T14:54:12.581Z'
  content: '2026-12-28T15:02:33.443Z'
labels:
  - ready-for-agent
dependencies:
  - TASK-1.1
documentation:
  - doc-2
  - doc-1
decisions:
  - decision-1
modified_files:
  - README.md
  - src/backlog/tasks.ts
  - src/cli.ts
  - src/commands/status.ts
  - src/commands/worker.ts
  - src/core/queue.ts
  - src/file-system/config.ts
  - src/file-system/worker.ts
  - src/test/cli.test.ts
  - src/test/project.ts
  - src/test/worker.test.ts
parent_task_id: TASK-1
type: feature
ordinal: 3000
workflow_history:
  - at: '2026-12-28T14:42:25Z'
    status: To Do
  - at: '2026-12-28T14:54:12Z'
    from: To Do
    status: In Progress
  - at: '2026-12-28T14:59:32Z'
    author: '@codex'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4, 5, 6, 7]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## What to build

Оператор запускает puk worker start в каталоге проекта и видит в puk status, какие задачи готовы к выдаче и в каком порядке. На этом этапе очередь можно проверить на настоящей доске до подключения исполнителей Orca.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 В проекте работает один воркер. Повторный запуск в том же проекте завершается с пояснением, а воркер другого проекта независим.
- [x] #2 Воркер перечитывает доску с интервалом backlog_pull_interval в секундах, по умолчанию каждые 5 секунд. Перемещение карточки отражается в очереди без перезапуска.
- [x] #3 Ручные, ненастроенные и конечный статусы исключены из выдачи. Порядок и конечный статус определяются настройками Backlog.md.
- [x] #4 Задача доступна только после перехода всех её зависимостей в последний статус. Завершения агента недостаточно.
- [x] #5 Сначала идут доступные задачи из более поздних этапов доски, затем учитываются приоритет и порядок карточек внутри этапа.
- [x] #6 Цветной журнал отражает запуск и подключение к доске. Из другого терминала puk status показывает состояние воркера и упорядоченную очередь.
- [x] #7 Тесты через CLI проверяют изменение очереди при перемещении карточек, снятии последней зависимости, изменении приоритета и повторном запуске воркера.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Через публичный CLI проверить состояние остановленного и работающего воркера, запрет второго экземпляра, независимость проектов и цветной журнал.
2. Загружать статусы и карточки через Backlog.md CLI, отбирать автоматические этапы с завершёнными зависимостями и упорядочивать очередь.
3. Проверить обновление очереди после изменений на временных досках, запуск из второго терминала и остановку без запуска Orca.
4. Обновить README, проверить типы, Biome, сборку, все тесты и провести ревью.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Воркер читает статусы и порядок задач через Backlog.md CLI. В .puk/state/worker/ снимок очереди хранится в queue.json. Встроенный в Bun SQLite удерживает файловую блокировку worker.lock без хранения данных. Повторный запуск отклоняется. После Ctrl+C и SIGKILL проверен новый старт с изменившейся доской.

Проверены временные доски с перемещениями, изменением приоритетов и двумя зависимостями, включая завершённую архивную задачу. На доске puk отдельный терминал показал TASK-1.2 в In Progress, затем Worker: stopped.

Просмотр очереди разрешает явный human: false без исполнителя и промпта с проверкой лимитов. В TASK-1.3 перед запуском агента использовать строгий readConfig(). В этой задаче Orca не запускается. Изменение puk.yml требует перезапуска до TASK-1.7.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Добавлены puk worker start и puk status, изоляция проектов, цветной журнал и обновление очереди по backlog_pull_interval. Проверены фильтрация по статусам, зависимости и порядок этапов, приоритетов и карточек. После исправлений ревью прошли bun run typecheck, bun run check, bun run build и все 17 CLI-тестов.
<!-- SECTION:FINAL_SUMMARY:END -->
