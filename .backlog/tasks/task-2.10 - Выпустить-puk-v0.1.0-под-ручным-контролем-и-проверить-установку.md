---
id: TASK-2.10
title: Выпустить puk v0.1.0 под ручным контролем и проверить установку
status: Done
assignee: []
created_date: '2026-12-29T11:10:46Z'
updated_date: '2027-01-01T12:59:25Z'
field_updated_at:
  status: '2027-01-01T12:59:25.223Z'
  content: '2027-01-01T12:59:25.223Z'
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
  - at: '2026-12-29T16:01:55Z'
    from: Into Work
    status: In Progress
  - at: '2027-01-01T12:47:29Z'
    checked: {ac: [1, 3]}
  - at: '2027-01-01T12:51:13Z'
    from: In Progress
    status: Review
    checked: {ac: [2, 4]}
  - at: '2027-01-01T12:59:25Z'
    from: Review
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Первый публичный выпуск проводит сопровождающий. До его подтверждения не отправлять релизный тег и не публиковать пакеты. Для первой публикации использовать проверенные сборки v0.1.0.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Сопровождающий проверил имена и права, подтвердил выпуск. Для всех пяти пакетов настроен Trusted Publishing из seoromka/puk с учётом первичной публикации.
- [x] #2 В npm доступны все пять пакетов версии 0.1.0. В GitHub опубликован v0.1.0 с четырьмя архивами, проверяемыми SHA-256 и описанием изменений.
- [x] #3 На чистой установке из публичного npm проверены npm install -g puk-cli, puk --version, puk upgrade --check и повторный puk upgrade. В тестовом проекте проверены init и worker start --preview.
- [x] #4 В карточке записаны ссылки на релиз и npm, платформы и результаты проверок.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Сверить основной коммит, релизный тег и GitHub Actions с публичными данными GitHub. Проверить все пять имён в npm и доступность авторизованной сессии.
2. Собрать из текущего HEAD и проверить четыре архива, пять пакетов и локальную установку в отдельном каталоге. До подтверждения сопровождающего не публиковать пакеты и не отправлять тег.
3. После ручного выпуска проверить публичные артефакты, установку и команды из AC 3. Записать результаты и передать в Review после выполнения критериев.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### Подготовка к v0.1.0 · 29.12.2026

На момент открытия карточки Implementation Notes отсутствовали. Проверены doc-3, записи TASK-2 и TASK-2.8, процедура из CONTRIBUTING.md.

**Блокировка выпуска.** Подтверждение сопровождающего не найдено. npm whoami для registry.npmjs.org вернул ENEEDAUTH. Публичный реестр ответил HTTP 404 для каждого из пяти имён. Право первичной публикации и настройка Trusted Publishing пока не подтверждены. Координатору отправлено сообщение о блокировке.

На момент проверки git ls-remote показал main на 3650717, без тега v0.1.0. Локальный HEAD 0d26b9c опережает main на 3 коммита, включая CI и выпуск. GitHub API показал 0 workflows. Запрос релиза вернул HTTP 404.

**Адреса для проверки после публикации**

- [GitHub Release v0.1.0](https://github.com/seoromka/puk/releases/tag/v0.1.0) и [GitHub Actions](https://github.com/seoromka/puk/actions)
- [puk-cli](https://www.npmjs.com/package/puk-cli/v/0.1.0)
- macOS [arm64](https://www.npmjs.com/package/puk-cli-darwin-arm64/v/0.1.0) и [x64](https://www.npmjs.com/package/puk-cli-darwin-x64/v/0.1.0)
- Linux с glibc [arm64](https://www.npmjs.com/package/puk-cli-linux-arm64/v/0.1.0) и [x64](https://www.npmjs.com/package/puk-cli-linux-x64/v/0.1.0)

**Локальная проверка из 0d26b9c** в отдельном каталоге с Bun 1.5.0, Node.js 24.14.0, npm 11.9.0 и Backlog.md 2.1.1.

- Пройдены typecheck, Biome, 8 тестов выпуска, build:release, сверка SHA-256 всех четырёх архивов и pack:npm. Проверены состав и метаданные пяти пакетов 0.1.0. Исполнение бинарника из архива и scripts/test-npm.mjs проверены на macOS arm64. Другие платформы требуют запуска на соответствующих системах.
- На чистом префиксе во временном локальном реестре прошла команда npm install -g puk-cli. puk --version показал 0.1.0. Команда puk upgrade --check и два запуска puk upgrade показали установленную и доступную версию 0.1.0 и No update needed. Файл .puk/puk.yml не изменился. На отдельной доске Backlog.md прошли puk init и повторная проверка конфигурации. В режиме worker start --preview команда status показала TASK-1 Queued и 0/1 занятых мест. После SIGINT статус воркера stopped.

Для продолжения сопровождающему нужно подтвердить выпуск и права, отправить актуальную main и дождаться проверок на четырёх платформах. Для первой публикации использовать проверенные сборки CI. Настроить Trusted Publishing на все пять пакетов для seoromka/puk, файл release.yml. После выпуска по тегу сверить публичные пакеты, архивы, checksums.txt и примечания, повторить AC 3 через публичный npm. До подтверждения тег и пакеты не отправлялись.

Полный bun test прошёл на macOS arm64, 80 из 80 тестов в 6 файлах, 648 проверок. git diff --check прошёл. Изменена только карточка TASK-2.10. Статус In Progress сохранён до ручного выпуска и проверки публичной установки. Коммитов и код-ревью не было.

01.01.2027. Сопровождающий подтвердил выпуск v0.1.0 в чате. Проверены main на 0d26b9c и [повторный CI](https://github.com/seoromka/puk/actions/runs/52567392865/attempts/2), успешно 5 из 5 заданий. Сборка, проверка архивов и установка локальных npm-пакетов на macOS arm64 и x64, Linux arm64 и x64 прошли. Авторизация npm подтверждена. На момент проверки у всех пяти имён HTTP 404, тега и релиза нет.

01.01.2027. Из CI main скачан distribution 18164497684 через nightly.link. SHA-256 8147159dc3cf70d4b61a0e973551545945172c2aee85d979f0287cf1dd864bc5 совпал с GitHub API. Проверены checksums.txt, совпадение бинарников архивов и npm по всем четырём платформам и локальная установка на macOS arm64. Опубликованы пять версий 0.1.0, latest и SHA-512 в реестре совпали с пакетами из CI. С отдельного согласия сопровождающего настроен и проверен npm trust list для всех пяти пакетов, только seoromka/puk и release.yml. Первая публикация была ручной. При следующей версии проверить срок действия настроек Trusted Publishing, поскольку этот запуск пропускает уже опубликованные версии. Отправлен тег v0.1.0 на 0d26b9c. [Release](https://github.com/seoromka/puk/actions/runs/53140078735).

При первой попытке macOS arm64 npm отдавал кэшированный 404 для .tgz. После обновления кэша на новом чистом префиксе с пустым кэшем npm install -g puk-cli установил два пакета. puk --version вернул 0.1.0. На временной доске прошли init и повторный init, upgrade --check и два upgrade показали No update needed, SHA-256 конфигурации не изменился. worker start --preview подключился к Backlog.md с ручными этапами, статус running 0/1, после SIGINT stopped. В отдельном локальном реестре дважды прошёл scripts/test-npm.mjs 0.2.0 с релизной 0.1.0 и тестовой 0.2.0 на macOS arm64, включая откат при отказе и сохранность данных .puk. Тестовая версия не публиковалась.

Итог 01.01.2027. [Release v0.1.0](https://github.com/seoromka/puk/releases/tag/v0.1.0) на 0d26b9c опубликован, [запуск Actions](https://github.com/seoromka/puk/actions/runs/53140078735) успешен, 7/7. GitHub сгенерировал примечания в виде [Full Changelog](https://github.com/seoromka/puk/commits/v0.1.0). Скачаны четыре публичных архива, все SHA-256 совпадают с [checksums.txt](https://github.com/seoromka/puk/releases/download/v0.1.0/checksums.txt) и GitHub API. Каждый бинарник побайтно соответствует опубликованной сборке npm. Из архива macOS arm64 проверены --help и --version. Публичные версии [puk-cli](https://www.npmjs.com/package/puk-cli/v/0.1.0), macOS [arm64](https://www.npmjs.com/package/puk-cli-darwin-arm64/v/0.1.0) и [x64](https://www.npmjs.com/package/puk-cli-darwin-x64/v/0.1.0), Linux glibc [arm64](https://www.npmjs.com/package/puk-cli-linux-arm64/v/0.1.0) и [x64](https://www.npmjs.com/package/puk-cli-linux-x64/v/0.1.0). По https://docs.npmjs.com/trusted-publishers/ новым настройкам нужна успешная публикация через OIDC за двое суток. Этот выпуск уже был в npm, поэтому перед будущим релизом проверить, не потребуется ли повторная настройка.

### Первое ревью TASK-2.10 · 01.01.2027

База HEAD `b90a412`. Возвратов из Review не было. В diff только карточка TASK-2.10.

#### Standards

В исходном протоколе не был указан результат `type -a puk` из CONTRIBUTING.md. Замечание снято при контрольной установке из публичного npm на macOS arm64 с пустыми префиксом и кэшем. Первым в PATH оказался `<временный префикс>/bin/puk`, следом — `~/.local/bin/puk`. Путь подтверждён через `command -v puk`. Прошли 8 тестов выпуска, typecheck, Biome, полный набор из 80 тестов и `git diff --check`.

#### Spec

- AC #1. Подтверждение сопровождающего и настройка Trusted Publishing для пяти пакетов на `seoromka/puk`, `release.yml` зафиксированы в протоколе выпуска. При повторном чтении `npm trust list` запросил одноразовый код (EOTP). Текущее состояние независимо не подтверждено. Первая публикация ручная, workflow пропустил опубликованные версии. По [правилам npm](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry) без успешной публикации через OIDC за двое суток новые настройки истекут. Перед следующим выпуском проверить их срок действия.
- AC #2. В npm все пять latest равны 0.1.0, ссылки на платформенные зависимости точные. Тег v0.1.0 и все 7 успешных заданий Release соответствуют `0d26b9c`. Четыре SHA-256 в checksums.txt совпали с метаданными GitHub. Архив macOS arm64 дополнительно скачан и проверен, бинарник побайтно совпал с npm.
- Некритичное замечание по AC #2 «с описанием изменений». В [релизе](https://github.com/seoromka/puk/releases/tag/v0.1.0) есть только ссылка Full Changelog на список коммитов. Автогенерация по doc-3 выполнена, но в самом релизе нет краткого описания возможностей первой версии.
- AC #3 и #4. На чистой установке `puk --version` вернул 0.1.0. На отдельной доске прошли два запуска init, upgrade --check и два upgrade без переустановки. Preview подключился к Backlog.md, статус running 0/1, после SIGINT stopped. SHA-256 конфигурации не изменился. Ссылки, платформы и результаты записаны.

Итог — Standards 0 открытых замечаний, Spec 1 некритичное замечание к описанию релиза. Критических замечаний нет.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Выпущен puk v0.1.0 в npm и GitHub. Все четыре платформы прошли CI, проверены публичные архивы и npm-пакеты, чистая установка на macOS arm64, обновление и preview. Первый выпуск в npm ручной, публикация через OIDC остаётся непроверенной.
<!-- SECTION:FINAL_SUMMARY:END -->
