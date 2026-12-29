---
id: TASK-2.2
title: Добавить версию puk и команду puk --version
status: Done
assignee: []
created_date: '2026-12-29T11:10:16Z'
updated_date: '2026-12-29T12:26:51Z'
field_updated_at:
  status: '2026-12-29T12:26:51.654Z'
  content: '2026-12-29T11:57:36.088Z'
labels: []
dependencies: []
documentation:
  - doc-3
modified_files:
  - package.json
  - src/cli.ts
  - src/test/cli.test.ts
parent_task_id: TASK-2
type: feature
ordinal: 13000
workflow_history:
  - at: '2026-12-29T11:10:17Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
  - at: '2026-12-29T11:49:17Z'
    from: Into Work
    status: In Progress
  - at: '2026-12-29T11:53:35Z'
    from: In Progress
    status: Review
    checked: {ac: [1, 2, 3]}
  - at: '2026-12-29T11:57:36Z'
    from: Review
    status: Human Review
  - at: '2026-12-29T12:26:51Z'
    from: Human Review
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Сопровождающему нужен единый источник версии, а пользователю — способ проверить, какая копия puk запущена.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Версия 0.1.0 задана в одном месте и доступна собранному CLI без исходников.
- [x] #2 puk --version выводит версию с кодом 0 вне проекта без Backlog.md, Orca и сети. Опция видна в справке.
- [x] #3 Тест сравнивает вывод с версией проекта. Сборка через make install для разработки сохранена.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Проверить через собранный CLI вывод --version вне проекта при PATH только с puk и наличие опции в --help.
2. Задать версию в корневом package.json и встроить её в CLI при сборке.
3. Проверить make install с временным BINDIR, типы, Biome и полный набор тестов.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Версия 0.1.0 задана в корневом package.json. Статический импорт version в src/cli.ts встраивает значение в бинарник при сборке. Commander обрабатывает --version до запуска проектных команд без сетевых запросов.

До реализации тесты на собранном CLI зафиксировали неизвестную опцию и отсутствие --version в справке. После реализации тест сравнивает stdout с версией проекта и проверяет код 0 и пустой stderr. Отдельно проверена справка.

Bun 1.5.0. Прошли bun run typecheck, bun run check, bun test (60 из 60) и make install с временным BINDIR. Вне проекта с PATH только из этого каталога установленный puk --version вывел 0.1.0 с кодом 0 и пустым stderr. В puk --help видна опция с русским описанием. Пользовательская установка не изменялась.

### Первое ревью 29.12.2026

Проверены изменения TASK-2.2 относительно 2a8e282. В истории один переход в Review, возвратов не было.

#### Standards

Нарушений стандартов проекта и замечаний по структуре кода нет. Опция зарегистрирована через Commander с русским описанием. Тест использует существующие средства запуска собранного CLI.

#### Spec

Все три критерия выполнены. Изменений за рамками задачи нет.

- AC 1. Единственный источник версии — корневой package.json. Временная сборка после замены версии на 0.1.1-review.1 вывела новое значение, ранее установленный бинарник сохранил 0.1.0.
- AC 2. В пустом каталоге с единственным puk в PATH и запретом сети и чтения исходников через sandbox-exec команда puk --version вывела 0.1.0 с кодом 0. В справке есть --version с описанием «Показать версию puk».
- AC 3. Тест сверяет stdout с версией проекта, проверяет код 0 и пустой stderr. make install с временным BINDIR прошёл. Пользовательская установка не менялась.

Bun 1.5.0. Прошли bun run typecheck, bun run check, bun test (60/60) и git diff --check по файлам задачи.

Итог — Standards 0, Spec 0. Критических замечаний нет. Задача передана в Human Review.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Добавлена автономная команда puk --version с версией из package.json. Вывод и справка проверены на собранном CLI и после make install, все 60 тестов и статические проверки прошли.
<!-- SECTION:FINAL_SUMMARY:END -->
