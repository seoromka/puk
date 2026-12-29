---
id: TASK-2.7
title: Проверять изменения и сборки в GitHub Actions
status: Into Work
assignee: []
created_date: '2026-12-29T11:10:45Z'
updated_date: '2026-12-29T11:14:33Z'
field_updated_at:
  status: '2026-12-29T11:14:33.712Z'
labels: []
dependencies:
  - TASK-2.1
  - TASK-2.4
documentation:
  - doc-3
parent_task_id: TASK-2
type: chore
ordinal: 18000
workflow_history:
  - at: '2026-12-29T11:10:45Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Перед выпуском нужна воспроизводимая проверка кода и установочных пакетов на целевых системах.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 При push в main проходят тесты, проверка типов, статический анализ и сборка. Проверки работают без личной сессии Orca.
- [ ] #2 Для всех четырёх платформ проверены запуск бинарника и установка тестовых npm-пакетов. Ошибка любой проверки видна в GitHub Actions и блокирует выпуск.
- [ ] #3 Обычный push в main не публикует пакеты, теги и GitHub Release.
<!-- AC:END -->
