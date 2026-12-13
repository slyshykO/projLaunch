# Git server (local, WSL and SSH)

The launcher runs `project-launch-git-server stdio` as a separate process on demand. It is based
on the `jsonrpc-axum-probe` transport and `json-rpc-rs` dispatcher; the synthetic
Git handlers have been replaced by Git CLI reads. The fork stays pinned to
`226e48afcc9557adf9b2ce04c72a27a37858be15` (no upstream migration in this change).

`git-protocol` contains shared Rust DTOs, `git-client` owns the multiplexed stdio
connection, and `src-tauri/src/git_host.rs` exposes typed Tauri commands.
`src/src/domain/GitProtocol.fs` and `AppTauri.Git` are the frontend boundary. The launcher
UI and SQLite schema retain their existing responsibilities; this stage supplies
the API for the future graph/file/diff interface.

## Build and lifecycle

From the repository root:

```powershell
npm run build:git-server
# Windows build helper: .\make.bat build-git-server [--release]
cargo test --manifest-path crates/Cargo.toml --workspace --all-features --locked
cargo clippy --manifest-path crates/Cargo.toml --workspace --all-targets --all-features --locked -- -D warnings
cargo build --manifest-path src-tauri/Cargo.toml --locked
```

`npm run dev` prepares a debug sidecar; `npm run build` prepares an optimized
sidecar before compiling Fable and Vite. The implementation in `build/GitServer.fs` honors
`TAURI_ENV_TARGET_TRIPLE`, uses an explicit target/output directory, and places
the binary in `src-tauri/binaries/project-launch-git-server-<target>[.exe]`. The npm command invokes
`make.bat build-git-server`, forwarding arguments such as `--release`. The batch
script rebuilds the F# helper when needed. Tauri's
`bundle.externalBin` copies it next to the app. Generated binaries are ignored.
Direct Cargo builds of the Tauri host require `npm run build:git-server` first.
The portable ZIP made by `make.bat publish` (also `make.bat build --release`)
contains `projLaunch.exe` at its root and both target-suffixed Git servers under
`binaries/`. Runtime lookup prefers `binaries/project-launch-git-server-<target>[.exe]`
next to the GUI, then tries the legacy adjacent `project-launch-git-server[.exe]`,
then the source checkout. Missing-server errors report all attempted paths.

### Ubuntu 22.04 binary from Windows/WSL

```powershell
.\make.bat build-git-server ubuntu22 --release
# Optional: choose an installed WSL distribution instead of its default.
.\make.bat build-git-server ubuntu22 --release --wsl-distro Ubuntu
# The npm wrapper also forwards these options.
npm run build:git-server -- ubuntu22 --release
```

The build helper runs `build/scripts/build/git-server-ubuntu22.sh` through
`wsl.exe --exec bash` on Windows, or directly with Bash on Linux. The selected
Linux environment needs Rust/Cargo/rustup, the `x86_64-unknown-linux-gnu` standard
library (added by rustup if missing), Zig, and `readelf` from binutils. Cargo may
download locked dependencies. Rustup's `~/.cargo/env` is loaded automatically.
Zig is found using Linux `ZIG_BIN`, `PATH`, `~/bin/zig`, or `~/bin/zig*/zig`.
For example, configure `ZIG_BIN` in the WSL environment if several Zig versions
are installed; Windows executable paths are not suitable.

Following the vmssrv-mock Ubuntu build, the wrapper selects
`zig cc -target x86_64-linux-gnu.2.35` for both Rust linking and C dependencies.
It does not require an Ubuntu 22.04 build distribution. The build checks the
result's GLIBC symbol requirements and rejects anything newer than 2.35.
This targets x86_64 Linux with glibc 2.35 or later; it is not an Alpine/musl or
ARM64 binary, and symbol inspection does not replace testing on each supported OS.
The target version is fixed rather than inherited from the build host.

Cargo output is isolated in `crates/target/ubuntu22/`. The verified binary is
copied to `src-tauri/binaries/project-launch-git-server-x86_64-unknown-linux-gnu`,
alongside the native sidecar using the same target-suffixed naming convention.
Debug and release builds replace the same destination, just like the native build;
their Cargo outputs remain separate. Generated binaries are ignored and removed
by the existing clean command. Shell scripts are checked out with LF.
The native Tauri sidecar remains separate. The Linux output is included in the
portable release ZIP and deployed automatically to WSL and SSH endpoints. An Ubuntu build failure returns a nonzero
exit status and never copies the failed output over the last verified binary.

Build helper regression checks (after `dotnet build build/build.fsproj -f net11.0`):

```powershell
dotnet fsi --reference:build/bin/Debug/net11.0/build.dll build/scripts/GitServer.Tests.fsx
dotnet fsi --reference:build/bin/Debug/net11.0/build.dll build/scripts/Publish.Tests.fsx
```

Tauri starts the server lazily and checks the protocol version. No server runs
until a Git command is invoked. `git_disconnect` and application exit close stdin,
wait for the server to cancel and reap Git processes, and then reap the server.
Connection failure rejects pending calls. The next connection gets new repo IDs;
callers must reopen repositories and discard old history cursors. Reads are not
silently retried. Server stderr is diagnostic output; stdout is exclusively RPC.

## WSL lifecycle and endpoint routing

The existing project `Remote::Wsl(distribution)` maps to an endpoint
`{"kind":"wsl","distribution":"Ubuntu"}`. Tauri Git calls accept an optional
`endpoint` alongside `params`; omitted/null or `{"kind":"local"}` means local.
An endpoint is an execution environment, not a filesystem path. Each has a
separate client/process and session-scoped repository IDs. Workspace JSON v2
persists the tab endpoint and active endpoint; old v1 local snapshots still load.
The SQLite schema and project remote encoding are unchanged.

`src-tauri/src/remote_server.rs` looks for the Linux binary in packaged `binaries/`, then
in the checkout. The bootstrap script checks its SHA-256 and runs
`--version-json`, which reports `serverVersion`, `protocolVersion`, and `target`
without requiring Git. The installation key is the complete binary hash, so
same-version development builds also update. Copying uses stdin and a temporary
file followed by atomic rename under the WSL user's
`~/.local/share/projlaunch/git-server/<sha256>/`. Existing versions are retained
for other app instances; no global daemon is installed. A bootstrap invocation
has a 60-second deadline. The supplied Linux build targets x86_64 glibc.

RPC runs directly over the spawned WSL process's stdin/stdout. Git must be on
PATH inside that distribution. Shutdown closes stdin and reaps the transport;
EOF makes the server cancel its Git children and exit. WSL itself is not stopped.
`project.discover` uses `git-discovery`, shared with local card discovery, to
resolve directories and workspace/solution files inside the server environment.

Opt-in real WSL regression (after building the Linux sidecar):

```powershell
$env:PROJLAUNCH_TEST_WSL_DISTRO = 'Ubuntu'
cargo test --manifest-path src-tauri/Cargo.toml --lib wsl_install_reuse_repair_rpc_and_shutdown --locked -- --ignored
```

It uses a disposable `/tmp` directory, checks install/reuse/repair, version
selection and protocol rejection, Unicode/quoted paths, discovery, status,
history, diff, filesystem/ref subscriptions, reconnect and process exit. It does not read the app database.
Frontend routing/persistence regression: `node scripts/tests/test-wsl-endpoints.mjs`
after compiling Fable.

## SSH lifecycle

`Remote::Ssh { host, username }` maps to the endpoint
`{"kind":"ssh","host":"devbox","username":""}`. `host` can be a DNS name,
IPv4/IPv6 address, or an OpenSSH config alias. A nonempty username is passed with
`-l`; empty/omitted means OpenSSH resolves the user from configuration/defaults.
Port, identity files and ProxyJump are configured in the normal OpenSSH config.
The existing project schema is retained. Tabs and connections use host + username
as their identity (two aliases resolving to one machine remain separate endpoints).

`src-tauri/src/ssh.rs` launches system OpenSSH with no PTY, `BatchMode=yes` and
`StrictHostKeyChecking=yes`. Known host keys and key/agent authentication must
already work; passwords and interactive host-key enrollment are not handled in
this stage. SSH config cannot replace the server command, discard stdin, allocate
a TTY, fork into the background, or attach this process to a shared control socket.
Port/agent/X11 forwarding is disabled. Connection setup has a 10-second timeout;
server-alive messages detect a lost connection. All remote arguments are POSIX
shell-quoted separately, because SSH remote commands are interpreted by a shell.

The installer in `remote_server.rs` and `remote/bootstrap.sh` is shared with WSL.
It accepts Linux x86_64 only, transfers bytes via stdin, verifies the SHA-256 and
`--version-json`, and installs by atomic rename in a directory keyed by the hash.
Unsupported OS/architecture or glibc yields an error instead of trying another
platform's binary. Old versions remain available for running app instances.
The final SSH command `exec <quoted-server-path> stdio` owns the RPC session.
Closing stdin lets the remote server cancel Git children and exit; no service or
remote TCP listener is created. Host-key/auth/install errors surface on the card.

Opt-in SSH test against a **disposable** Linux host (the test creates and removes
its own `/tmp/projlaunch-ssh-test-*` directory):

```powershell
$env:PROJLAUNCH_TEST_SSH_CONFIG = 'C:/path/to/test-ssh-config'
$env:PROJLAUNCH_TEST_SSH_HOST = 'test-alias'
# Optional explicit user for the host/IP form:
$env:PROJLAUNCH_TEST_SSH_USER = 'alex'
cargo test --manifest-path src-tauri/Cargo.toml --lib ssh_install_reuse_repair_rpc_and_shutdown --locked -- --ignored
```

It checks unknown host keys, failed authentication, install/reuse/repair, version
selection/protocol rejection, quoted/Unicode paths, discovery/status/history/diff,
reconnection and remote process exit. `scripts/tests/test-ssh-endpoints.mjs`
checks frontend routing, host/user/alias isolation and workspace restoration.

## Protocol v1

Each request/response is one UTF-8 JSON object followed by LF (NDJSON). Requests
use named object parameters. All client operations require an ID; client
notifications have no side effects. Batch requests return `-32005`.

| Method | Parameters | Result |
| --- | --- | --- |
| `server.hello` | `{}` | `serverVersion`, `protocolVersion`, `gitVersion`, `capabilities` |
| `project.discover` | `path`, `operationId` | `roots`, `warnings` (paths resolved in the server environment) |
| `repo.open` | `path`, `operationId` | `repoId`, `root`, `gitDir`, `commonDir` |
| `repo.subscribe` | `repoId`, `subscriptionId` | `true` after filesystem observation is installed |
| `repo.unsubscribe` | `subscriptionId` | whether a subscription was released |
| `git.status` | `repoId`, `operationId` | HEAD/branch/upstream, ahead/behind, entries |
| `git.branches` | `repoId`, `operationId` | all local/remote branch tips, current branch and HEAD |
| `git.branchAction` | `repoId`, `operationId`, `expectedHead`, `expectedBranch`, `action` | `true` after a branch mutation succeeds |
| `git.remoteAction` | `repoId`, `operationId`, `expectedHead`, `expectedBranch`, `remote`, `action` | `{ "message": "...", "output": "..." }` |
| `git.remoteProgress` | the running action's `operationId` | `{ "stage": "...", "output": "..." }`, or null |
| `git.stashes` | `repoId`, `operationId` | ordered `{index, oid, parents, message, createdAt}` entries |
| `git.stashAction` | `repoId`, `operationId`, `expectedHead`, `expectedBranch`, `expectedStashes`, `action` | `{ "message": "..." }` |
| `git.log` | `repoId`, `operationId`, optional `cursor`, `limit` | commits and optional `nextCursor` |
| `git.diffFiles` | `repoId`, `operationId`, `target` | paths, rename source and status |
| `git.diff` | `repoId`, `operationId`, `target`, `path` | text, binary/truncated/untracked flags |
| `git.commit` | `repoId`, `operationId`, `message`, `expectedHead`, `expectedBranch` | `{ "oid": "..." }` |
| `git.generateCommitMessage` | `repoId`, `operationId`, `agent` (`codex`/`claude`) | `{ "message": "...", "scope": "staged" or "all" }` |
| `git.cancel` | `operationId` | whether an active operation was found |

`operationId` is a caller-generated unique string (1–128 bytes), independent of
the JSON-RPC request ID. Cancellation is scoped to the connection. A cancellation
response acknowledges the signal; the operation's `-32021` response follows
after the child has exited. Duplicate active IDs are rejected.

Example exchange (keep stdin open while awaiting responses):

```json
{"jsonrpc":"2.0","id":1,"method":"server.hello","params":{}}
{"jsonrpc":"2.0","id":2,"method":"repo.open","params":{"path":"E:/Projects/projLaunch","operationId":"open-1"}}
{"jsonrpc":"2.0","id":3,"method":"git.status","params":{"repoId":"<repoId from response 2>","operationId":"status-1"}}
{"jsonrpc":"2.0","id":4,"method":"git.log","params":{"repoId":"<repoId>","operationId":"log-1","limit":100}}
{"jsonrpc":"2.0","id":5,"method":"git.diffFiles","params":{"repoId":"<repoId>","operationId":"files-1","target":{"kind":"unstaged"}}}
{"jsonrpc":"2.0","id":6,"method":"git.diff","params":{"repoId":"<repoId>","operationId":"patch-1","target":{"kind":"unstaged"},"path":"README.md"}}
```

`repo.open` accepts an absolute directory inside a worktree and resolves its root.
Separate worktrees get separate IDs. Bare repositories are rejected. One process
supports multiple repositories without needing the launcher's database.

Status uses porcelain v2 with NUL framing. Each entry has independent `index` and
`worktree` codes (`.` means unchanged), `kind` (`tracked`, `renamed`, `conflict`,
`untracked`), `submodule`, `path` and optional `originalPath`. Paths containing
spaces, tabs and newlines are not split or unquoted. Unicode is preserved;
non-UTF-8 paths are rejected explicitly in protocol v1.

`git.branches` reads all `refs/heads` and `refs/remotes` independently of log
pagination. Each entry includes `name`, full `refName`, `oid`, `isRemote`,
`isCurrent`, optional `upstream` and Git's `tracking` text (ahead/behind or gone).
Symbolic aliases such as `origin/HEAD` are omitted. `remotes` contains each remote's
`name`, effective fetch `url` and all effective `pushUrls`, including Git URL
rewrites. The fetch URL is also used in remote folder tooltips.
The result also includes
`head` and `currentBranch`: detached HEAD has no current branch, while an unborn
branch has a name and no HEAD OID. The list reflects current refs and follows the
usual cancellation, output and response-frame limits. It performs no checkout.

`git.branchAction` is an additive protocol v1 capability with a tagged `action`:

- `{ "kind": "create", "name": "feature", "startOid": "<full commit OID>", "trackingRef": null, "checkout": true }`
- `{ "kind": "switch", "name": "feature", "expectedOid": "<reviewed branch OID>" }`
- `{ "kind": "delete", "name": "feature", "expectedOid": "<reviewed branch OID>", "force": false }`

Creation uses a literal name and a full commit OID. An optional `trackingRef`
must be an existing `refs/remotes/...` branch at that OID; it configures direct
upstream tracking. Non-tracking creation explicitly disables automatic tracking.
Creation with checkout uses transactional `git switch -c`; a refused switch
does not leave a new branch. Switching uses `--no-guess --no-overwrite-ignore`,
without force, merge or stash. Local compatible changes remain intact; overwrites
are rejected, including ignored files. Safe deletion uses `git branch -d`
(merged into upstream, or HEAD without upstream); explicit force uses `-D`.
Both preserve Git's protection for branches checked out in any worktree.

All actions validate the reviewed HEAD/current branch and reject unresolved
conflicts or active integration/bisect operations. Switch/delete additionally
check the reviewed local tip; creation from a remote checks that remote tip.
Literal names are validated with `check-ref-format --branch`, with options,
`HEAD` and previous-checkout shorthand rejected before Git. Commands use argv,
never shell interpolation. An unborn HEAD has no source commit for creation.
External Git processes can still change state between checks and execution;
Git owns filesystem/ref locks. Clients serialize their own writes per endpoint
and worktree and must refresh after any result, including errors/cancellation,
without automatically retrying a possibly completed operation. Reopen after
reconnect and discard old repository IDs/history cursors as with other writes.

`git.remoteAction` is an additive protocol v1 capability with these actions:

- `{ "kind": "fetch" }`
- `{ "kind": "upstream", "reference": "refs/remotes/origin/main" }` (null clears tracking)
- `{ "kind": "push", "remoteBranch": "feature", "setUpstream": true }`
- `{ "kind": "pull", "remoteBranch": "main" }`

`remote` is the reviewed `{name, url, pushUrls}` from `git.branches`; current
effective URLs must match before execution. Clearing upstream permits null.
Upstream/push/pull require the reviewed HEAD/current local branch to match;
fetch also works with unborn/detached/conflicted worktrees. Invalid literal
branch names, control characters in URLs and overlapping remote namespaces are
rejected. Remotes must already be configured on the repository's endpoint.

Fetch maps `refs/heads/*` only into `refs/remotes/<remote>/*`, overriding configured
fetch mappings; pruning, tag fetching, submodule recursion, FETCH_HEAD writes and
automatic maintenance are disabled. Pull fetches only the named branch, rechecks
HEAD and active operations, tests ancestry, then runs `merge --ff-only` with no
autostash or ignored-file overwrites. Divergence stops before integration.

Push sends the reviewed full OID to exactly `refs/heads/<remoteBranch>` without
force. Explicit arguments override mirror, default/matching refspecs, tag and
submodule pushes. Every configured push URL is shown for review. Upstream is set
only after all destinations succeed and HEAD is rechecked. A failure may leave
some destinations updated; a subsequent upstream error explicitly reports that
the push completed. Unusual fetch mappings can prevent upstream setup after push.
No operation is automatically retried or rolled back.

`git.remoteProgress` polls the running operation in its owning session without
allocating another operation ID. It uses reserved control capacity alongside
cancellation and returns null before registration/after completion. Progress
retains the last 8 KiB of stderr (decoded UTF-8, controls filtered); diagnostics
retain the last 64 KiB. These commands have ten-minute process timeouts and the
client allows 21 minutes for the full RPC. Authentication uses endpoint Git
configuration and helpers, with terminal prompts disabled. External clients can
still race the preflight checks; Git owns the ref/index locks. Refresh after all
outcomes, and wait for the action response after requesting cancellation.

`git.stashes` and `git.stashAction` are additive protocol v1 capabilities. Listing
uses NUL-framed stash reflog records; `index` is the current zero-based selector,
while `oid` identifies immutable content. Lists are shared by linked worktrees.
Normal output/frame limits apply; oversized lists fail explicitly. Supported actions:

- `{ "kind": "create", "message": "work in progress", "includeUntracked": false }`
- `{ "kind": "apply", "index": 0, "oid": "<full OID>", "restoreIndex": true, "pop": false }`
- `{ "kind": "drop", "index": 0, "oid": "<full OID>" }`

`expectedStashes` is the complete ordered OID list reviewed by the caller. All
actions check it; apply/drop also check the selected index/OID. Create/apply require
matching HEAD/branch, a first commit, no conflicts, no changed submodules and no
active integration/bisect markers. Detached HEAD is supported. Creation uses
`stash push --no-keep-index` with an explicit untracked choice, no ignored files,
no pathspec and no submodule recursion. Messages are limited to 65536 UTF-8 bytes
without NUL. Only this no-pathspec creation command disables the runner's inherited
literal pathspec mode, because stash internally builds pathspecs to clean saved
untracked files; inheriting literal mode can leave names containing spaces behind.

Apply uses the full stash OID, optionally with `--index`. Pop performs apply first,
then rechecks the entire list before dropping its reviewed selector. Failure or
conflicts do not trigger a drop. A post-apply failure says to inspect changes and
drop separately rather than applying twice. Drop never alters the working tree.
Git owns locks, so preflight checks cannot exclude races with external clients.
Commands have ordinary runner limits; errors/timeouts may follow partial changes.
Clients must refresh after every outcome and never automatically retry mutations.

Saved tracked changes use `git.diffFiles`/`git.diff` with the stash OID and explicit
parent 1. The second parent is the saved index commit; the optional third parent
is the untracked-files commit. Inspect those as ordinary commit diffs. No mutable
stash selector is used for preview reads. `logs/refs/stash` changes invalidate
history even when the tip ref is unchanged, so non-tip drops update linked views.

History is topological across local branches, remote branches, commit tags and
HEAD, with OID, parent OIDs, author name/email, ISO dates, subject and refs. A new
history query freezes its starting OIDs and ref labels. Each cursor retains that
snapshot and offset, so new commits/ref movement do not shift subsequent pages.
Pages default to 100, maximum 200; cursors expire after 5 minutes or eviction.
Objects removed by pruning can invalidate a snapshot; refresh history in that
case. This first version reruns the bounded `git log --skip` traversal per page.

Diff targets:

- `{ "kind": "unstaged" }`: index → worktree.
- `{ "kind": "staged" }`: HEAD → index, including unborn HEAD.
- `{ "kind": "commit", "oid": "<full OID>", "parent": 1 }`: parent → commit.
  Parent is one-based; required for merge commits, optional for a single parent,
  absent for root commits. Root diff uses the empty tree for the repo's object format.
- `{ "kind": "untracked" }`: separate file list and plain-text preview.

Fetch the file list before asking for a patch. The server checks membership and
resolves rename sources itself. Patches are unified diffs, capped at 128 KiB with
`truncated: true`. Binary tracked files produce Git's binary marker; binary
untracked files return `binary: true, text: null`. Untracked symlinks display their
link target. Working-tree/index reads reflect live files; refresh if they change
between listing and selection. Conflict paths use Git's combined conflict patch;
the separate conflict status remains available in `git.status`.

## Whole-file index changes

Additive protocol v1 capabilities `git.stage` and `git.unstage` accept
`{ "repoId": "...", "operationId": "...", "target": { "kind": "unstaged" }, "paths": ["file.txt"] }`
and return `true` after Git succeeds. Stage accepts `unstaged` or `untracked`;
unstage requires `staged`. The caller must reopen the repository after reconnect
and refresh status/file lists after either success or error. Never retry writes
automatically: timeout/disconnect can leave an unknown outcome.

Each request selects 1–10000 paths from the current diff. The server validates
membership before writing and resolves rename sources itself. Paths are literal,
NUL-separated stdin, with one Git/index-lock transaction per selection:
`git add --all --pathspec-from-file=- --pathspec-file-nul` or the path form of
`git reset --quiet --pathspec-from-file=- --pathspec-file-nul`. Unstage changes
only the index, works with unborn HEAD and preserves HEAD/worktree. Stage uses
the current working contents, including configured clean filters; staging an
unmerged path marks it resolved. Submodule directories stage their gitlink only.
Directory expansion into other changed paths is rejected. No shell, `--force`,
`--hard`, worktree restoration or automatic index-lock removal is involved.

See the official [git-add](https://git-scm.com/docs/git-add) and
[git-reset](https://git-scm.com/docs/git-reset) pathspec documentation.

## Creating commits

Additive protocol v1 capability `git.commit` accepts a message and the reviewed
`expectedHead`/`expectedBranch` (null for unborn HEAD / detached branch), plus
`repoId` and `operationId`. It creates an ordinary commit from the entire index
with `git commit --no-edit --cleanup=whitespace --file=-`. Message text travels
through stdin; no shell, automatic staging, pathspec, amend, empty-commit option,
hook bypass or signing override is used. Message validation requires nonblank
text, no NUL and at most 65536 UTF-8 bytes. Comment lines beginning with `#` remain.

The server rejects an empty staged diff, unresolved conflicts, changed HEAD/branch,
and merge/rebase/cherry-pick/revert/sequencer markers in the worktree's actual Git
directory (including linked worktrees). The check does not lock external Git clients;
index/HEAD can still change afterwards, and configured hooks retain normal Git
semantics. The result reads HEAD's full OID after Git reports success; concurrent
external commits or hooks that move HEAD can affect this observed OID.

Reopen by root after reconnect. Refresh history, branches, status and working
diffs after **both** success and failure; never retry automatically. Cancellation,
the normal 30-second command timeout, disconnect or a failed post-commit HEAD
read can leave a created commit without a successful response. Git owns locks;
the server never deletes an existing lock file. Hooks and signing run on the
endpoint and must work without an interactive editor/terminal.

## AI commit message generation

`git.generateCommitMessage` is an additive v1 capability. It reuses normal diff
rules (`--no-ext-diff`, `--no-textconv`): staged changes take precedence; otherwise
tracked working changes and untracked previews form the input. It rejects an empty
or oversized context (256 KiB total; untracked text retains the preview limit),
summarizes binary files and never silently truncates text. The prompt explicitly
states the staged/all rule and treats filenames and contents as untrusted data.

The selected CLI runs on the server endpoint in a temporary directory with prompt
stdin, bounded output, cancellation and a 120-second process timeout. At most two
agents run concurrently per server. The full RPC has a 150-second timeout; this
method gets a 180-second client deadline, leaving normal RPC deadlines unchanged.
Codex uses `exec --ignore-user-config --ignore-rules --ephemeral --sandbox read-only`,
disabled shell/apps/delegation/hooks/search, and `--output-last-message`.
Claude uses `--print --output-format json --tools "" --strict-mcp-config`, disabled
slash commands/hooks and no session persistence. Credentials remain in the CLI's
endpoint environment. No authentication or API keys are stored in project data.

Agent stderr is continuously drained: only its final 64 KiB is retained for
failure diagnostics, with an explicit omission marker if earlier output was
dropped. Verbose progress or echoed prompts do not abort generation. Stdout and
final-message limits remain enforced; ordinary Git stderr keeps its hard limit.

Only nonempty final messages of at most 65536 UTF-8 bytes are accepted. A second
diff snapshot comparison rejects repository changes during generation. Errors and
cancellation leave Git state untouched; generation never calls stage or commit.
Clients must still reject late results after draft edits, tab changes or changes
to the selected project/agent. Update old sidecars to use this capability.

## Repository subscriptions

`repo.subscribe` is an additive protocol v1 capability, available over stdio and
WebSocket. HTTP rejects it because it has no notification stream. The caller
chooses a unique `subscriptionId` (1–128 bytes) and starts receiving
`{"jsonrpc":"2.0","method":"repo.changed","params":{"subscriptionId":"...","repoId":"...","history":true,"workingTree":true,"error":null}}`.
Notifications may precede the subscribe response; register a receiver first.
Subscribe success must also trigger a fresh read to cover the registration gap.
Flags invalidate data; they do not contain snapshots or change cursor semantics.

Native watchers observe the worktree, gitDir and commonDir, avoiding overlapping
registrations. Changes are coalesced in fixed 300 ms windows with bounded memory.
Index/worktree events set `workingTree`; HEAD, refs, packed refs, config, shallow
and reftable changes also set `history`. Git object/reflog writes, temporary locks,
access events and directory timestamp changes inside Git metadata are filtered.
Errors and notification overflow require resynchronization; a watcher error
requires a new subscription. Native notification support depends on the filesystem;
network/shared mounts can miss external edits. Ignored worktree files are not
filtered, so build outputs may trigger coalesced status reads.

Subscriptions are connection-scoped (maximum 128), rejected on duplicate IDs,
and released on unsubscribe or disconnect. Unsubscribe waits for its notification
task to stop; already queued events can still arrive and must be ignored by a
disposed consumer. The client forwards notifications separately from RPC replies
through a bounded broadcast queue. Lagging consumers must resynchronize. Tauri
forwards endpoint-qualified events; frontend subscriptions share each root between
cards and tabs, retry failures with 1–30 second backoff, and release listeners and
server watchers when no longer needed. Git handles are reopened after reconnect.

## Bounds and scope

Git commands use argument arrays, literal pathspecs, disabled external diff and
textconv, no terminal prompting, and optional index locking disabled. There are
8 Git process slots per server, 32 ordinary requests plus 4 reserved cancellation/progress/unsubscribe
requests per connection, and 16 queued responses/notifications. The client limits
ordinary calls to 24 in flight and reserves 4 control slots. Frames are capped at 1 MiB;
oversize responses return `-32004`, malformed/oversize input or overload can close
the connection. Ordinary Git processes have a 30-second timeout, 8 MiB output cap
and 64 KiB stderr cap; remote operations and agent generation use the longer
timeouts and bounded stderr tails documented above. A timeout, cancellation or output limit kills and waits for
the child. Patch truncation also stops and reaps its child. Client requests have
a 90-second deadline (21 minutes for remote actions and 3 minutes for message
generation); expiry closes the connection. Stream writes have 5 seconds.

Each connection holds up to 128 repositories and 128 cursors. History has no
separate cap on distinct starting OIDs. The captured OIDs are passed through Git's
stdin to avoid Windows command-line limits while keeping pagination stable.
The ordinary Git output cap still applies when collecting refs, and command
timeouts and cancellation still apply to history loading. Exceeding resource
bounds produces explicit errors/refresh conditions, never silent partial results.

No Git mutation methods or standalone TLS/authentication layer are
implemented; SSH transport uses OpenSSH authentication and encryption. The prototype HTTP/WS
adapter remains behind the optional `network` feature for development on loopback;
it is not enabled in the sidecar build and is not a production remote endpoint.

The automated checks use disposable repositories and real child processes:
empty/unborn repositories, staged+unstaged changes, renames, Unicode/literal
paths, root/merge history and diff, conflicts, detached HEAD, binaries, truncation,
worktrees, reconnect invalidation, snapshot pagination, RPC framing, session
isolation, cancellation, timeout, output limits and shutdown.

Implementation references: [Git status](https://git-scm.com/docs/git-status),
[Git diff format](https://git-scm.com/docs/diff-format),
[Git log](https://git-scm.com/docs/git-log),
[Tokio child processes](https://docs.rs/tokio/latest/tokio/process/struct.Child.html),
[Tauri sidecars](https://v2.tauri.app/develop/sidecar/).
