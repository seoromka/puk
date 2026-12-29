---
id: TASK-2.9
title: Оформить GitHub и руководства на английском и русском
status: Done
assignee: []
created_date: '2026-12-29T11:10:46Z'
updated_date: '2026-12-29T14:26:26Z'
field_updated_at:
  status: '2026-12-29T14:26:26.409Z'
  content: '2026-12-29T13:51:22.448Z'
labels: []
dependencies:
  - TASK-2.1
documentation:
  - doc-3
modified_files:
  - README.md
  - README.ru.md
  - CONTRIBUTING.md
parent_task_id: TASK-2
type: docs
ordinal: 23000
workflow_history:
  - at: '2026-12-29T11:10:46Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
  - at: '2026-12-29T12:39:44Z'
    from: Into Work
    status: In Progress
  - at: '2026-12-29T12:52:13Z'
    from: In Progress
    status: Review
    checked: {ac: [2, 3]}
  - at: '2026-12-29T12:55:26Z'
    from: Review
    status: In Progress
  - at: '2026-12-29T13:09:13Z'
    from: In Progress
    status: Review
  - at: '2026-12-29T13:51:22Z'
    from: Review
    status: Human Review
  - at: '2026-12-29T14:26:26Z'
    from: Human Review
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Посетитель seoromka/puk должен понять, как доска управляет агентами, и пройти путь от установки до первого запуска. Содержание и пример процесса заданы в doc-3.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Схема Mermaid соответствует примеру YAML и готовым промптам. По инструкции проверены инициализация, предпросмотр и запуск в Orca.
- [x] #2 Описаны требования, установка, переход с make install с проверкой PATH, обновление, перезапуск воркеров, откат и удаление. CONTRIBUTING.md объясняет локальную разработку, проверки и выпуск.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Сверить doc-3, состояние CLI и GitHub, настроить описание и Topics при наличии доступа.
2. Подготовить README.md, README.ru.md и CONTRIBUTING.md с единым примером и разграничить доступные и планируемые команды.
3. Проверить оба примера на временной доске через init, preview, status и старт в Orca без выдачи задач. Выполнить проверки проекта и передать результаты в Review.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### Документация и проверка 29.12.2026

До начала работы в TASK-2.9 не было Implementation Notes. Учтены doc-3, decision-1, записи TASK-2 и TASK-2.1, а также завершённая TASK-3. Обе локали уже доступны в этой сборке. Команды npm, обновления и автоматического выпуска описаны для релизной версии отдельно от доступной сейчас локальной сборки.

- AC 1 частично. Английский README.md и русский README.ru.md связаны, добавлены бейджи npm, MIT и CI. Публичный GitHub API вернул пустые description и topics. Для About требуется авторизованный доступ к seoromka/puk. В этом окружении нет gh и HTTPS-авторизации Git, браузерный хост недоступен, Chrome дважды не ответил, а плагин GitHub не поддерживает редактирование About. Координатору передано сообщение. Описание по doc-3 — «puk — AI agent orchestration for Backlog.md and Orca.». Предлагаемые Topics — ai-agents, agent-orchestration, backlog-md, orca, cli, typescript, bun. Реестр вернул HTTP 404 для puk-cli/0.1.0, GitHub Actions показывает 0 workflows. Динамические бейджи вернут значения после публикации. В TASK-2.7 сверить имя ci.yml с фактическим workflow.
- AC 2. С обоими примерами из README на отдельных временных досках Backlog.md 2.1.1 прошли первый и повторный puk init с тремя автоматическими этапами и без перезаписи YAML. На обеих досках worker start --preview и status показали одну TASK-1 в Planning и 0/1 занятых мест. После Ctrl+C карточки возвращены в ручной To Do. Для обеих конфигураций обычный puk worker start подключился к реальной Orca и Backlog.md с пустой очередью. Подтверждён status живого воркера и штатная остановка. Новых агентов не запускал.
- AC 3. Описаны требования, установка, миграция с make install, проверка PATH, обновление, перезапуск, восстановление, откат и удаление. CONTRIBUTING.md описывает разработку, проверки, сборку и порядок публикации. Проверены локальные ссылки и якоря, соответствие YAML протестированным файлам, SHA-256 четырёх имеющихся архивов.

Bun 1.5.0. Отдельно прошли 12 тестов src/test/cli.test.ts. Полный bun test прошёл, 64 теста, 519 проверок. bun run typecheck, bun run check и git diff --check прошли. Код-ревью и коммиты не выполнялись.

### Первое ревью 29.12.2026

В истории один переход в Review, возвратов не было. Проверил README.md относительно 148039e и новые README.ru.md и CONTRIBUTING.md. Оба направления проверил самостоятельно, поскольку автоматическая проверка разрешений отклонила запуск дополнительных воркеров Orca.

#### Standards

Нарушений правил проекта не обнаружил. В обеих версиях примера статус меняет исполнитель этапа, как требует decision-1. Отчёт worker_done отделён от смены статуса. Термины соответствуют doc-1 и doc-2. Локальные ссылки и якоря во всех трёх документах проверены.

#### Spec

1. **Блокирует приёмку по AC 1** — «В GitHub заполнены описание и Topics». При ревью GET https://api.github.com/repos/seoromka/puk вернул `description: null` и `topics: []`. В GitHub About с правами на редактирование репозитория нужно сохранить описание из doc-3 «puk — AI agent orchestration for Backlog.md and Orca.» и Topics, затем проверить оба поля через публичный API. Предложенные темы есть в предыдущей записи. Исправление README само по себе эти поля не заполнит.

Обе версии README связаны, разметка трёх бейджей есть в строках 3–7. Данные для динамических бейджей появятся отдельно от правки About. На момент проверки у GitHub Actions 0 workflows, npm для puk-cli/latest вернул 404. При выполнении TASK-2.7 нужно сверить имя ci.yml с реальным файлом.

AC 2. В обеих версиях Mermaid, YAML и промпты согласованы, включая возвраты из Code Review и Review в Development. На двух временных досках Backlog.md 2.1.1 повторил первый и повторный puk init с примерами из README. Настройки сохранились, 3 автоматических этапа. Для каждой локали worker start --preview и status показали TASK-1 в Planning и 0/1 занятых мест. Подключение к живой Orca с пустой очередью проверено исполнителем по предыдущей записи, повторно его не запускал.

AC 3. Описаны установка, переход с make install и проверка PATH, обновление, перезапуск, откат и удаление. CONTRIBUTING.md разделяет доступные проверки и будущий выпуск. Языки сверены с фактической реализацией TASK-3. Прошли bun test src/test/cli.test.ts (12 из 12), bun run typecheck, bun run check, git diff --check и проверка SHA-256 четырёх локальных архивов.

Итог — Standards 0 замечаний, Spec 1 критическое замечание по GitHub About и Topics. Вернул в In Progress без коммита. При повторном ревью проверить AC 1 и последствия исправления.

### Повторная работа по AC 1 · 29.12.2026

Дважды проверил публичный API seoromka/puk, в том числе с запросом без кеша. Оба раза получил `description: null` и `topics: []`. Локальные README уже содержат взаимные ссылки и три бейджа. Изменять документацию и код не требовалось. Для записи в GitHub нет авторизованной CLI-сессии. Координатору отправлено сообщение о блокировке. Браузер исключён по просьбе пользователя.

В авторизованной сессии GitHub CLI с правами на редактирование репозитория выполнить команду с описанием из doc-3 и темами из предыдущей записи, затем проверить ответ публичного API.

```sh
gh repo edit seoromka/puk --description "puk — AI agent orchestration for Backlog.md and Orca." --add-topic ai-agents --add-topic agent-orchestration --add-topic backlog-md --add-topic orca --add-topic cli --add-topic typescript --add-topic bun
curl -fsSL https://api.github.com/repos/seoromka/puk | jq '{description, topics}'
```

Команду записи не выполнял. AC 1 и переход в Review ожидают подтверждения обоих полей. Прошли 12 тестов CLI отдельно, полный bun test (64 теста, 519 проверок), bun run typecheck, bun run check и git diff --check. Коммитов и код-ревью не было.

По просьбе пользователя прежний критерий №1 удалён. Описание и Topics в GitHub пользователь заполнит самостоятельно позже. Замечание первого ревью снято. Оба оставшихся критерия выполнены.

### Повторное ревью 29.12.2026

База — HEAD (4fa6a3f). Проверил единственное замечание возврата из Review в In Progress в 12:55 UTC и последствия доработки. По просьбе пользователя прежний критерий №1 удалён. Описание и Topics в GitHub пользователь заполнит самостоятельно. Замечание снято, проверка заполнения этих полей больше не входит в задачу.

Сравнил критерии с HEAD. Прежние №2 и №3 сохранились дословно и отмечены выполненными под номерами 1 и 2. По заметкам исполнителя и времени изменения файлов после возврата руководства не менялись. В обоих README сохранились взаимные ссылки и разметка бейджей npm, MIT и CI. Регрессий из-за удаления критерия и критических замечаний нет. Задача передана в Human Review.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Готовы двуязычные инструкции и CONTRIBUTING.md. На временных досках проверены оба примера и подключение воркера к Orca. Оба действующих критерия выполнены. Описание и Topics в GitHub пользователь заполнит позже.
<!-- SECTION:FINAL_SUMMARY:END -->
