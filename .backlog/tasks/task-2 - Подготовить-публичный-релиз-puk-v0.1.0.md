---
id: TASK-2
title: Подготовить публичный релиз puk v0.1.0
status: Into Work
assignee: []
created_date: '2026-12-29T11:10:16Z'
updated_date: '2026-12-29T11:14:33Z'
field_updated_at:
  status: '2026-12-29T11:14:33.225Z'
labels: []
dependencies: []
documentation:
  - doc-3
type: feature
ordinal: 11000
workflow_history:
  - at: '2026-12-29T11:10:16Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Пользователь должен установить puk без клонирования репозитория и обновлять его одной командой. Родительская карточка объединяет работы по выпуску. Саму публикацию контролирует человек в TASK-2.10.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 В seoromka/puk доступны исходники, MIT-лицензия, документация и выпуск v0.1.0 для четырёх платформ.
- [ ] #2 На чистой установке из npm работают puk --version, puk init и проверка обновлений. Проверен переход между версиями без потери данных проекта.
- [ ] #3 Работы по первому выпуску завершены, результаты проверки записаны в TASK-2.10.
<!-- AC:END -->
