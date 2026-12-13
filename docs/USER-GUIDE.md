# User Guide

[Documentation index](README.md) · [Project overview](../README.md) · [Development entry point](../AGENTS.md)

## Updating A Linux Installation

If ProjLaunch is already installed in `~/bin/projLaunch/`, close the app and
extract the new Linux release into that same directory. Replace the archive path
and `VERSION` below with the release you downloaded:

```bash
tar -xzf /path/to/projLaunch-VERSION-linux-x64.tar.gz -C ~/bin/projLaunch
```

This overwrites the previous version. Keep the extracted `binaries/` directory
beside the executable; it contains the Git server. An existing desktop shortcut
pointing to this installation continues to work without reinstalling it.

To launch manually:

```bash
~/bin/projLaunch/projLaunch
```

If you have not registered the desktop shortcut yet, run:

```bash
~/bin/projLaunch/install-desktop.sh
```

## What The App Does

The app currently lets you:

- view saved projects in a grid sorted by `lastOpened`
- add a project from the UI with name, description, IDE, and solution/workspace path
- edit a project using the pencil button at the top right of its card, including SSH/WSL and environment variables
- remove a project using the trash button beside the pencil, with confirmation; files, Git repositories and open repository tabs are preserved
- see a Git icon and clean/uncommitted status for each associated local, WSL or SSH repository at the bottom of a card
- open projects in:
  - VS Code
  - Visual Studio 2022
  - Visual Studio 2026
  - Rider
- launch VS Code projects through remote targets:
  - SSH
  - WSL
- persist window state between launches
- work in desktop tabs: a permanent Projects tab and closable repository tabs
- open a repository tab by clicking its Git indicator; shared roots in the same endpoint reuse the same tab
- inspect app/runtime versions and open the HTTPS Git repository link in `Help → About ProjLaunch`

The native menu contains File (Add project, Close repository tab, Exit), View
(Projects, Refresh Git status), and Help (About). Add project also supports
Ctrl/Cmd+N. DEBUG builds also include `Help → DebugAbout`, showing Data dir,
Config dir, Window size, Window position, and Current time. Both dialogs close
with Close or Escape. Close receives focus when either dialog opens, so Enter
also closes it immediately. Tab navigation supports the arrow,
Home and End keys. Switching tabs retains each panel's scroll position.
Repository tabs load commit history from the Git server in the selected local/WSL/SSH endpoint: subject, author,
commit date, short hash and branch/tag labels. History loads in pages of 100.
The list-with-plus icon (`Load more commits`) appends the next page. The circular
arrows icon (`Refresh history`), the View menu refresh action and
window focus reload the active repository from a fresh snapshot. Failed reads
keep previously loaded rows visible; Refresh also recovers from expired cursors
or a restarted server.

Git updates also arrive automatically from filesystem subscriptions in each
repository's local, WSL or SSH server. One subscription is shared by project
cards and tabs for the same endpoint/worktree. Working-tree and index edits
refresh status and the selected mutable diff, including further edits to an
already dirty file. HEAD, branch, tag and configuration changes also refresh
history and branches. Linked worktrees observe their separate index/HEAD and
shared refs. Bursts are coalesced over 300 ms; changes arriving during a read
are retained for another update.

Automatic history refresh keeps the loaded depth, selection and scroll anchor;
the old rows remain visible until the replacement pages are ready. Background
tabs defer reads until selected. Closing the last card/tab reference releases
its subscription. Disconnects retry with a bounded backoff and invalidate views
after reconnecting. Watch errors show a warning; manual Refresh and focus refresh
remain available. Observation depends on native filesystem notifications; some
network/shared mounts may not report external changes reliably. Ignored build
outputs can cause coalesced status checks, but do not reload history.

A left sidebar lists all local and remote-tracking branches, independently of
loaded history pages. Filter names, switch between a flat list and a tree grouped
by `/`, or collapse individual groups. The current branch is marked; full refs,
upstream and tracking information are available in tooltips. Remote folder tooltips
also show the configured fetch URL. Detached HEAD and
branches without a first commit have explicit messages; symbolic remote HEAD
aliases are omitted. Selecting a branch reveals its tip in the graph, loading
history pages as needed, and opens its changed files. Cancel stops further reads;
errors preserve the current selection and allow retry. Selection never checks out
a branch. Refresh and window focus reload the list; failures keep prior branches
visible with an error. The sidebar can be hidden or resized by dragging its right
edge, using arrow keys (Shift for larger steps), Home/End, or double-click to reset.
Sidebar width, visibility, filter and tree expansion remain local to the mounted
tab; they are not saved across restarts. File panels adapt to the remaining width.

Use **New branch** to create a branch at HEAD, **From selected commit** for the
commit being inspected, or the arrow beside a branch for **Create branch here**.
Enter a name and choose whether to switch immediately. A remote branch's menu
offers **Create tracking branch**, with an editable local name and the remote
branch recorded as its upstream. These actions use the currently loaded commit;
they do not fetch. An unborn repository needs a first commit or an existing branch
tip before creating another branch. Creating a branch also works from detached HEAD.

The arrow menu's **Switch** action opens a confirmation showing the repository,
current branch, destination and uncommitted path count. Compatible local changes
carry over. Git refuses changes that would overwrite tracked, untracked or ignored
files. No automatic stash, merge or discard is performed. Resolve conflicts or
commit/stash work with Git before retrying when necessary. Active merge, rebase,
cherry-pick, revert or bisect operations must be finished or aborted first.

**Delete** removes a local branch after confirmation. Safe deletion requires it
to be merged into its upstream, or HEAD if it has no upstream. The separate
**Force delete** checkbox permits unmerged deletion and warns about unreachable
commits. The current branch and branches used by other worktrees are protected.
Remote branches are not deleted from this menu.

Branch actions share the write guard with staging and commits. The app refreshes
branches, history, status and any open working diff after success or failure,
retaining commit selections, compatible diff selections and commit-message drafts.
An error can occur after Git has changed the repository; inspect the refreshed
state before retrying. Actions are never retried automatically. If HEAD changed
since opening a confirmation, cancel and reopen it. Closing and reopening a tab
still waits for its pending write and retains the result for this app session.
The same commands run on the repository's local, WSL or SSH endpoint.

Select a commit row (or focus its subject and press Enter/Space) to load changed
files through the Git server. The file panel shows change types and old/new paths
for renames. Parents are shown as `parent: abc123,def456`. Merge commits initially
compare with the first parent; the compact `diff:` selector switches parents.
Click a parent hash in the file panel or diff header to select that commit and
reveal its graph row. Missing pages load automatically; Cancel stops the search
after the current read. A missing parent or failed read leaves the current selection
intact; click the hash again to retry from a fresh history snapshot. Initial commits compare
against an empty tree. Loading, empty results and errors are shown separately;
Retry reopens the repository after a server restart. Selection is independent per
tab and stays visible when refreshing history, even outside its new first page.
The file panel sits beside history in wide windows and below it in narrow windows.
Select a changed file to open its unified diff in place of history. Added and
removed lines have colored backgrounds. The file list stays available for switching
files; `✕` returns to the mounted history panel with its scroll position.
File markers are `M` (modified), `+` (added), `-` (deleted), `R` (renamed),
`C` (copied) and `T` (type changed), with full descriptions in tooltips.
Changing the commit or merge parent closes the old diff. Diff state stays independent
per tab; loading, retry, binary files, empty patches and server truncation are explicit.
The Branch / Tag column sits to the left of Graph, with horizontal connectors
from labels to their commit nodes. Actual refs are always visible; multiple refs
stack in the same cell, and long names truncate with full refs in tooltips.
Commit messages occupy their own column to the right of the graph.
The Graph column draws colored parent connections alongside each commit. Merge
commits use double-circle nodes; the selected commit has an outer ring. Lines
follow wrapped row heights and continue across loaded pages without rerouting
previous rows. Dashed tails mark parents outside the loaded history. Colors
identify routes within the current snapshot, not permanent branch identities.
Hover or keyboard-focus a commit to highlight its line. Rows without refs reveal
the line's branch name in a dashed badge in the left column, together with its
connector; selection keeps that name visible without changing the row height.
Branch ref badges use the graph color and short names, with full refs in tooltips.
Names come from the topmost branch ref on each line (local preferred over remote
at the same commit). Tags and remote HEAD refs do not name lines. For a deleted
branch, a standard merge subject can supply a hint marked `~`; a real ref takes
precedence. A name may resolve when loading more history without moving lines.
These labels describe graph lines, not every branch containing a commit or the
branch on which it was originally created.
Open repository tabs, their order, the active tab (including Projects), the selected
commit/merge parent or working-tree changes, and the open diff file are restored
after restarting. Each repository remembers its file-panel width in wide windows
and height in narrow windows. Drag the divider to resize it; arrow keys move it,
Shift increases the step, Home/End select the limits and double-click resets it.

In the writable instance, workspace state is saved automatically in `projlaunch.db`. Closing waits for the
latest save; a failed save keeps the window open and shows Retry. A failed restore
also shows Retry and leaves the stored session untouched. The SQLite schema is
upgraded to version 3 without changing project records or legacy imports.
Restored tabs receive new runtime IDs and reload Git data: the active repository
loads immediately, background repositories load when selected. Missing repositories
remain as tabs with retryable errors. A missing saved diff file falls back to the
file list. Each tab also saves its loaded commit count and history scroll position,
including horizontal scroll and the first visible commit with an offset inside its row.
On restart, a fresh Git snapshot loads sequential pages until the saved count or the
end of history. The visible commit anchors the scroll position even when preceding
rows have moved; if it is absent from the reloaded pages, the saved pixel offset is
clamped to the available history. History hidden behind a restored diff waits until
shown before applying its scroll position. A selected older commit can still be inspected.

Switching away pauses automatic page loading after the current read; selecting the
tab resumes it. Cancel, scrolling or choosing a commit/branch takes precedence over
restoration. Errors retain the saved depth and position; Refresh retries from a new
snapshot. Closing during restoration preserves its target for the next launch.
Ordinary Refresh after restoration still starts at the first page. Scroll saves are
debounced, while closing drains the latest position through the existing workspace save.
Workspace JSON v3 reads older v1/v2 sessions without history state; the SQLite schema
remains version 3. Patches, commit-page contents and transport IDs/cursors are not saved.

Repositories with local changes show an `Uncommitted changes` row above history.
Its hollow node connects to the current HEAD with a dashed line, including when
other branch tips precede HEAD. Repositories without a first commit show the node
without a parent. Selecting it opens Staged (HEAD → index), Unstaged (index →
working tree) and Untracked file groups in the existing file panel. A partially
staged file can appear in both groups, with a separate diff for each. New files
show a text preview; binary and truncated results retain their explicit messages.
Refresh and window focus reload the status and selected working-tree file groups.
Automatic refresh retains the open diff when its file still exists; explicit
Refresh changes closes it. Committed selections and their diffs remain unchanged.
Clean repositories omit the extra graph row; status failures are displayed
separately from history errors.

Use **Stage** on an Unstaged or Untracked row, or **Unstage** on a Staged row.
Checkboxes select files independently in each group; **Stage selected** /
**Unstage selected** applies to that group's checked files. **Stage all** /
**Unstage all** applies to the displayed group only. Clicking the filename still
opens its diff. These actions work through the selected local, WSL or SSH endpoint.

Operations affect whole files: staging a partially staged file replaces its
index contents with the current working version. Unstage resets its index entry
to HEAD (or removes it before the first commit), preserving working files and
HEAD. Renames include both paths. Staging a conflict file marks it resolved;
the panel explicitly indicates this effect. There is no hunk/line staging yet.

While an operation runs, index controls and refresh are disabled for that
repository. Watcher invalidations are deferred. Afterwards, status and files are
reloaded and an open diff follows the file to its new group when possible.
Loaded history pages and scroll position are preserved. Errors remain visible;
the app refreshes state but never automatically retries the write after a lost
connection or timeout. Check the refreshed changes before retrying.

Stale selections, index locks and directory selections produce errors rather
than silently including other files. In particular, replacing a file with a
directory can require handling that transition outside this whole-file UI.
Submodule staging updates its recorded commit only, not files inside it.

### Creating commits

Select **Uncommitted changes**, review the **Staged** file list and open individual
diffs, then enter a **Commit message** and click **Commit staged**. The first line
is the summary; additional lines can hold a description. The commit includes the
entire index, regardless of the stage/unstage checkboxes. Unstaged changes and
untracked files are not added. The form shows the current branch, the first-commit
state or a detached HEAD warning. The server rejects a changed HEAD/branch so you
can review the refreshed destination before trying again.

A nonblank message and staged changes are required. Unresolved conflicts and
ongoing merge, rebase, cherry-pick or revert operations must be handled with Git
outside the app first. Commits use the identity, hooks and signing configuration
on the selected local/WSL/SSH endpoint. Failures such as missing identity, hook
rejection, signing failure or an index lock are displayed in the panel.

During a commit, further writes and refreshes wait for its response. On success,
the panel shows the commit OID and clears the message. History, branches, status,
file groups and any remaining working diff refresh after either success or error.
On error the message stays available; check history before retrying because a
timeout or lost response can occur after Git has created the commit. Writes are
never automatically retried. Normal window closing waits for pending Git writes.

Drafts and commit feedback survive switching, closing and reopening repository
tabs during the current app session. They are not saved across app restarts.
Messages are limited to 65536 UTF-8 bytes and cannot contain NUL. Git trims excess
whitespace while preserving lines beginning with `#`. External Git clients and
hooks can change the index after review; the commit uses the index Git sees when
it executes. Amend, empty commits and integration-operation continuation are not
available in this form.

### AI commit messages

In **Edit project → Commit message agent**, select **Codex** or **Claude** and
save. Existing projects default to **None**. Install a current version of the
chosen CLI and sign in on the repository's endpoint: this computer for local
repositories, the distribution for WSL, or the host for SSH. The executable
(`codex` or `claude`) must be on the Git server process's PATH.

In **Uncommitted changes**, click **Generate with Codex/Claude**. If there are
staged files, only their staged diff is sent to the agent. Otherwise, all tracked
working changes and untracked text files are included. Binary files are described
without their contents. Generation fills the editable message field; review it,
stage the intended changes and click **Commit staged** yourself. Generation never
stages files or creates a commit. The selected CLI sends the diff to its configured
AI service using its endpoint authentication.

Opening a repository from a project card uses that project's agent. If a shared
or restored repository belongs to multiple projects, the form lets you choose
whose settings to use. **Project settings** opens the selected project's editor.
Repositories without a matching saved project require a project association before
generation is available.

Use **Cancel generation** to stop waiting and request cancellation. Closing the
tab also requests cancellation. Existing text stays intact on failure or cancellation.
You may type while generation runs; a result never replaces edits made in the
meantime. Changes to the repository or selected agent also invalidate old results.
Stage/Unstage and Commit wait until generation finishes or is cancelled.

Generation uses the CLI's default model and supports a 256 KiB diff context;
oversized diffs or untracked text previews produce an error asking you to stage a
smaller set, rather than silently generating from a truncated diff. Agent execution
is limited to two minutes and two concurrent requests per Git server. Codex runs
with user configuration/rules ignored and a read-only sandbox; Claude runs with
tools and MCP servers disabled. Both receive the prepared snapshot in an isolated
temporary directory, with a prompt that prohibits tools and repository changes.
Install recent CLIs supporting these flags; authentication errors and
unsupported options appear in the form.

When a project is opened, the app updates only its `lastOpened` value. A late
launch completion cannot recreate a deleted project or overwrite edited fields.

Removing a project deletes its catalog entry from SQLite after confirmation.
Cancel or Escape keeps it; an error leaves the card and dialog available for
retry. Local, WSL and SSH entries can be removed without accessing their paths
or connecting to their servers. Shared repository tabs and subscriptions stay
active while another card or open tab uses them. Read-only instances cannot
remove projects. Existing legacy JSON files are preserved and are not reimported
after deletion. The database schema and workspace JSON format are unchanged.

Git indicators refresh after loading or saving projects and when the app regains
focus. For a directory or ordinary project file, the containing repository is used.
For `.code-workspace`, `.sln` and `.slnx`, explicitly listed folders/projects are
also checked, with duplicate worktree roots shown once. Child directories are not
scanned. Hover over an indicator for its full path, branch or error details.
Paths in workspace/solution files resolve relative to those files; the card's own
path must be absolute. Untracked, staged and unstaged files count as changes.
Failed checks are shown as unavailable, never as clean.

## Remote synchronization

Use **Fetch**, **Upstream**, **Push** and **Pull** above repository history. The
current branch, upstream and ahead/behind counts appear beside these controls.
Counts reflect the last fetched remote state. Each action opens a review with
the repository endpoint, current commit and configured remote URL. Close and
reopen the review if HEAD, the branch or remote configuration changes.

- **Fetch** updates remote-tracking branches and history without changing your
  current branch, index or working files. It works with detached or unborn HEAD
  and during conflicts. It does not prune deleted branches or fetch tags.
- **Upstream** sets the current branch's tracking branch, or clears tracking.
  Fetch first if the desired remote branch is missing.
- **Push** sends the reviewed commit to one named remote branch, creating that
  branch if necessary. Review every listed push URL: a remote can have several
  destinations. **Set upstream after a successful push** configures tracking.
  Force pushes and automatic tag/submodule pushes are not offered. A rejected
  push requires fetching and reviewing the remote changes before retrying.
- **Pull** fetches the selected remote branch and fast-forwards the current
  branch. Diverged histories stop with an explanation; merge/rebase remains a
  separate Git action. Compatible local changes stay in place; Git refuses
  overwritten tracked, untracked or ignored files. No automatic stash is made.

Progress includes the current stage and expandable **Git output**. **Cancel**
requests cancellation and keeps other writes blocked until Git responds. Hiding
the review or closing a repository tab lets the operation continue; reopening
the tab shows its progress or result. Normal window closing waits for pending
writes. History, branches, status and working diffs refresh after every result,
while compatible selections and the commit-message draft remain available.

Cancellation or an error can arrive after a remote has accepted changes. This
also applies to a failure at one of several push destinations or to upstream
configuration after a successful push. Review the refreshed state before
retrying; the app never retries a write automatically. Progress and results last
for this app session only.

Git runs on the repository's local, WSL or SSH endpoint, using that endpoint's
configured remotes, credential helpers and SSH setup. Interactive terminal
prompts are disabled; there is no built-in sign-in or remote editor. Configure
authentication and add/edit remotes with Git on that endpoint, then refresh.
Network commands have a ten-minute process limit. Remote branch deletion, tag
synchronization, pruning and automatic merge/rebase are not included.

## Stashes

Open **Stashes** above repository history. The list is shared by all worktrees
of that repository. Select an entry to inspect **Tracked changes** (including
staged changes), **Saved index**, and, when present, **Untracked files**. Selecting
a file opens its saved diff; binary, empty and truncated previews are explicit.
Your history selection and commit-message draft remain in place.

- **Create stash** saves the current tracked changes and restores the index and
  tracked working files to HEAD. Add an optional message and choose **Include
  untracked files** to save and remove those files too. Ignored files are excluded.
  The operation saves the changes present when Git runs. A first commit is required;
  detached HEAD is supported. Handle changed submodules inside their worktrees first.
- **Apply** restores the selected stash and keeps it as a backup. **Restore staged
  changes to the index** also restores the saved staging state; clear it to use
  Git's normal apply behavior.
- **Pop** applies the selected stash and drops it only after successful application
  and a fresh check of the stash list. Conflicts or a concurrent list change keep
  the entry available. If application succeeded but dropping failed, drop the entry
  separately after checking the working changes.
- **Drop** requires reviewing the specific entry and confirming **Drop stash**.
  It removes the entry from the shared stash list without changing working files.
  The app has no undo for this action.

Apply/pop can conflict with the current branch or local changes. Git's error and
the refreshed working-tree status show the outcome; resolve conflicts with Git,
then refresh. Create/apply are blocked during unresolved conflicts or an active
merge/rebase/cherry-pick/revert/bisect operation. Drop remains available after review.

Writes are serialized with branch, remote, index and commit operations. Closing
the stash browser or repository tab lets a pending write finish; its result remains
available when you reopen the tab. Normal window closing waits for it. Any result
refreshes history, status and the stash list; failed or interrupted operations
are never automatically retried because some changes may already have completed.
External Git changes can invalidate a review; refresh and review again. Stashes
persist in Git, while browser selection, reviews and feedback are session-only.
The same workflow runs on the repository's local, WSL or SSH endpoint.

## Current Limitations

- Git supports viewing, observing, whole-file stage/unstage, ordinary commits, branch changes, remote synchronization and stash workflows. Merge/rebase, integration-operation continuation and partial staging are not implemented yet.
- Remote launch options are only wired up for VS Code.
- Remote Git supports x86_64 Linux with glibc (Ubuntu 22.04 or compatible); remote Windows, macOS and ARM64 binaries are not supported.
- Visual Studio launch paths are currently hard-coded for Windows installs.
