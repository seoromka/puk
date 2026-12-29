---
id: TASK-2.8
title: Автоматизировать выпуск по тегу через make release и GitHub Actions
status: Into Work
assignee: []
created_date: '2026-12-29T11:10:45Z'
updated_date: '2026-12-29T11:14:33Z'
field_updated_at:
  status: '2026-12-29T11:14:33.781Z'
labels: []
dependencies:
  - TASK-2.7
documentation:
  - doc-3
parent_task_id: TASK-2
type: chore
ordinal: 19000
workflow_history:
  - at: '2026-12-29T11:10:46Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Сопровождающий задаёт версию один раз. Проверить процесс на тестовых артефактах без реальной публикации до TASK-2.10.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 make release VERSION=0.2.0 проверяет чистоту дерева и запускает проверки до изменения версии. При успехе обновляет единый источник версии, создаёт коммит и тег v0.2.0, отправляет их в GitHub.
- [ ] #2 Workflow для тега vX.Y.Z сверяет версию, проверяет код и сборки. После успешных проверок через npm Trusted Publishing выпускает четыре платформенных пакета, затем puk-cli. Постоянный npm-токен не требуется.
- [ ] #3 GitHub Release включает четыре архива, checksums.txt и автоматические Release Notes. Проверены остановка при ошибке и повторный запуск без повторной публикации вышедших версий.
<!-- AC:END -->
