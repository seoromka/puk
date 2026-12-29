---
id: TASK-2.10
title: Выпустить puk v0.1.0 под ручным контролем и проверить установку
status: Into Work
assignee: []
created_date: '2026-12-29T11:10:46Z'
updated_date: '2026-12-29T11:14:33Z'
field_updated_at:
  status: '2026-12-29T11:14:33.926Z'
labels: []
dependencies:
  - TASK-2.6
  - TASK-2.8
  - TASK-2.9
documentation:
  - doc-3
parent_task_id: TASK-2
type: task
ordinal: 21000
workflow_history:
  - at: '2026-12-29T11:10:46Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Первый публичный выпуск проводит сопровождающий. До его подтверждения не отправлять релизный тег и не публиковать пакеты. Для первой публикации использовать проверенные сборки v0.1.0.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Сопровождающий проверил имена и права, подтвердил выпуск. Для всех пяти пакетов настроен Trusted Publishing из seoromka/puk с учётом первичной публикации.
- [ ] #2 В npm доступны все пять пакетов версии 0.1.0. В GitHub опубликован v0.1.0 с четырьмя архивами, проверяемыми SHA-256 и описанием изменений.
- [ ] #3 На чистой установке из публичного npm проверены npm install -g puk-cli, puk --version, puk upgrade --check и повторный puk upgrade. В тестовом проекте проверены init и worker start --preview.
- [ ] #4 В карточке записаны ссылки на релиз и npm, платформы и результаты проверок.
<!-- AC:END -->
