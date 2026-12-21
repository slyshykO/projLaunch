# ProjLaunch — текущая работа над Git GUI

Обновлено 21 декабря 2026 года.
Главная точка входа для всех планов — [AGENTS.md](../AGENTS.md).
Этот файл содержит направление, шаги, состояние работы и всю справку
о реализации этого плана: принятые решения, выполненные пункты и проверки.

## Направление

Новый фокус — довести существующий Git GUI от просмотрщика до полноценного
клиента для повседневной работы с рабочими репозиториями. Сохраняются launcher,
запуск проектов в IDE и работа с local, WSL и SSH через существующий Git-сервер.

Идеи на далёкое будущее собраны в [BACKLOG.md](BACKLOG.md), где сохранена
ссылка на этот план. [CODEX-HANDOFF.md](CODEX-HANDOFF.md) — неизменяемая
историческая справка о работе до перехода на отдельные планы.
Новые результаты по этому направлению записываются только в данный план.

Текущее состояние плана: выполнены stage/unstage целых файлов, создание коммитов
и работа с ветками, fetch/upstream/push и fast-forward pull, а также создание,
просмотр и применение/удаление stash.
Создание коммитов дополнено генерацией сообщения через Codex/Claude с выбором
агента в настройках проекта и запуском на endpoint репозитория.
Следующий предложенный этап — merge/rebase и разрешение конфликтов;
его реализация ещё не начата и не утверждена.

## Отправная точка

Уже работают история и граф, ветки и переходы к коммитам, рабочие изменения,
Staged / Unstaged / Untracked, просмотр файлов и diff, восстановление вкладок,
глубины истории и прокрутки, автоматические Git-подписки.

До начала этого плана операций записи Git не было. Первый этап добавляет
stage/unstage. Нажатие на ветку по-прежнему выбирает её tip для просмотра.

## Предварительная последовательность

Пользователем выбрано направление развития. Следующая декомпозиция — предложение
для последовательных задач; точный состав и порядок ещё не утверждены.

1. **Подготовка изменений — выполнено 25.10.2026:** stage/unstage целых файлов,
   выбранных наборов и групп из панели рабочих изменений; обновление статуса и diff.
2. **Создание коммитов — выполнено 18.11.2026:** сообщение коммита, обзор подготовленных изменений,
   выполнение commit и понятное отображение результата или ошибки.
3. **Работа с ветками — выполнено 12.12.2026:** создание, переключение и удаление веток; понятное
   поведение при незакоммиченных изменениях и конфликтах.
4. **Синхронизация с remote — выполнено 12.12.2026:** fetch, fast-forward pull, push,
   выбор remote/upstream, прогресс, отмена и отображение расхождения историй.
5. **Временное сохранение работы — выполнено 13.12.2026:** создание и просмотр
   stash, apply/pop/drop с выбором восстановления index.
6. **Интеграция изменений и конфликты:** merge/rebase, список конфликтов,
   переход к их разрешению, продолжение и отмена начатой операции.

Идеи дополнительных возможностей после основного сценария вынесены в
[BACKLOG.md](BACKLOG.md#дополнительные-возможности-git-gui).

## Подход к реализации

- Делать законченными шагами: UI-действие, типизированный IPC/RPC, выполнение
  на нужном endpoint, обработка ошибок и обновление состояния после операции.
- Сохранить выбор, прокрутку и открытые diff там, где они остаются актуальными.
  Учитывать события watchers и поздние ответы параллельных запросов.
- Для операций, затрагивающих рабочие файлы или историю, явно показывать область
  действия и последствия; ошибки не должны приводить к скрытому сбросу изменений.
- Проверять операции на временных репозиториях и изолированных UI fixtures.
  Проверки должны включать изменения index/worktree и состояния репозитория,
  а не только успешный ответ команды.
- Постоянные repository bindings и отдельный HTTPS/WSS API не являются
  предварительными условиями этой работы.

Первый этап использует существующие группы рабочих изменений и подготавливает
интерфейс к созданию коммитов. Последующие этапы начинать по выбранной задаче пользователя.

## Реализация, решения и результаты

### Ускорение истории коммитов — выполнено 21.12.2026

Проверены рекомендации из `ProjLaunch_Frontend_Optimizations.md` на указанной
в них версии `c6d1188`. Сохранены Feliz, Elmish и загрузка по 100 коммитов.

- В `DesktopTabs.fs` таблица отделена от панели с прокруткой и мемоизирована.
  Граф зависит от массива коммитов, наличия рабочей строки и её HEAD.
  Обновление позиции прокрутки или статуса с теми же входами пропускает таблицу.
- Ключ строки — OID. При сравнении учитываются все свойства, включая обработчик,
  ширину графа, выбор и блокировку. Сравнение записей коммита и графа по значению
  сохраняет неизменившиеся строки при дозагрузке, даже когда раскладка создаёт
  новые объекты. Уточнение подписи или маршрута обновляет строку. Ключ продолжения
  привязан к границе страницы, чтобы при вставке строк браузер не перемещал старое
  продолжение через таблицу. Пустые ячейки ссылок больше не строят содержимое.
- `_HistoryHighlight.js` обрабатывает наведение и фокус на уровне таблицы.
  Маршрут определяется полным индексом цвета. Атрибуты строк и отдельных
  SVG-сегментов управляют подсветкой через CSS. При уходе мыши восстанавливается
  подсветка фокуса. При смене графа и размонтировании обработчики и подсветка
  снимаются. Вариант с наследуемыми CSS-переменными таблицы замедлял смену
  фокуса до 72 мс на 1000 строках в Chrome, поэтому применены точечные изменения.

**Замеры.** Изолированная `HistoryPanel`, синтетическая линейная история
с рабочей строкой, Fable Debug, сборка стенда Vite с production React,
Linux, headless Chrome 159. Медианы трёх запусков с отдельными профилями.
В каждом запуске измерялось синхронное обновление через `flushSync`, отдельно
от последующего чтения геометрии таблицы. Для повторных действий взята
медиана 9–15 операций. В таблице указаны миллисекунды до и после изменения.

| Действие | 100 коммитов | 1000 коммитов |
| --- | ---: | ---: |
| Перенос выбора | 5,0 → 1,1 | 35,8 → 3,9 |
| Обновление сохранённой позиции | 3,8 → 0,1 | 31,3 → 0,1 |
| Эквивалентный статус при том же массиве коммитов | 3,7 → 0,1 | 32,8 → 0,1 |
| Фокус и снятие фокуса | 4,1 → 0,7 | 33,0 → 6,7 |
| Дозагрузка 100 коммитов | 9,3 → 9,9 | 39,5 → 8,8 |
| Первичное монтирование | 23,7 → 22,5 | 57,2 → 70,6 |

**Проверки.** Прошли Fantomas, `npm run build`, компиляция Fable Debug,
все 29 скриптов `scripts/tests/test-*.mjs` и браузерная проверка
[history-render.html](../scripts/tests/history-render.html) из
[руководства по тестированию](../docs/TESTING.md#history-rendering-in-a-browser).
Из 1000 строк при первом выборе выполняется одна, при смене выбора две,
при наведении, фокусе и записи прокрутки ни одной. Проверены рабочая строка,
смена HEAD, обновление данных под тем же OID, метки со следующей страницы,
сохранение фокуса, merge, продолжения и повторное использование цветов.

**Ограничения.** Одновременное монтирование 1000 строк стало дороже.
Последующий расчёт геометрии при таком монтировании занял около 122 мс
в обеих версиях. При смене выбора таблица по-прежнему обходит все коммиты.
Время до отрисовки кадра, память, IPC и работа в Tauri WebView на Linux
и Windows отдельно не измерялись. Виртуализация и прототип Ripple не входили
в изменения.

### Устранение сообщений FS3886 после обновления Fable — выполнено 20.12.2026

В `ProjectData.fs` и `ProjectEditor.fs` скобки явно выделяют единственный кортеж
в каждом из трёх списков. Для SSH и WSL это одно поле JSON, для новой переменной
окружения — одна пара из имени и значения.

**Проверки.** До правки Fable 6.0.0-beta.4 с `--noCache` выдал три сообщения
FS3886. После форматирования Fantomas сборка `.\make.bat build` прошла без FS3886.
JavaScript обоих модулей побайтно совпал с исходной сборкой.
`node scripts/tests/test-project-editor.mjs` прошёл.

### Временное сохранение работы — выполнено 13.12.2026

**Согласованный состав.** По запросу пользователя реализован следующий шаг плана:
создание и просмотр stash, apply/pop/drop через существующий local/WSL/SSH transport.
Новый шаг merge/rebase этим запросом не утверждён.

**Интерфейс.** Кнопка Stashes открывает список с сообщением и датой. Выбранный
stash показывает три независимых набора: tracked-изменения относительно base,
сохранённый index и, если есть, untracked-файлы. Просмотр использует существующие
commit diff API с явным первым parent; сохранены binary/truncated/empty/error
состояния и экранирование содержимого. Create сохраняет staged и unstaged вместе,
позволяет задать сообщение и явно включить untracked; ignored не включаются.
Apply сохраняет запись, Pop удаляет её только после успешного применения,
Drop требует отдельного обзора. Apply/Pop предлагают восстановление index
(`--index`, включено по умолчанию). Формы показывают endpoint, HEAD и полный OID
stash. Список общий для linked worktrees; применение действует в открытом worktree.

**Протокол и Git.** Добавлены StashEntry/Action/Params/Result, `git.stashes`,
`git.stashAction`, capabilities и Tauri/AppTauri wrappers. Перед любой записью
проверяется весь reviewed список OID в исходном порядке; apply/drop также
проверяют index и OID записи. Create/apply проверяют HEAD/ветку, первый commit,
конфликты, изменённые submodules и markers merge/rebase/cherry-pick/revert/bisect.
Apply адресует immutable OID. Pop повторно проверяет список после apply;
при конфликтах или изменении списка stash не удаляется, частичный результат
сообщается явно. Git защищает локальные tracked/untracked/ignored-файлы от
перезаписи. Submodule recursion отключена. Create отключает глобальный
`--literal-pathspecs` только для своей команды без пользовательских pathspecs:
иначе Git может сохранить untracked-файлы с пробелами, но не убрать их из worktree.
Регрессионная проверка включает пробелы, Unicode rename и имя `--new [1].bin`.

**Lifecycle.** Stash writes разделяют endpoint/worktree guard с index/commit/
branch/remote operations и блокируются во время генерации commit message.
Перед записью repo открывается заново. Поздние list/files/patch ответы проверяются
по repository, requestId и выбранному OID. Закрытие диалога или вкладки не снимает
pending guard; результат сохраняется в сессии по endpoint/root и показывается
после открытия вкладки. Закрытие окна ждёт запись. Любой результат обновляет
history/branches/status/stashes, сбрасывает runtime repoId/cursors и сохраняет
совместимые selection/scroll и commit draft. Watcher учитывает `logs/refs/stash`,
поэтому drop не самой новой записи обновляет также другие linked worktrees.
Автоматического повтора записи нет.

**Проверки.** Добавлены семь real Git/RPC fixtures: частично staged файлы и точное
восстановление index, preview всех трёх деревьев, default/untracked scope, noop,
pop/drop, конфликты, защита dirty/untracked/ignored-файлов, stale HEAD/list,
unborn/detached, markers/locks и изменение stash stack во время apply через hook.
Linked-worktree fixture проверяет общий список и watcher при non-tip drop.
`test-stash-actions.mjs` покрывает review/cancel, payloads и local/WSL/SSH routing,
stale list/files/patch responses, общий write guard, сохранение draft,
tab/window lifecycle, ошибку и повторное открытие runtime handle.
Git workspace: 60 tests passed (7 discovery, 8 server, 41 Git/RPC, 4 transport).
Clippy all-targets/all-features с `-D warnings` прошёл. Native: 46 passed, 3 ignored.
Все 20 связанных frontend regression scripts прошли на финальной Fable-сборке.
Стандартная `.\make.bat build` прошла, включая финальный повтор после правок:
release sidecar, Fable/Vite и debug desktop. Hooks синхронизировали все семь
manifests/lockfiles на `0.5.4+18.g9308c92.dirty`; изменения версии сохранены.
Sandbox отказал npm cache/Paket restore, поэтому сборка выполнена вне sandbox.
Визуально проверены stash browser с тремя группами и diff, а также Drop review
на изолированном HTML fixture с production CSS и native dialog.
Выполнены Fantomas и cargo fmt для обоих workspaces. Обновлены README, User Guide,
Testing, Architecture и server API guide. Frozen handoff и личные app data
не менялись; операции записи проверялись только во временных репозиториях.

**Ограничения.** Реальные WSL/SSH endpoints не запускались: routing проверен
изолированными IPC fixtures, stdio/RPC и Git — локальными временными репозиториями.
Git locks не исключают изменение внешним Git между preflight и самой командой,
включая короткий интервал до drop. Ошибка/timeout может оставить частичный
результат; нужно проверить обновлённое состояние перед повтором. Обычный Git
timeout — 30 секунд, client RPC — 90 секунд; автоматического rollback нет.
Список ограничен общим лимитом вывода runner и требует UTF-8. Нет keep-index,
partial stash, включения ignored, stash branch/clear, отдельной progress/cancel UI
и встроенного разрешения конфликтов. Outcomes не сохраняются после перезапуска.

### Синхронизация с remote — выполнено 12.12.2026

**Согласованный состав.** Пользователь утвердил предложенный следующий этап:
fetch выбранного remote, настройка upstream, push существующей/новой ветки и
pull только fast-forward. Добавлены прогресс, отмена, обработка отказов и
обновление repository views через существующий local/WSL/SSH transport.

**Интерфейс и lifecycle.** В заголовке истории доступны Fetch, Upstream, Push,
Pull и branch/upstream/ahead/behind. Диалоги показывают endpoint, reviewed HEAD,
remote и эффективные URL, включая все push destinations. Push отправляет один
reviewed commit; незакоммиченные файлы не входят в отправку. Upstream можно
настроить или очистить. При изменении HEAD/ветки/URL требуется новый обзор.
RemoteOperation и результаты хранятся по endpoint/worktree независимо от вкладки.
Перед записью repo открывается заново; cancel во время open предотвращает запись.
Поздние ответы от старого operationId игнорируются. Progress опрашивается раз в
секунду; отмена повторно сигнализируется до завершения, учитывая гонку регистрации.
Guard остаётся до ответа операции; окно ждёт pending writes. Закрытая вкладка не
отменяет remote operation. После любого результата сбрасываются repoId/cursors,
обновляются history/branches/status/working diff, сохраняются совместимые selection,
глубина/scroll и commit draft. Автоматического повтора записи нет.

**Протокол и Git.** Добавлены типизированные RemoteAction/Params/Result/Progress,
`git.remoteAction` и `git.remoteProgress`, capabilities и Tauri/AppTauri wrappers.
Session хранит ограниченный progress только до завершения операции; progress и
cancel используют reserved control slots. Вывод ограничен последними 8 KiB
stderr для progress и 64 KiB для диагностики; network commands имеют timeout
10 минут, client RPC — 21 минуту. Endpoint Git отвечает за credentials/helpers,
terminal prompts отключены. Обзор URL учитывает insteadOf/pushInsteadOf.

Fetch явно отображает heads в стандартный `refs/remotes/<remote>/*`, игнорируя
настроенные fetch refspecs. Нет prune, tags, submodule recursion, FETCH_HEAD writes
и auto-maintenance. Push использует explicit full-OID → remote branch refspec,
отключает force, mirror, followTags и submodule push; matching/default refspecs
не расширяют отправку. Upstream задаётся после успешного push и повторной проверки
HEAD; частичный push или ошибка последующей настройки явно сообщаются. Pull
fetch-ит выбранную ветку, повторно проверяет HEAD и operation markers, проверяет
ancestry и применяет только `merge --ff-only` без autostash/overwrite-ignore.
Divergence останавливается до интеграции; локально опережающая ветка не меняется.
Очистка upstream работает и при пропавшей tracking-ветке/remote.

**Проверки.** Fantomas и cargo fmt для обоих workspaces выполнены. Стандартная
`.\make.bat build` прошла (release sidecar, Fable/Vite, debug desktop), включая
повторную сборку с финальной компоновкой progress panel. Hooks синхронизировали все семь
manifests/lockfiles на `0.5.4+15.ga1c040d.dirty`; они сохранены вместе с изменениями.
Sandbox отказал npm cache/Paket restore; стандартная сборка выполнена вне sandbox.
Git workspace: 53 tests passed (7 discovery, 8 server, 34 Git/RPC, 4 transport),
Clippy all-targets/all-features с `-D warnings` прошёл. Native: 46 passed, 3 ignored.
Все 19 связанных frontend scripts прошли, включая новый `test-remote-actions.mjs`.
Добавлены 8 Git/RPC fixtures с временными bare remotes и progress/cancel runner
fixture: fetch scope, config overrides, upstream, отказ/частичный push, dirty-file
protection, divergence, stale HEAD/URLs и HEAD race во время fetch. Frontend
проверяет endpoints, payloads, stale responses, cancel-before-open, progress,
draft/selection refresh и tab/window lifecycle. Обновлены README, User Guide,
Testing, Architecture, Remote Repositories и server API guide.
Визуально проверены toolbar и push-review с несколькими destinations на
изолированном HTML fixture с production CSS и native dialog. Добавленная
проверка очистки upstream для пропавшего remote также прошла. Личный remote
проекта не использовался; frozen handoff и личные app data не менялись.

**Ограничения.** Реальные WSL/SSH endpoints и сетевые credential services не
запускались: routing покрыт IPC fixtures, stdio/RPC и Git — локальными временными
репозиториями. Внешний Git может изменить состояние между preflight и выполнением;
locks принадлежат Git. При cancel/timeout/ошибке удалённая сторона уже могла
применить изменения; нужно проверить состояние перед повтором. Remote editing,
удаление remote-веток, tags/prune, force push и merge/rebase UI не входят в этап.
Необычные fetch mappings могут помешать upstream setup после успешного push.
Overlapping remote namespaces и URL с control characters отклоняются. Progress
и outcomes не сохраняются после перезапуска приложения. Frozen handoff не менялся.

### Работа с ветками — выполнено 12.12.2026

**Согласованный состав.** По запросу пользователя реализован весь шаг 3:
создание, переключение и удаление веток с обработкой незакоммиченных изменений
и конфликтов. Fetch/pull/push, удаление remote-веток, stash и merge/rebase остаются
отдельными последующими этапами плана.

**Интерфейс.** New branch создаёт локальную ветку от HEAD; From selected commit —
от выбранного коммита. Меню у каждой локальной ветки содержит Switch, Create branch
here и Delete; у remote-ветки — Create tracking branch с редактируемым локальным
именем и явным upstream. Создание допускает переключение сразу или сохранение
текущей ветки. Обычный клик по имени, как раньше, открывает tip в истории.
Диалоги показывают repository/endpoint, текущую ветку и исходный/целевой коммит.
Проверяются имя, коллизии и устаревшие HEAD/tip; текущую ветку нельзя удалить.
Safe delete использует проверку merged в upstream либо HEAD; отдельный Force delete
явно предупреждает о возможной недостижимости уникальных коммитов.

**Backend и безопасность данных.** Добавлены типизированные BranchAction/
BranchActionParams, additive RPC capability `git.branchAction`, Tauri-команда
`git_branch_action` и вызов через `AppTauri.Git` для local/WSL/SSH. Git получает
аргументы без shell; имена проверяются `check-ref-format --branch`, shorthand
предыдущего checkout и опции запрещены. Создание использует полный OID и явный
`--no-track` либо `--track=direct` для проверенной remote-ссылки. `switch -c`
обеспечивает транзакционное создание с переключением. `switch --no-guess
--no-overwrite-ignore` переносит совместимые изменения и отказывает при
перезаписи tracked/untracked/ignored-файлов. Автоматического stash, merge или
discard нет. `branch -d/-D` сохраняет защиту веток в других worktree. Проверяются
HEAD/current branch, выбранный tip, конфликты и markers merge/rebase/cherry-pick/
revert/bisect. Unborn HEAD требует первого коммита или уже существующего tip;
из detached HEAD можно создать обычную ветку.

**Состояние и обновление.** Branch writes используют общий endpoint/worktree
guard с index/commit и блокируются во время генерации сообщения. Перед записью
репозиторий открывается заново; старые working-tree ответы отсеиваются. После
любого результата перечитываются branches/history/status и актуальный рабочий
diff, сбрасываются старые runtime repoId/cursors. Сохраняются commit-selection,
глубина/scroll истории, совместимый diff и черновик сообщения. Закрытие/повторное
открытие вкладки не снимает pending guard; результат сохраняется в сессии даже
при закрытой вкладке. Закрытие окна ждёт запись. Ошибки объясняют необходимость
проверить обновлённое состояние; автоматических повторов мутации нет.

**Проверки.** Выполнены Fantomas и `cargo fmt` для обоих Rust workspaces.
Стандартная `.\make.bat build` прошла: release sidecar, Fable/Vite и debug desktop
`src-tauri/target/debug/projlaunch.exe`. Build hooks сохранили синхронизированную
версию `0.5.4+14.g3e4bcf6.dirty` во всех семи manifests/lockfiles.
Sandbox отказал в доступе к NuGet.Config/npm cache; сборка повторена вне sandbox.
Git workspace: 44 теста прошли (`--workspace --all-features --locked`), Clippy
с `-D warnings` прошёл. Native suite: 46 passed, 3 штатно ignored.
Добавлены пять real Git/RPC fixtures: создание/checkout/tracking, сохранение
index/worktree, все три вида overwrite refusal, safe/force delete, linked worktree,
stale HEAD/tip, invalid names, operation markers, конфликты, detached/unborn и locks.
Добавлен `test-branch-actions.mjs`: подтверждение/cancel, routing local/WSL/SSH,
dirty notice, stale HEAD/local/remote tips, write/read races, refresh, draft и
tab/window lifecycle. Прошли 18 связанных frontend regression scripts (новый
branch-actions, branches, create-commit, generate-commit-message, index-changes,
working-tree, git-watching, git-watch-lifecycle, repository-history,
history-restoration, history-scroll, parent-navigation, commit-files, commit-diff,
workspace-state, desktop-tabs, wsl-endpoints и ssh-endpoints).
Визуально проверены sidebar и форма создания на изолированном HTML fixture
с реальной production CSS и native dialog; личные репозитории не изменялись.
Обновлены README, User Guide, Testing и Git server API guide.

**Ограничения.** Реальные WSL/SSH endpoints и release desktop в этой задаче не
запускались; routing покрыт IPC fixtures, stdio/RPC — настоящими локальными Git
репозиториями. Внешний Git может изменить состояние между проверкой и запуском
команды; файловые/ref locks остаются ответственностью Git. Диалоги и результаты
операций не сохраняются после перезапуска приложения. Встроенного решения
конфликтов и продолжения интеграционных операций пока нет.

### Release-команда build set-version — выполнено 19.11.2026

**Согласованный состав.** Для `set-version X.Y.Z` пользователь запросил проверку
чистого Git checkout и ветки `main`, затем отправку release-коммита и тегов.

**Реализация и решения.** До изменения файлов проверяются текущая ветка и
`git status --porcelain=v1 --untracked-files=all --ignore-submodules=none`.
Detached HEAD, другая ветка, staged/unstaged изменения, untracked-файлы и даже
version-only изменения отклоняются; ignored build outputs не мешают релизу.
Существующие проверки формата, коллизий тегов и возрастания версии сохранены.
После release-коммита и локального тега последовательно выполняются `git push`
и `git push --tags`, с обычными настройками remote/upstream пользователя.
Отправляются все локальные теги, как запрошено. При ошибке первого push второй
не выполняется. Ошибка любого push сохраняет локальный коммит и тег и сообщает,
как повторить push без повторного `set-version`. Обновлены CLI help и руководства
Development/Testing.

**Проверки.** Fantomas и `npm run gen:version` выполнены.
`dotnet fsi --exec build/scripts/Versioning.Tests.fsx` прошёл: изолированный
bare remote подтверждает публикацию коммита и всех тегов, отказ на другой ветке
и detached HEAD, staged/unstaged/untracked/version-only изменения без мутаций,
ошибку branch push без отправки тегов и конфликт remote tag после успешного
branch push. Существующий fixture commit hook получил Unix execute bit для
проверки отказа hook на Linux. `dotnet build build/build.fsproj --no-restore
--disable-build-servers -m:1 -nr:false` прошёл для net10.0 и net11.0 без warnings
и errors; первоначальная sandbox-сборка зависла после сообщения о недоступном
MSBuild server, повторная сборка выполнена вне sandbox. `git diff --check`
с `cr-at-eol` прошёл. Реальный remote проекта не изменялся.

**Ограничения.** Push-команды не атомарны: коммит может уже находиться на remote,
если отправка тегов завершилась ошибкой; Git также может принять часть тегов.
Remote/upstream должен быть настроен заранее. Проверка максимальной версии,
как и раньше, использует локальные теги; автоматического fetch нет.

### Генерация сообщения коммита через Codex/Claude — выполнена 18.11.2026

**Согласованный состав.** Пользователь запросил выбор Codex/Claude в настройках
проекта и правило prompt: при наличии Staged описывать только подготовленные
изменения, иначе использовать весь diff. Отдельно выбрано выполнение агента
на endpoint репозитория: local, внутри WSL или на SSH-host.

**Поведение.** Edit project содержит Commit message agent: None / Codex / Claude.
В Uncommitted changes появились Generate with Codex/Claude, Cancel generation
и переход к Project settings. Результат заполняет редактируемое сообщение;
stage и commit выполняются пользователем отдельно. Prompt явно содержит правило
Staged/all; сервер сам собирает подходящий snapshot. При отсутствии Staged
включены tracked diff и untracked text previews; бинарные файлы обозначены
без передачи их содержимого. При ошибке или отмене прежнее сообщение сохраняется.

Открытие через карточку выбирает настройки соответствующего проекта. Для общего
или восстановленного repo с несколькими проектами доступен явный выбор проекта.
Используются текущие discovery roots с endpoint identity; постоянные repository
bindings не добавлялись. Смена проекта/агента, ручное редактирование сообщения,
watcher invalidation и закрытие вкладки защищены request-generation guards.
Отмена до завершения repo.open не запускает агента; после старта отправляется
`git.cancel`. Закрытие вкладки тоже запрашивает отмену. Во время генерации
Stage/Unstage и Commit заблокированы. На сервере после ответа агента повторно
сравнивается diff, поэтому изменение snapshot обнаруживается и без watcher.

**Хранение и протокол.** Опциональное project JSON поле `commitAgent` хранит
`codex`/`claude`; Rust enum отвергает произвольные программы. SQLite migration
0004 добавляет `commit_agent_json` с исходным JSON null. Старые проекты получают
None; настройка сохраняется после перезапуска и обновления lastOpened. Workspace
JSON остаётся v3. Добавлены typed IPC `git_generate_commit_message` и additive v1
RPC `git.generateCommitMessage`, принимающий repoId/operationId/agent и возвращающий
message/scope. Frontend работает только через `AppTauri.Git`.

**Выполнение.** Используются установленные и авторизованные CLI из PATH endpoint.
Они запускаются без shell в отдельном временном каталоге с prompt через stdin.
Codex exec использует read-only sandbox, ignored user config/rules, отключённые
shell/apps/delegation/hooks/search и файл final message. Claude print использует
JSON result, отключённые tools/MCP/slash commands/hooks и no-session-persistence.
Авторизация остаётся в окружении CLI; приложение не хранит ключи. `tempfile`, ранее
тестовая зависимость сервера, перенесён в runtime dependencies для временного
каталога/final-message файла. Сохраняется общий runner с отменой, ограничением
вывода и завершением child process. Лимиты: context 256 KiB (без молчаливого
обрезания текста), сообщение 65536 UTF-8 bytes, 2 concurrent agents/server,
120 секунд на CLI, 150 секунд на RPC и 180 секунд client deadline только для
этого метода. Общие Git deadline не изменены.

**Проверки.** Стандартный `npm run build` (release sidecar + Fable/Vite) и Fable
Debug прошли; все 25 frontend regression-скриптов прошли. Новый сценарий проверяет
настройки общего repo, local/WSL/SSH routing, заполнение сообщения без commit,
ручные изменения/поздние ответы, watcher/settings invalidation, ошибки, cancel,
закрытие вкладки и отмену во время открытия repo. Rust Git workspace: 41 тест
прошёл, включая реальные Git/RPC со fake Codex/Claude executables: staged-only
и all input, binary summaries, сохранение index/HEAD/worktree, отказ агента,
пустой результат, изменение repo во время генерации и отмена. Native: 46 тестов
прошли, 2 штатно пропущены; проверены migration v3→v4, legacy default, сохранение
обоих агентов после рестарта и запрет неизвестных значений. Rust-прогоны используют
TMPDIR=/var/tmp из-за служебного /tmp/.git; единичный Text file busy в тесте
packaged sidecar исчез при повторном прогоне после сборки. Git workspace Clippy
с `-D warnings`, Fantomas, cargo fmt и diff whitespace check прошли.
Build hooks синхронизировали семь manifests/lockfiles до
`0.5.2+17.gc910d4d.dirty`; версии сохранены вместе с изменениями.
README, user guide, architecture/testing/remote guides и server API обновлены.

**Ограничения.** Live model API, действительная авторизация Codex/Claude,
Windows launcher и настоящий запуск генерации на WSL/SSH вручную не проверялись;
тесты используют локальные изолированные fake CLI и endpoint IPC stubs.
Нужны актуальные CLI с используемыми флагами, настроенная авторизация и PATH
неинтерактивного endpoint процесса. Выбор модели, кастомный prompt, использование
repository-local agent instructions, автоматические stage/commit и сохранение
draft между перезапусками не входят в задачу. Отмена после старта best-effort;
поздний ответ в любом случае не применяется. All-diff сообщение нужно проверить
после выбора файлов для Staged, если в коммит включается только часть изменений.

### Исправление переполнения stderr агента — выполнено 18.11.2026

**Причина.** При реальном запуске Codex генерация завершалась ошибкой
`Git stderr exceeds 65536 bytes`: общий GitRunner считал диагностический поток
агента ограниченным потоком ошибок Git и убивал процесс после 64 KiB.

**Изменение.** Для Codex/Claude включён отдельный режим чтения stderr:
поток полностью дренируется, в памяти хранится только последний фрагмент до
64 KiB. При ненулевом exit code показывается конец диагностики с отметкой
об отброшенном начале; длинный progress/prompt echo больше не прерывает
успешную генерацию. Лимиты stdout/final message, timeout и cancellation остаются;
обычные Git-команды сохраняют прежний жёсткий stderr limit. Ошибки агента теперь
называют Agent вместо Git, а общий wrapper больше не предлагает переустановку
и авторизацию независимо от фактической причины отказа.

**Проверки.** `cargo test --manifest-path crates/Cargo.toml -p git-server --locked`:
35 тестов прошли. Fake Codex/Claude RPC fixture теперь выдаёт 192 KiB stderr
перед успешным результатом и перед ошибкой; проверены сохранение последней
ошибки, ограниченный размер диагностики и отсутствие отброшенного префикса.
Новый runner-тест проверяет timeout/cancel после превышения 64 KiB;
существующая проверка строгого stderr limit для Git тоже прошла.
Git workspace Clippy `--all-targets --all-features --locked -- -D warnings`,
`cargo fmt`, `npm run gen:version` и `npm run build` прошли. Release Linux sidecar
пересобран; версия остаётся `0.5.2+17.gc910d4d.dirty`. Ранее накопленные изменения
функции и manifests/lockfiles сохранены. Реальный model API не вызывался;
проверки используют изолированные CLI fixtures. Для применения нужно перезапустить
desktop/Git server, использующий обновлённый sidecar.

### Этап 2. Создание коммитов — выполнен 18.11.2026

**Поведение.** В Uncommitted changes добавлена форма сообщения с многострочным
описанием и кнопкой Commit staged. Показаны ветка назначения, первый коммит или
предупреждение о detached HEAD, число подготовленных файлов и явное указание,
что коммит включает весь Staged независимо от checkbox-выборки Stage/Unstage.
Подготовленные изменения просматриваются через существующие группы и diff.
Пустое сообщение, отсутствие Staged, неизвестный статус и конфликты блокируют
создание. После успеха показан полный OID и очищено сообщение; при ошибке
сообщение сохраняется. Черновик и результат привязаны к endpoint/worktree,
переживают переключение, закрытие и повторное открытие вкладки в текущем сеансе.

**Решения.** Типизированные IPC `git_commit` и дополнительная capability v1
`git.commit` принимают сообщение и ожидаемые HEAD/ветку, возвращают OID.
Репозиторий заново открывается по корню перед записью; transport остаётся
в `AppTauri.Git`. Сервер проверяет сообщение (непустое, без NUL, до 65536 UTF-8
байт), HEAD/ветку, конфликты, наличие подготовленных изменений и отсутствие
merge/rebase/cherry-pick/revert/sequencer в фактическом gitDir worktree.
Используется `git commit --no-edit --cleanup=whitespace --file=-`: сообщение
передаётся через stdin без shell, сохраняются строки с `#`, настройки автора,
hooks и подписи endpoint. Автоматического staging, amend и обхода hooks нет.

Commit и Stage/Unstage используют общий `pendingGitWrites` / `gitWriteRequestId`
по endpoint/worktree, включая закрытые вкладки. Watchers накапливают invalidations,
а поздний diff до записи отвергается. После успеха **и ошибки** явно перечитываются
история, ветки, статус и рабочие diff; история получает свежий cursor с сохранением
загруженной глубины и scroll anchor. Открытый diff следует за оставшимися изменениями
файла. Повтор возможен только вручную после проверки истории: при обрыве связи
коммит мог уже создаться. Обычное закрытие окна ждёт завершения Git-записей.
Миграции БД и workspace JSON не потребовались; черновики между перезапусками
приложения не сохраняются.

Исправлена обнаруженная гонка GitRunner: при раннем завершении Git с закрытием
stdin сохраняется и показывается исходная ошибка stderr, например index.lock,
вместо случайного `Broken pipe`. Отдельный тест проверяет этот путь.

**Проверки.** `npm run build` (release Linux sidecar + Fable/Vite) и компиляция
Fable Debug прошли. Все 24 frontend regression-скрипта прошли; новый
`test-create-commit.mjs` проверяет разметку, валидацию, local/WSL/SSH routing,
свежий runtime repoId, блокировку повторных/конкурирующих записей, поздние ответы,
обновление истории/веток/diff, ошибки, сохранение черновика и закрытие окна/вкладки.
Git workspace: 40 тестов прошли, включая четыре новых real-Git/RPC сценария
создания коммитов и тест раннего закрытия stdin. Проверены точное дерево и родители
коммита, Unicode/многострочное сообщение, частичный index, удаления/переименования,
binary/untracked, unborn/detached HEAD, смена ветки/HEAD, пустые сообщения и индекс,
конфликты, operation markers, чужой index.lock, identity, hooks и signing failures.
Нативные тесты: 45 прошли, 2 штатно пропущены (SSH и helper).
Rust-прогоны использовали `TMPDIR=/var/tmp`: служебный `/tmp/.git` в песочнице
мешает существующим discovery fixtures. Git workspace Clippy с `-D warnings`
прошёл. Fantomas / cargo fmt выполнены. Build hooks синхронизировали семь
manifests/lockfiles до `0.5.2+16.g661e055.dirty`; изменения версий сохранены.
Обновлены README, пользовательская, архитектурная, тестовая и серверная справки.
`git diff --check` с `cr-at-eol` прошёл; frozen handoff не изменён.

**Ограничения.** Только обычный коммит всего index; amend, empty commit,
выбор автора и продолжение интеграционных операций не входят в этот этап.
Предварительная проверка HEAD/ветки не блокирует внешние Git-клиенты: индекс
может измениться после просмотра, hooks также сохраняют обычную семантику Git.
OID считывается из HEAD после успеха; внешнее перемещение HEAD в этот промежуток
может повлиять на возвращённый OID. Сохраняется общий таймаут Git-команды 30 секунд;
интерактивные hooks/подпись требуют внешней настройки. Desktop GUI вручную и
создание коммитов на настоящих WSL/SSH endpoint в этой задаче не проверялись.

### Этап 1. Stage/unstage целых файлов — выполнен 25.10.2026

**Поведение.** В Staged есть Unstage, в Unstaged / Untracked — Stage.
Доступны кнопка в строке, независимые checkbox-выборки по группам,
действия selected и all с количеством файлов. All относится только к своей
группе. Нажатие на имя файла открывает diff, а checkbox задаёт набор для записи.
Операции проходят через тот же endpoint для local, WSL и SSH.

**Решения.** Добавлены типизированные IPC `git_stage` / `git_unstage` и RPC
`git.stage` / `git.unstage`, объявленные как дополнительные capabilities
протокола v1. Сервер сверяет пути с актуальной группой diff, самостоятельно
добавляет исходный путь переименования, отвергает пустую/устаревшую выборку
и расширение пути на посторонние изменения в подкаталоге. Предел — 10000 путей
на запрос, дополнительно действует существующий лимит RPC frame.
Пути передаются буквально, через NUL-разделённый stdin: один запуск Git на набор,
без shell и ограничений длины командной строки Windows.

Stage использует `git add --all` для выбранных путей, включая удалённые файлы;
у частично подготовленного файла индекс заменяется текущим содержимым worktree.
Unstage использует файловую форму `git reset`: она работает и до первого коммита,
не меняет HEAD и рабочие файлы. Submodule stage обновляет gitlink, а не содержимое
вложенного репозитория. Подготовка конфликтного файла отмечает его разрешённым;
UI явно предупреждает об этом в группе. `--hard`, force и удаления чужих index.lock нет.

Повторная запись блокируется по endpoint + корню worktree, даже если вкладку
закрыли и открыли снова. Это временное состояние не сохраняется в workspace JSON.
Watchers продолжают накапливать invalidations; обновление вкладки откладывается
до ответа записи. Поздний ответ diff, начатого до записи, не применяется.
После успеха **и ошибки** выполняется явное обновление статуса и групп файлов,
независимо от доступности watcher. Открытый diff перечитывается и следует за файлом
в новую группу, если путь остаётся; загруженные страницы истории и прокрутка
сохраняются. Текущие строки и diff остаются смонтированными при автоматическом
перечитывании. Ошибка записи остаётся видна, повтор выполняется только вручную:
при обрыве связи нельзя предполагать, что Git не успел изменить индекс.
Блокировка SQLite относится к каталогу проектов и не запрещает Git-операции;
конкуренцию с другими Git-клиентами контролирует штатный index.lock Git.

**Проверки.** Git workspace: 34 теста прошли (в том числе 5 новых real-Git/RPC
сценариев); дополнительно проверено stage разрешённого merge-конфликта.
Проверены содержимое index/worktree/HEAD, частичная подготовка, удаления, бинарные
и Unicode/literal-пути, unborn HEAD, переименование, ошибочная/устаревшая выборка,
замена файла каталогом и чужой index.lock. Все 23 frontend regression-скрипта
прошли; новый `test-index-changes.mjs` проверяет группы, endpoint routing,
watcher/read races, повторные нажатия, ошибки и закрытие/переоткрытие вкладки.
Нативные тесты: 45 прошли, 3 opt-in/helper пропущены; WSL-тест отдельно запущен
на Ubuntu и прошёл, включая stage/unstage Unicode-файла и сохранение его содержимого.
Clippy обоих Cargo workspace с `-D warnings` прошёл. Fantomas / cargo fmt выполнены.
`npm run build` и Linux sidecar `build-git-server ubuntu22 --release` собраны.
В изолированной браузерной fixture проверены checkbox-выбор нескольких файлов,
групповой Stage, блокировка кнопок, Unstage строки и перенос открытого diff.
Версии синхронизированы стандартными build hooks; изменения manifests/lockfiles
сохранены вместе с реализацией. Desktop debug-сборка `npm run tauri build -- --debug`
прошла с `CARGO_TARGET_DIR=build/obj/watch-native`; исполняемый файл находится
в `build/obj/watch-native/debug/projlaunch.exe`. Работавший экземпляр приложения
не останавливался. Проверка `git diff --check` прошла.

**Ограничения.** Только целые файлы, без hunk/line staging и создания коммитов.
Выбор каталогов не поддерживается; переход «файл → каталог» с пересекающимися
изменениями может потребовать внешнего Git-клиента. Внешние изменения между
показом списка и выполнением Git не блокируются; Stage берёт текущую версию файла.
Проверка SSH ограничена frontend routing и общим RPC: отдельный настоящий SSH-хост
в этой задаче не использовался.

Этот раздел не переносится в `CODEX-HANDOFF.md` или `BACKLOG.md`.

### Общий набор иконок GUI — выполнено 25.10.2026

**Решение.** Основной набор — Lucide (`lucide-react` 1.61.0).
Octicons остаётся резервом для специфических Git-обозначений, которым нет
ясного соответствия в Lucide; зависимость пока не добавлена. Новые иконки
подключаются через общий F#-модуль `src/src/ui/Icons.fs` явными named imports,
без полного реестра и загрузки с CDN. Правило закреплено в `AGENTS.md`
и [архитектурной справке](../docs/ARCHITECTURE.md#ui-icons).

**Результат.** На Lucide переведены редактирование и удаление проекта,
закрытие вкладки, diff и редактора проекта, удаление строки переменной окружения,
стрелки дерева веток и сворачивания панели. Единые параметры: 16 px в текущем UI,
stroke 1.75 и `currentColor`; доступные имена остаются у кнопок, SVG декоративные.
Старые ручные служебные SVG удалены; логотип Git и логотипы IDE сохранены.
Vite включает полный текст уведомлений Lucide/Feather в итоговый HTML после
минификации. Этап создания коммитов этим изменением не начинается.

**Проверки.** Все 23 frontend regression-скрипта прошли; проверка закрытия diff
обновлена с текстового крестика на SVG с сохранённым доступным именем кнопки.
В изолированном браузерном UI проверены раскрытие/сворачивание веток и панели,
просмотр и закрытие diff, редактор проекта и закрытие вкладки. Fantomas выполнен.
`npm run build` и повторная стандартная `.\build.bat build` прошли;
desktop executable: `src-tauri/target/debug/projlaunch.exe`.
Проверено наличие полной лицензии и используемых иконок в bundle, отсутствие
неиспользуемой контрольной иконки; gzip HTML вырос примерно на 3.2 КБ.
Версии синхронизированы build hooks. `git diff --check` с `cr-at-eol`
для текущих Windows-окончаний строк прошёл.

### Иконки управления историей — выполнено 25.10.2026

Текст Refresh заменён на Lucide `RefreshCw`, Load more — на `ListPlus`
через общий модуль `Icons`. Обе кнопки квадратные, с иконкой 16 px,
подсказкой при наведении и доступным именем с названием репозитория.
Во время загрузки сохраняется блокировка кнопок и добавлен `aria-busy`;
статус загрузки остаётся внизу панели. Условия появления Load more и Cancel
при восстановлении истории не менялись. Обновлён пользовательский справочник.

Fantomas и `.\build.bat build` прошли, версии синхронизированы.
Прошли четыре regression-скрипта: repository history, history restoration,
desktop tabs и working tree. В изолированном браузерном UI проверены обе
иконки, загрузка следующей страницы и обновление истории, включая исчезновение
Load more после последней страницы. `git diff --check` с `cr-at-eol` прошёл.

### Снятие лимита стартовых коммитов истории — выполнено 28.10.2026

**Решение и результат.** Удалён `MAX_HISTORY_ROOTS`: история больше не отклоняет
репозитории с более чем 1024 уникальными вершинами веток, тегов и HEAD.
Зафиксированные OID уже передаются в `git log` через stdin, поэтому отдельный
порог не нужен для обхода ограничения командной строки Windows. Ключи BTreeMap
уже уникальны и упорядочены; промежуточное копирование в BTreeSet удалено.
Снимок ссылок и постраничная загрузка сохранены, формат протокола не изменён.
Обновлена справка Git-сервера.

**Проверки.** Регрессионный real-Git/RPC тест теперь загружает все 2048 различных
вершин страницами по 200 коммитов, проверяя полноту и отсутствие дубликатов,
в том числе при нескольких ссылках на один коммит. Все 34 теста Git workspace
прошли: `cargo test --manifest-path crates/Cargo.toml --workspace --all-features --locked`.
Первый запуск в песочнице не смог создать `.git/config` во временных репозиториях;
повторный запуск с разрешением вне песочницы прошёл полностью. Выполнены
`npm run gen:version` (с отключённой телеметрией .NET из-за запрета доступа
к реестру в песочнице), `cargo fmt` и `git diff --check` с `cr-at-eol`.
Отслеживаемые manifests/lockfiles после генерации версии не изменились.
Перед коммитом проверены появившиеся изменения версии до
`0.5.1+17.g73e330b.dirty` во всех семи manifests/lockfiles; они включены
вместе с реализацией, изменений зависимостей в них нет.

**Ограничения.** Продолжают действовать общий лимит вывода Git 8 МиБ (включая
чтение списка refs), таймаут команд, отмена и ограничения числа cursors.
Очень большие репозитории всё ещё могут упираться в эти ограничения ресурсов.


### About и DebugAbout — выполнено 09.11.2026

**Результат и решения.** About показывает версии приложения, Tauri и React,
а также HTTPS-ссылку `https://github.com/slyshykO/projLaunch`. Ссылка открывается
в системном браузере через уже подключённый Tauri opener. Поля Data dir,
Config dir, Window size, Window position и Current time перенесены в отдельный
DebugAbout. Оба диалога используют общую разметку строк и модального окна,
закрываются кнопкой Close или Escape и не открываются поверх редактора проекта,
подтверждения удаления или друг друга. Help → DebugAbout добавляется только
в native DEBUG-сборке через `#[cfg(debug_assertions)]`; frontend-обработчик
остаётся совместимым с используемой при desktop-сборке конфигурацией Fable.
Обновлён пользовательский справочник. Этап создания коммитов не затронут.

**Проверки.** Выполнены генерация версии `npm run gen:version`, Fantomas и
`cargo fmt`. Fable Debug и `cargo check --manifest-path src-tauri/Cargo.toml
--locked --offline` прошли. Frontend regression-скрипты проверяют реальную
разметку About/DebugAbout, HTTPS-ссылку, разделение полей, действия меню,
взаимное исключение диалогов и существующие сценарии редактора/удаления проектов.
Отслеживаемые версии manifests/lockfiles после генерации не изменились.

**Ограничения.** Нативные окна и запуск внешнего браузера вручную не проверялись;
release desktop-сборка не запускалась.


**Уточнение клавиатурного управления.** После `showModal()` общий компонент
явно фокусирует кнопку Close через React ref: React autofocus может сработать
ещё до показа окна. Поэтому Enter сразу активирует Close в About и DebugAbout;
Tab по-прежнему позволяет перейти к ссылке репозитория. Выполнены Fantomas,
`npm run gen:version`, компиляция Fable Debug и regression-скрипты About,
project menu и desktop tabs. Нативный фокус вручную не проверялся.
Уже присутствующие изменения версий manifests/lockfiles сохранены.

### Совместимость с sysinfo 0.40 — выполнено 13.11.2026

**Результат и решения.** После обновления crates desktop-сборка падала в
`storage/ownership.rs`: `System::new()` теперь возвращает `Result<System, Error>`.
Инициализация обрабатывается через `.ok()?`, поскольку получение сведений о
процессе уже возвращает `Option<Identity>`. При недоступности системных сведений
сохраняется существующий fallback владельца БД; право записи по-прежнему
определяет блокировка файла ОС. Обновлённые зависимости сохранены.

**Проверки.** Выполнен `cargo fmt --manifest-path src-tauri/Cargo.toml`.
Стандартная `.\build.bat build` прошла полностью: release Git sidecar,
Fable/Vite и debug desktop-приложение `src-tauri/target/debug/projlaunch.exe`.
`cargo test --manifest-path src-tauri/Cargo.toml --lib --locked`: 45 тестов
прошли, 3 штатно пропущены (WSL/SSH и вспомогательный дочерний процесс).
Проверены сценарии владения БД, включая второго читателя и восстановление после
завершения владельца. Build hooks синхронизировали версии в семи
manifests/lockfiles до `0.5.2+9.g0dbf355.dirty`; изменения сохранены.
`git diff --check` с `cr-at-eol` для существующих Windows-окончаний строк прошёл.

**Ограничения.** Release desktop-сборка и ручной запуск GUI не проверялись.

### Переименование build entry points — выполнено 01.12.2026

**Результат и решения.** Корневые скрипты переименованы в `make.bat` и
`make.sh`; команды и внутренний проект `build/` сохранены. Обновлены npm-обёртка,
входы self-build, сообщения, тестовые fixtures и актуальная документация.
Исторические записи проверок и frozen handoff сохранены без изменений.

**Проверки.** Выполнены Fantomas и `cargo fmt`; `bash -n make.sh`,
`dotnet fsi --exec build/scripts/SelfBuild.Tests.fsx` и
`node scripts/run-build.mjs help` прошли. Последняя команда успешно пересобрала
helper и запустила его через `make.sh` вне sandbox после зависания MSBuild
в sandbox. `git diff --check` с `cr-at-eol` прошёл.
Перед коммитом также прошёл стандартный `npm run build`: release Git sidecar,
Fable/Vite и синхронизация версии `0.5.4+6.gfeb0138.dirty`.
В коммит включены все семь manifests/lockfiles с этой версией и уже
присутствовавшее обновление npm lockfile для glob 15 и path-scurry 4.

**Ограничения.** Windows entry point и полная desktop-сборка не запускались.

### Clean на Linux без PowerShell — выполнено 04.12.2026

**Результат и решения.** `make.sh clean` вызывает новый `scripts/clean.sh`
до проверки .NET SDK и запуска build helper. Bash и стандартных системных
утилит достаточно: PowerShell, .NET, Rust и npm не требуются. Перенесены
списки артефактов и правила обнаружения проектов из `clean.ps1`, включая
вложенные проекты и Paket source checkouts. Зависимости, исходники, lockfiles
и данные приложения сохраняются. Добавлен `./make.sh clean --dry-run`.
Обход не следует символическим ссылкам; ссылки внутри output trees удаляются
без удаления целей, а очистка через linked parent отклоняется. Ошибки удаления
дают ненулевой код, не останавливая очистку остальных деревьев. Windows-скрипты
не изменены; списки в двух реализациях следует обновлять вместе.

**Проверки.** `bash -n make.sh scripts/clean.sh`,
`node scripts/tests/test-clean.mjs`, `./make.sh clean --dry-run` и
`git diff --check` прошли. Regression-тест работает во временной fixture
из другого cwd, с PATH без build tools/PowerShell: проверяет все категории
артефактов, сохранение файлов, пробелы/Unicode/перенос строки в путях,
preview, повторный запуск, dangling symlinks, linked parents и продолжение
после имитированной ошибки удаления. Sandbox запретил Node запускать Bash
(`EPERM`); повторный запуск теста вне sandbox прошёл.

**Ограничения.** В рабочем checkout выполнен только preview; реальное удаление
проверено на fixture. Полная сборка приложения и Windows-тесты не запускались:
изменения ограничены Linux shell-скриптами, тестом и документацией.
