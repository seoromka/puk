---
id: TASK-2.3
title: Собрать бинарники puk для macOS и Linux
status: Into Work
assignee: []
created_date: '2026-12-29T11:10:17Z'
updated_date: '2026-12-29T11:14:33Z'
field_updated_at:
  status: '2026-12-29T11:14:33.435Z'
labels: []
dependencies:
  - TASK-2.2
documentation:
  - doc-3
parent_task_id: TASK-2
type: feature
ordinal: 14000
workflow_history:
  - at: '2026-12-29T11:10:17Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Пользователь должен получить готовую сборку для своего компьютера через npm или GitHub Release.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Сборка создаёт четыре архива из таблицы doc-3 и checksums.txt с SHA-256. Распакованный puk имеет право на исполнение.
- [ ] #2 На каждой целевой платформе без отдельного Bun проверены контрольная сумма, puk --version и puk --help. Linux проверяется с glibc.
<!-- AC:END -->
