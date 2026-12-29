---
id: TASK-3
title: Локализовать CLI puk на английский и русский языки
status: Done
assignee: []
created_date: '2026-12-29T11:10:46Z'
updated_date: '2026-12-29T12:26:51Z'
field_updated_at:
  status: '2026-12-29T12:26:51.971Z'
  content: '2026-12-29T12:11:30.138Z'
labels: []
dependencies: []
documentation:
  - doc-3
modified_files:
  - README.md
  - src/backlog/cli.ts
  - src/backlog/statuses.ts
  - src/backlog/tasks.ts
  - src/cli.ts
  - src/commands/init.ts
  - src/commands/retry.ts
  - src/commands/status.ts
  - src/commands/worker.ts
  - src/file-system/config.ts
  - src/file-system/run.ts
  - src/file-system/worker.ts
  - src/formatters/run.ts
  - src/i18n/commander.ts
  - src/i18n/en.ts
  - src/i18n/index.ts
  - src/i18n/ru.ts
  - src/orca/cli.ts
  - src/test/cli.test.ts
  - src/test/orca.test.ts
  - src/test/project.ts
  - src/test/worker.test.ts
type: feature
ordinal: 22000
workflow_history:
  - at: '2026-12-29T11:10:46Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
  - at: '2026-12-29T11:58:32Z'
    from: Into Work
    status: In Progress
  - at: '2026-12-29T12:07:29Z'
    from: In Progress
    status: Review
    checked: {ac: [1, 2]}
  - at: '2026-12-29T12:11:30Z'
    from: Review
    status: Human Review
  - at: '2026-12-29T12:26:51Z'
    from: Human Review
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Отдельная работа после v0.1.0. Пользователь должен получать справку и сообщения CLI на языке своей системы. Первый релиз сохраняет русский интерфейс.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 При русской и английской системной локали автоматически выбирается соответствующий язык справки, уведомлений и ошибок.
- [x] #2 В обеих локалях одинаково работают имена команд, флаги, конфигурация и пользовательские статусы доски. Проверены примеры успешной команды и ошибки.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Проверить выбор системной локали и справку на собранном CLI.
2. Локализовать уведомления и ошибки команд, воркера и интеграций, сохранив команды, YAML, данные очереди и статусы доски.
3. Проверить обе локали на успешных и ошибочных вызовах, выполнить typecheck, статические проверки и весь набор тестов.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
При получении задачи Implementation Notes были пусты. Реализован выбор языка по первой непустой LC_ALL, LC_MESSAGES, LANG, при их отсутствии используется системная локаль Intl. Для ru выбран русский, для en и остальных языков английский. Локализованы справка и ошибки Commander, init, status, retry, worker start, сообщения проверок YAML и интеграций с Backlog.md и Orca. Диагностика сторонних программ сохраняется в исходном виде. Имена команд, флаги, статусы доски, промпты, значения протокола Orca и формат состояния не менялись.

Проверено на собранном CLI с ru_RU.UTF-8 и en_US.UTF-8. Справка и подсказка --preview при опечатке --prevew локализованы, код ошибки 1, версия совпадает. Тесты проверяют приоритет локалей, успешный и ошибочный init с пользовательскими статусами и неизменным YAML, status одного воркера в разных локалях, retry и сбои интеграций. Полный LC_ALL=ru_RU.UTF-8 bun test прошёл (64 теста, 519 проверок), bun run typecheck, bun run check и git diff --check прошли. Текст причины ошибки, уже записанной воркером в снимок, остаётся на языке воркера при чтении из другого терминала. Версия и публикация не менялись. Код-ревью и коммиты не выполнялись.

### Первое ревью 29.12.2026

Проверены изменения TASK-3 относительно c51b682, включая новые файлы. В истории один переход из In Progress в Review, возвратов не было. Критических замечаний нет.

#### Standards

Нарушений обязательных правил кода не выявлено. Три рекомендации и один условный риск.

- Возможный Primitive Obsession. В src/commands/worker.ts:206–207 поля `dispatchError: dispatchError ?? configError` и `unconfirmed: Object.fromEntries(unconfirmed)` содержат готовый текст. Для собственных сообщений puk можно сохранять ключ и параметры, поддержав чтение старых строк.
- Возможный Duplicated Code. В src/commands/worker.ts:122,218, src/file-system/config.ts:106 и src/orca/cli.ts:248 повторяется `error instanceof Error ? error.message : error`. Можно унифицировать извлечение текста с src/backlog/cli.ts:10.
- Возможный Mysterious Name. В src/test/worker.test.ts:5–7 сочетание `run as invoke` и `checked as run` скрывает, какой вызов проверяет код выхода. Исходные имена run и checked понятнее.
- Условный риск по doc-3, раздел «GitHub». При сборке v0.1.0 из этого дерева выбор языка в src/i18n/index.ts:10–11 затронет первый релиз. Публикации в изменениях нет.

#### Spec

1. Средняя важность, AC #1 «автоматически выбирается соответствующий язык справки, уведомлений и ошибок». При разных локалях двух терминалов src/commands/status.ts:10,19 выводит причины из снимка на языке воркера. Временный проект, `LC_ALL=ru_RU.UTF-8 puk worker start --preview`, затем `backlog_pull_interval: 0` в YAML и после опроса `LC_ALL=en_US.UTF-8 puk status` дают «Dispatch stopped: Не удалось прочитать настройки…». Так же выводятся предупреждения unconfirmed. Для проверки исправления нужен тест смены языка с ошибкой. При совпадении локалей перевод корректен.
2. Условный риск выпуска, «Первый релиз сохраняет русский интерфейс». Собранный CLI выводит 0.1.0 и английскую справку при en_US.UTF-8. Чтобы выполнить doc-3, при подготовке v0.1.0 нужно исключить изменения TASK-3 из первого релиза. Версия и публикация в рамках ревью не менялись.

По AC #2 расхождений нет. В обеих локалях проверены справка, ошибки аргументов, успешный и ошибочный init, status. Тесты охватывают неизменность YAML, пользовательские статусы и поведение очереди. Прошли `LC_ALL=en_US.UTF-8 bun test` (64 теста, 519 проверок), `bun run typecheck`, `bun run check` и `git diff --check`.

Итог — Standards 4 замечания, самое существенное по коду касается хранения текста ошибок. Spec 2 замечания, основное ограничение — смешение языков в status при разных локалях процессов. Передано в Human Review.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Добавлен автоматический выбор русского и английского интерфейса CLI с сохранением команд, данных проекта и статусов доски. Оба критерия проверены на собранном бинарнике. Все 64 теста и статические проверки прошли.
<!-- SECTION:FINAL_SUMMARY:END -->
