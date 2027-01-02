---
id: TASK-5
title: Выпустить и проверить puk v0.2.0
status: Done
assignee: []
created_date: '2027-01-02T10:34:47Z'
labels: []
dependencies: []
references:
  - https://github.com/seoromka/puk/releases/tag/v0.2.0
  - https://www.npmjs.com/package/puk-cli/v/0.2.0
  - https://github.com/seoromka/puk/actions/runs/53282637602
  - https://github.com/seoromka/puk/actions/runs/53284084679
  - https://github.com/seoromka/puk/actions/runs/53284084155
documentation:
  - doc-3
type: chore
ordinal: 25000
workflow_history:
  - at: '2027-01-02T10:34:50Z'
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Выпуск интерактивного вывода воркера и режима --plain из TASK-4 для пользователей npm и GitHub Releases.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
В тесте длительности восстановления исключены ANSI-коды из сравнения текста (1deeeb3). После успешного CI на main команда make release VERSION=0.2.0 прошла проверку типов, Biome и 126 тестов. Коммит 65d4ae9 и тег v0.2.0 опубликованы.

CI и Release проверили установку на macOS и Linux для arm64 и x64. У всех четырёх архивов из GitHub Release совпали SHA-256. В npm метка latest у puk-cli и всех четырёх платформенных пакетов указывает на 0.2.0.

На macOS arm64 в отдельных временных каталогах проверены чистая установка из npm, обновление с 0.1.0 через puk upgrade, повторные upgrade --check и upgrade. На тестовой доске puk init подготовил конфигурацию. Команды worker start --preview --plain и status показали одну задачу в очереди и 0/1 занятых мест. Агенты не запускались.
<!-- SECTION:FINAL_SUMMARY:END -->
