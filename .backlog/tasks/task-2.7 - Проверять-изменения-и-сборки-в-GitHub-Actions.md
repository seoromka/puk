---
id: TASK-2.7
title: Проверять изменения и сборки в GitHub Actions
status: Done
assignee: []
created_date: '2026-12-29T11:10:45Z'
updated_date: '2026-12-29T15:38:16Z'
field_updated_at:
  status: '2026-12-29T15:38:16.143Z'
  content: '2026-12-29T15:38:16.143Z'
labels: []
dependencies:
  - TASK-2.1
  - TASK-2.4
documentation:
  - doc-3
modified_files:
  - .github/workflows/ci.yml
  - CONTRIBUTING.md
parent_task_id: TASK-2
type: chore
ordinal: 18000
workflow_history:
  - at: '2026-12-29T11:10:45Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
  - at: '2026-12-29T15:22:33Z'
    from: Into Work
    status: In Progress
  - at: '2026-12-29T15:30:31Z'
    from: In Progress
    status: Review
    checked: {ac: [3]}
  - at: '2026-12-29T15:38:16Z'
    from: Review
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Перед выпуском нужна воспроизводимая проверка кода и установочных пакетов на целевых системах.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 При push в main проходят тесты, проверка типов, статический анализ и сборка. Проверки работают без личной сессии Orca.
- [ ] #2 Для всех четырёх платформ проверены запуск бинарника и установка тестовых npm-пакетов. Ошибка любой проверки видна в GitHub Actions и блокирует выпуск.
- [x] #3 Обычный push в main не публикует пакеты, теги и GitHub Release.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Проверить наличие CI и запуск тестов проекта с Backlog.md без личной сессии Orca. Использовать существующие проверки архивов и установки из TASK-2.3 и TASK-2.4.
2. Добавить ci.yml для push в main и вызова из будущего релиза. Один раз выполнить проверки и собрать артефакты, передать их четырём системам для проверки без публикации.
3. Проверить workflow, сборку, установку и поведение при ошибках локально. Записать результаты и ограничения в карточку, перевести в Review без коммитов и push.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
При начале работы Implementation Notes в TASK-2.7 отсутствовали. Использованы doc-3 и инструкции из TASK-2.3 и TASK-2.4.

Добавлен .github/workflows/ci.yml для push в main и workflow_call. В Ubuntu с Node.js 24, Bun 1.5.0 и Backlog.md 2.1.1 выполняются установка по lock-файлу, проверка типов, Biome, тесты, build:release и pack:npm. Матрица из четырёх заданий получает один артефакт distribution с каталогами release/ и npm/. Каждый runner сверяет платформу Node.js, проверяет архив и ставит тестовые пакеты через локальный реестр. fail-fast отключён для независимых результатов, ошибки не игнорируются. Доступ contents: read, учётные данные checkout не сохраняются. Нет команд публикации или создания тегов.

Для TASK-2.8 вызвать ./.github/workflows/ci.yml через jobs.ci.uses, поставить needs: ci у первого шага публикации на уровне jobs и скачать distribution в dist. Публиковать только проверенные файлы. Подключение релиза по тегу входит в TASK-2.8. Повтор локальных проверок описан в CONTRIBUTING.md.

Локальная приёмка 29.12.2026. actionlint 1.7.12 прошёл. В отдельной копии без Orca в PATH прошли bun install --frozen-lockfile, bun run typecheck, bun run check (31 файл), bun test (72/72, 580 проверок), build:release, проверка SHA-256 всех четырёх архивов и pack:npm. Отдельно прошли 12 тестов CLI и git diff --check.

Команды verify из YAML запускались в отдельной папке со скриптами, package.json и одним комплектом из четырёх архивов, checksums.txt и пяти пакетов. Проверены версия 0.1.0, справка и установка в чистый префикс на macOS arm64 и x64 (Rosetta), Linux glibc arm64 и x64 (QEMU) в контейнерах без внешней сети. На всех целях прошёл Node.js 24, на Linux x64 дополнительно Node.js 22. При несовпадении целевой платформы или ожидаемой версии проверка падала с кодом 1.

AC 3 проверен по ограниченным правам, набору операций CI и локальным запускам без публикации. Для AC 1 и 2 подтверждена локальная часть. Первый реальный запуск GitHub Actions после push в main и проверка блокировки публикации вызывающим workflow TASK-2.8 остаются неподтверждёнными. Коммитов, push, публикации и код-ревью не было.

### Первое ревью 29.12.2026

База — HEAD (6f31962). В истории один переход в Review, возвратов нет. Две независимые проверки охватили изменения в CONTRIBUTING.md, карточке и новом .github/workflows/ci.yml.

#### Standards

Нарушений правил проекта нет. Одно необязательное замечание низкой важности, возможный Duplicated Code в .github/workflows/ci.yml:16–21 и 59–64. Оба задания повторяют checkout с persist-credentials: false и setup-node с node-version: 24. Общая переменная для версии Node.js поможет обновлять её в обоих заданиях одновременно.

#### Spec

Дефектов и выхода за рамки TASK-2.7 не выявлено. В ci.yml:3–76 заданы push в main, workflow_call, обязательные проверки и четыре цели для одного артефакта distribution. Ошибки не игнорируются. CI имеет contents: read и не выполняет публикацию. В CONTRIBUTING.md:46–60 описаны повтор проверок и зависимость будущего выпуска от CI.

В отдельной копии без Orca в PATH прошли установка по bun.lock, 12 тестов CLI отдельно, typecheck, Biome (31 файл), bun test (72 из 72, 580 проверок), build:release, сверка четырёх SHA-256 и pack:npm. Проверил git diff --check. Выполнил команды verify из YAML с Node.js 24 на одном комплекте артефактов. На macOS arm64, macOS x64 через Rosetta и Linux glibc arm64 и x64 в контейнерах без внешней сети (x64 под эмуляцией) прошли запуск 0.1.0, справка и установка из временного npm-реестра. Подмена целевой платформы дала код 1.

AC 1 и 2 оставлены без отметок. Запуск на GitHub после push в main ещё не подтверждён. Для проверки требования «Ошибка любой проверки видна в GitHub Actions и блокирует выпуск» нужен вызывающий workflow с зависимостью от CI из TASK-2.8. Push и публикацию не выполнял.

Итог — Standards 1 рекомендация по повтору настройки Node.js, Spec 0 замечаний. Критических замечаний нет. По условию ревью задача переведена в Done с открытыми AC 1 и 2.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Добавлен переиспользуемый CI и инструкция локальной проверки. Все 72 теста и проверки четырёх комплектов сборки прошли локально. Реальный прогон GitHub Actions ожидает push, связь с публикацией по тегу относится к TASK-2.8.
<!-- SECTION:FINAL_SUMMARY:END -->
