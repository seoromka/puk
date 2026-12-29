---
id: TASK-2.2
title: Добавить версию puk и команду puk --version
status: Into Work
assignee: []
created_date: '2026-12-29T11:10:16Z'
updated_date: '2026-12-29T11:14:33Z'
field_updated_at:
  status: '2026-12-29T11:14:33.366Z'
labels: []
dependencies: []
documentation:
  - doc-3
parent_task_id: TASK-2
type: feature
ordinal: 13000
workflow_history:
  - at: '2026-12-29T11:10:17Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Сопровождающему нужен единый источник версии, а пользователю — способ проверить, какая копия puk запущена.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Версия 0.1.0 задана в одном месте и доступна собранному CLI без исходников.
- [ ] #2 puk --version выводит версию с кодом 0 вне проекта без Backlog.md, Orca и сети. Опция видна в справке.
- [ ] #3 Тест сравнивает вывод с версией проекта. Сборка через make install для разработки сохранена.
<!-- AC:END -->
