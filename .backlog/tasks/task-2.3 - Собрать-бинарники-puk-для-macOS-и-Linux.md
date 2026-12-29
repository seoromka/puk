---
id: TASK-2.3
title: Собрать бинарники puk для macOS и Linux
status: Done
assignee: []
created_date: '2026-12-29T11:10:17Z'
updated_date: '2026-12-29T12:40:38Z'
field_updated_at:
  status: '2026-12-29T12:40:38.266Z'
  content: '2026-12-29T12:38:39.475Z'
labels: []
dependencies:
  - TASK-2.2
documentation:
  - doc-3
modified_files:
  - package.json
  - scripts/build-release.sh
  - scripts/test-release.sh
parent_task_id: TASK-2
type: feature
ordinal: 14000
workflow_history:
  - at: '2026-12-29T11:10:17Z'
    status: To Do
  - at: '2026-12-29T11:14:33Z'
    from: To Do
    status: Into Work
  - at: '2026-12-29T12:27:11Z'
    from: Into Work
    status: In Progress
  - at: '2026-12-29T12:34:04Z'
    from: In Progress
    status: Review
    checked: {ac: [1, 2]}
  - at: '2026-12-29T12:38:39Z'
    from: Review
    status: Human Review
  - at: '2026-12-29T12:40:38Z'
    from: Human Review
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Пользователь должен получить готовую сборку для своего компьютера через npm или GitHub Release.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Сборка создаёт четыре архива из таблицы doc-3 и checksums.txt с SHA-256. Распакованный puk имеет право на исполнение.
- [x] #2 На каждой целевой платформе без отдельного Bun проверены контрольная сумма, puk --version и puk --help. Linux проверяется с glibc.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Проверять публичные результаты из AC 1 и 2. Для архива проверить имя из doc-3, SHA-256, состав и право исполнения. Для распакованного puk проверить --version и --help в изоляции без Bun. Установку через npm и публикацию не проверять в этой задаче.
2. Добавить отдельную сборку четырёх архивов и checksums.txt, сохранив сборку для разработки.
3. Проверить обе архитектуры macOS и Linux с glibc, типы, Biome и полный набор тестов. Зафиксировать результаты и способ запуска в карточке.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Команда bun run build:release собирает в dist/release четыре архива из doc-3 и checksums.txt. Нужны зависимости проекта и Bun, при первой кросс-компиляции Bun загружает среды выполнения. Для локальной разработки сохранены bun run build и make install.

На целевой системе из корня проекта запустить sh scripts/test-release.sh <target> <version>, например sh scripts/test-release.sh linux-x64 0.1.0. Передавать версию из корневого package.json. Для проверки достаточно скрипта, соответствующего архива и checksums.txt в dist/release. Скрипт проверяет SHA-256, единственный файл puk и право исполнения, затем запускает --version и --help во временном каталоге с пустым окружением, кроме LC_ALL=C и PATH с распакованным puk.

Проверка 29.12.2026 с Bun 1.5.0. Сборка прошла повторно с закешированными средами. В каждом архиве только исполняемый puk (755), file подтвердил Mach-O и ELF для соответствующих архитектур. Формат ustar устранил предупреждения GNU tar о расширенных атрибутах macOS. Все четыре строки checksums.txt проверены также через shasum -a 256 -c.

На macOS arm64 запуск нативный, darwin-x64 через Rosetta. На Linux использованы одноразовые контейнеры debian:bookworm-slim с glibc 2.36 без Bun и сети, linux/arm64 и linux/amd64 (эмуляция x64 на Apple Silicon). На всех четырёх целях совпал SHA-256, --version вернул 0.1.0, --help вывел Usage: puk и --version, коды выхода 0. Отрицательная проверка с неверной версией завершилась ошибкой, как ожидалось.

Прошли sh -n для обоих скриптов, bun run typecheck, bun run check, bun test src/test/cli.test.ts (12/12), bun test (64/64), git diff --check. Публикация не выполнялась.

### Первое ревью 29.12.2026

В истории один переход в Review, возвратов нет. Проверены изменения TASK-2.3 относительно bf9fb21, последнего коммита до начала реализации, включая оба новых скрипта.

#### Standards

Нарушений правил проекта и замечаний по структуре кода нет. Выбор sha256sum или shasum в каждом скрипте позволяет запускать проверку отдельно от сборки.

#### Spec

Оба критерия выполнены. Выхода за рамки задачи нет.

- AC 1. В отдельном каталоге с Bun 1.5.0 повторил bun run build:release. Имена всех четырёх архивов совпали с таблицей doc-3, shasum -a 256 -c подтвердил все суммы. В каждом архиве один puk с правами 755. Для каждого файла отдельно проверил формат и архитектуру через file.
- AC 2. Повторил scripts/test-release.sh для macOS arm64, macOS x64 через Rosetta и Linux arm64 и x64 в контейнерах Debian с glibc 2.36 без сети. Обе x64-цели проверены через трансляцию. На каждой цели без Bun в PATH совпала сумма, --version вернул 0.1.0, --help вывел Usage: puk и --version. Скрипт отклонил повреждённый архив, повторную строку суммы, неверную версию, лишний файл и puk без права исполнения.
- Рекомендация к scripts/test-release.sh:17–24. При наличии эмуляции стоит сверять архитектуру файла с именем архива. В тестовой копии переименовал архив darwin-x64 в darwin-arm64 и пересчитал сумму. Под Rosetta проверка прошла. В собранных артефактах такого расхождения нет.

Прошли sh -n для обоих скриптов, bun run build, bun run typecheck, bun run check, bun test (64 из 64, 519 проверок) и git diff --check по файлам задачи.

Итог — Standards 0, Spec 0 нарушений и 1 необязательная рекомендация по проверке архитектуры. Критических замечаний нет. Задача передана в Human Review.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Добавлена сборка четырёх архивов и SHA-256 в dist/release. Запуск без отдельного Bun и целостность проверены на всех четырёх целях, x64 через трансляцию. Все 64 теста прошли.
<!-- SECTION:FINAL_SUMMARY:END -->
