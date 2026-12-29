---
id: TASK-1.1
title: Инициализация проекта и сборка CLI
status: Done
assignee:
  - '@codex'
created_date: '2026-12-28T14:42:22Z'
updated_date: '2026-12-28T14:50:15Z'
field_updated_at:
  status: '2026-12-28T14:50:15.196Z'
  assignee: '2026-12-28T14:45:08.236Z'
  content: '2026-12-28T14:50:15.196Z'
labels:
  - ready-for-agent
dependencies: []
documentation:
  - doc-2
  - doc-1
decisions:
  - decision-1
modified_files:
  - .gitignore
  - README.md
  - bun.lock
  - package.json
  - tsconfig.json
  - src/backlog/statuses.ts
  - src/cli.ts
  - src/commands/init.ts
  - src/file-system/config.ts
  - src/test/cli.test.ts
parent_task_id: TASK-1
type: feature
ordinal: 2000
workflow_history:
  - at: '2026-12-28T14:42:22Z'
    status: To Do
  - at: '2026-12-28T14:45:08Z'
    from: To Do
    status: In Progress
  - at: '2026-12-28T14:50:15Z'
    author: '@codex'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4, 5]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## What to build

Пользователь устанавливает puk один раз и выполняет puk init в проекте с Backlog.md. Начальная конфигурация повторяет доску и позволяет включать автоматизацию постепенно. Ориентир для устройства CLI и сборки — Backlog.md. Использовать TypeScript в режиме ESM, Bun, Commander, YAML и Biome.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Собранный автономный исполняемый файл доступен как puk после локальной установки и показывает справку без отдельной установки Bun на машине пользователя.
- [x] #2 В тестовом проекте puk init создаёт настройки по фактическим названиям статусов Backlog.md, включая названия с пробелами. Все этапы изначально ручные.
- [x] #3 Пользователь может хранить настройки и текстовые промпты в Git. Из Git исключается только локальный каталог состояния правилом внутри каталога настроек puk.
- [x] #4 Проверена загрузка примера из doc-2 с промптом в YAML и с внешним текстовым файлом относительно каталога настроек. Ошибки чтения настроек понятны пользователю.
- [x] #5 Автоматическая проверка через CLI воспроизводит инициализацию на временной доске и подтверждает отсутствие запусков агентов. Сборка, тесты, проверка типов и Biome проходят.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Собрать автономный puk и проверить справку при локальной установке без Bun в PATH.
2. Через CLI во временном проекте проверить и реализовать чтение статусов Backlog.md, ручные этапы, структуру .puk и правила Git.
3. Проверить на повторном puk init чтение существующей конфигурации и промптов из doc-2 без перезаписи файлов. Проверить сообщения об ошибках и отсутствие обращений к Orca.
4. Выполнить проверку типов, Biome, сборку, тесты и ревью.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
На macOS arm64 собран dist/puk и установлен в ~/.local/bin/puk. Справка и инициализация проверены без Bun в PATH на временной копии доски проекта с четырьмя статусами. Использованы Bun 1.5.0 и Backlog.md 2.1.1.

Повторный puk init сохраняет существующий YAML, проверяет его и загружает файлы промптов относительно .puk. Для следующих задач доступна функция readConfig() в src/file-system/config.ts. Она возвращает Map этапов с текстом промпта до подстановки номера задачи.

На ревью исправлен подсчёт действующих автоматических этапов, добавлена проверка нестандартных названий, объединены пути настроек и проверка необязательных полей. Реальный worker_done проверяется в TASK-1.4.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Реализованы автономный CLI, справка и безопасная инициализация ручных этапов по доске Backlog.md. Пример doc-2 загружается с обоими видами промптов. Проверены правила Git, ошибки и отсутствие вызовов Orca. Прошли bun install --frozen-lockfile, bun run typecheck, bun run check, bun run build и bun test (8 тестов, 63 проверки).
<!-- SECTION:FINAL_SUMMARY:END -->
