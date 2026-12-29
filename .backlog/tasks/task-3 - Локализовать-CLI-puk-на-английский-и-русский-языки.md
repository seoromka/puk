---
id: TASK-3
title: Локализовать CLI puk на английский и русский языки
status: Into Work
assignee: []
created_date: '2026-12-29T11:10:46Z'
updated_date: '2026-12-29T11:14:34Z'
field_updated_at:
  status: '2026-12-29T11:14:33.999Z'
labels: []
dependencies: []
documentation:
  - doc-3
type: feature
ordinal: 22000
workflow_history:
  - at: '2026-12-29T11:10:46Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Отдельная работа после v0.1.0. Пользователь должен получать справку и сообщения CLI на языке своей системы. Первый релиз сохраняет русский интерфейс.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 При русской и английской системной локали автоматически выбирается соответствующий язык справки, уведомлений и ошибок.
- [ ] #2 В обеих локалях одинаково работают имена команд, флаги, конфигурация и пользовательские статусы доски. Проверены примеры успешной команды и ошибки.
<!-- AC:END -->
