---
id: TASK-2.4
title: Устанавливать puk глобально через npm install -g puk-cli
status: Into Work
assignee: []
created_date: '2026-12-29T11:10:17Z'
updated_date: '2026-12-29T11:14:33Z'
field_updated_at:
  status: '2026-12-29T11:14:33.503Z'
labels: []
dependencies:
  - TASK-2.3
documentation:
  - doc-3
parent_task_id: TASK-2
type: feature
ordinal: 15000
workflow_history:
  - at: '2026-12-29T11:10:17Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Одна команда должна выбирать подходящий бинарник. Проверять упаковку на локальных сборках без публикации в публичный npm.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Основной пакет предоставляет команду puk и ссылается через optionalDependencies на четыре платформенных пакета ровно своей версии. В пакетах только необходимые файлы.
- [ ] #2 В чистом npm-префиксе на каждой целевой платформе установлена нужная сборка. Проверены версия и справка без Bun, а также передача Ctrl+C воркеру.
- [ ] #3 Для отсутствующего бинарника и неподдерживаемой платформы показана понятная ошибка. Backlog.md и Orca устанавливаются отдельно, при их отсутствии нужная команда даёт подсказку. Предпросмотр работает без Orca.
<!-- AC:END -->
