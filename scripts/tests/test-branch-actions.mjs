// Real Elmish transitions and rendered confirmation UI; isolated IPC only.
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { init, update, Msg, canChangeBranch, canApplyBranchAction } from '../../src/bin/fable-js/src/State.js';
import { BranchAction, DiffTarget } from '../../src/bin/fable-js/src/domain/GitProtocol.js';
import { RepositoryPanel } from '../../src/bin/fable-js/src/ui/DesktopTabs.js';

const cases = new Msg(0, []).cases();
const create = (name = 'feature/нове', checkout = true, tracking = undefined) => new BranchAction(0, [name, head, tracking, checkout]);
const switchTo = (name = 'topic', oid = head) => new BranchAction(1, [name, oid]);
const remove = (name = 'topic', force = false) => new BranchAction(2, [name, head, force]);
const head = 'a'.repeat(40);
const nextHead = 'b'.repeat(40);
const file = { path: 'partial.txt', status: 'M' };
const commits = [{ oid: head, parents: [], subject: 'Base', refs: ['refs/heads/main'], authorName: 'A', authorEmail: 'a@b', authorDate: '', commitDate: '' }];
const branch = (name, isCurrent = false, remote = false) => ({ name, oid: head, refName: `refs/${remote ? 'remotes' : 'heads'}/${name}`, isCurrent, isRemote: remote });
let branches = [branch('main', true), branch('topic'), branch('origin/topic', false, true)];
let status = { head, branch: 'main', entries: [{ path: file.path, kind: 'tracked', index: 'M', worktree: 'M' }] };
let runtime = 'session-1';
let failBranches = false;
let failStatus = false;
let delayedPatch = false;
const calls = [], writes = [], patches = [], responses = [];
let state = init()[0];
globalThis.isTauri = true;
globalThis.window = { __TAURI_INTERNALS__: { invoke(command, args) {
    calls.push({ command, ...args });
    if (command === 'git_open') return Promise.resolve({ repoId: runtime });
    if (command === 'git_status') return failStatus ? Promise.reject(new Error('Status unavailable')) : Promise.resolve(status);
    if (command === 'git_branches') return failBranches ? Promise.reject(new Error('Branches unavailable')) : Promise.resolve({ branches, head: status.head, currentBranch: status.branch });
    if (command === 'git_log') return Promise.resolve({ commits, nextCursor: 'old-cursor' });
    if (command === 'git_diff_files') return Promise.resolve(args.params.target.kind === 'untracked' ? [] : [file]);
    if (command === 'git_diff') return delayedPatch ? new Promise(resolve => patches.push(resolve)) : Promise.resolve({ text: `fresh ${status.branch}`, binary: false, truncated: false });
    if (['git_branch_action', 'git_stage', 'git_unstage', 'git_commit'].includes(command)) return new Promise((resolve, reject) => writes.push({ command, ...args, resolve, reject }));
    throw new Error(`Unexpected IPC ${command}`);
} } };
const dispatch = msg => {
    if (cases[msg.tag] === 'OnBranchAction') responses.push(msg);
    const [next, commands] = update(msg, state);
    state = next;
    for (const run of commands) run(dispatch);
};
const send = (name, ...fields) => {
    assert.ok(cases.includes(name), name);
    dispatch(new Msg(cases.indexOf(name), fields));
};
const settle = async () => { for (let i = 0; i < 16; i++) await new Promise(resolve => setImmediate(resolve)); };
const tab = () => Array.from(state.repositoryTabs).find(t => t.id === state.activeRepositoryTab);
const render = () => renderToStaticMarkup(React.createElement(RepositoryPanel, { tab: tab(), dispatch }));
const open = async endpoint => {
    send('OpenRepositoryTab', { root: '/fixture', name: 'fixture', endpoint });
    await settle();
    return tab().id;
};
let id = await open(undefined);
assert.match(render(), /New branch/);
assert.match(render(), /Create tracking branch/);
send('NavigateToBranch', id, 'refs/heads/topic');
await settle();
assert.equal(writes.length, 0, 'Navigation must never switch');
assert.match(render(), /From selected commit/);
for (const name of ['', 'bad name', '-force', 'HEAD', '@{-1}', 'a..b', 'a.lock', 'main']) {
    send('ReviewBranchAction', id, create(name));
    send('ApplyBranchAction', id);
    assert.equal(writes.length, 0, name);
}
send('ReviewBranchAction', id, create('feature/<script>'));
assert.match(render(), /feature\/&lt;script&gt;/);
send('CloseBranchDialog', id);
send('ApplyBranchAction', id);
assert.equal(writes.length, 0, 'Cancel has no write');
for (const action of [switchTo('main'), remove('main'), switchTo('missing'), remove('origin/topic'), switchTo('topic', nextHead)]) {
    send('ReviewBranchAction', id, action);
    assert.equal(canApplyBranchAction(tab()), false);
}

// Review is bound to the displayed HEAD, even when a watcher refreshes it.
send('ReviewBranchAction', id, switchTo());
status = { ...status, head: nextHead };
send('RefreshRepositoryHistory', id);
await settle();
assert.equal(canApplyBranchAction(tab()), false);
assert.match(render(), /HEAD changed/);
send('ApplyBranchAction', id);
assert.equal(writes.length, 0);
status = { ...status, head };
send('CloseBranchDialog', id);
send('RefreshRepositoryHistory', id);
await settle();

// Branch tips can change without HEAD changing, including remote tracking sources.
for (const [action, target] of [[switchTo(), 'topic'], [create('tracking', true, 'refs/remotes/origin/topic'), 'origin/topic']]) {
    send('ReviewBranchAction', id, action);
    branches = branches.map(b => b.name === target ? { ...b, oid: nextHead } : b);
    send('RefreshRepositoryHistory', id);
    await settle();
    assert.equal(canApplyBranchAction(tab()), false);
    assert.match(render(), /selected branch changed/);
    send('ApplyBranchAction', id);
    assert.equal(writes.length, 0);
    send('CloseBranchDialog', id);
    branches = branches.map(b => ({ ...b, oid: head }));
    send('RefreshRepositoryHistory', id);
    await settle();
}

// Reopen on write; serialize all writes/refreshes and ignore an obsolete working diff.
send('SelectWorkingTree', id);
await settle();
send('EditCommitMessage', id, 'Keep this draft');
delayedPatch = true;
send('SelectWorkingTreeFile', id, new DiffTarget(0, []), file.path);
await settle();
send('ReviewBranchAction', id, switchTo());
assert.match(render(), /Uncommitted paths/);
runtime = 'session-2';
send('ApplyBranchAction', id);
await settle();
const pending = writes.shift();
assert.equal(pending.command, 'git_branch_action');
assert.equal(pending.params.repoId, runtime);
assert.deepEqual(pending.params.action, { kind: 'switch', name: 'topic', expectedOid: head });
assert.equal(pending.params.expectedHead, head);
assert.equal(pending.params.expectedBranch, 'main');
assert.match(render(), /Changing branch/);
const callCount = calls.length;
send('ApplyBranchAction', id);
send('CreateCommit', id);
send('ChangeIndex', id, new DiffTarget(0, []), [file.path]);
send('CloseBranchDialog', id);
send('EditBranchAction', id, create('changed-while-pending'));
send('GitChanged', undefined, '/fixture', true, true);
send('RefreshRepositoryHistory', id);
send('Tick', new Date());
await settle();
assert.equal(calls.length, callCount);
assert.equal(tab().branchDialog.action.tag, 1);
state.isWindowClosePending = true;
assert.equal(Array.from(update(new Msg(cases.indexOf('ContinueWindowClose'), []), state)[1]).length, 0);
state.isWindowClosePending = false;
patches.shift()({ text: 'obsolete patch' });
await settle();
assert.doesNotMatch(render(), /obsolete patch/);
delayedPatch = false;
status = { ...status, branch: 'topic' };
branches = [branch('main'), branch('topic', true), branch('origin/topic', false, true)];
pending.resolve(true);
await settle();
assert.equal(tab().branchDialog, undefined);
assert.equal(tab().gitWriteRequestId, undefined);
assert.equal(tab().commitDraft.message, 'Keep this draft');
assert.match(render(), /Switched to topic/);
assert.match(render(), /fresh topic/);
assert.ok(calls.slice(callCount).some(c => c.command === 'git_log' && c.params.cursor == null));

// Default and force deletion have distinct payloads and an explicit warning.
send('ReviewBranchAction', id, remove('main'));
assert.match(render(), /Safe deletion requires/);
send('EditBranchAction', id, remove('main', true));
assert.match(render(), /may become unreachable/);
send('ApplyBranchAction', id);
await settle();
assert.deepEqual(writes[0].params.action, { kind: 'delete', name: 'main', expectedOid: head, force: true });
writes.shift().reject(new Error('Branch is used by another worktree'));
await settle();
assert.match(render(), /Branch is used by another worktree/);
assert.match(render(), /Review refreshed branches and changes before retrying/);
assert.equal(writes.length, 0, 'Never automatically retry a mutation');
assert.ok(tab().branchDialog);
send('CloseBranchDialog', id);

// Close/reopen while pending still blocks writes; late completions cannot release a newer operation.
send('ReviewBranchAction', id, create('new-topic', false));
send('ApplyBranchAction', id);
await settle();
const closed = writes.shift();
const requestId = tab().gitWriteRequestId;
dispatch(responses[0]);
assert.equal(tab().gitWriteRequestId, requestId);
send('CloseRepositoryTab', id);
id = await open(undefined);
assert.equal(tab().gitWriteRequestId, requestId);
send('ReviewBranchAction', id, create());
assert.match(render(), /Git operation in progress/);
send('ApplyBranchAction', id);
assert.equal(writes.length, 0);
send('CloseRepositoryTab', id);
closed.reject(new Error('Connection lost after write'));
await settle();
id = await open(undefined);
assert.match(render(), /Connection lost after write/);

// Staging and message generation prevent concurrent branch changes.
send('SelectWorkingTree', id);
await settle();
send('ChangeIndex', id, new DiffTarget(0, []), [file.path]);
await settle();
assert.equal(canChangeBranch(tab()), false);
send('ReviewBranchAction', id, create());
assert.equal(tab().branchDialog, undefined);
writes.shift().resolve(true);
await settle();
tab().commitGeneration = { requestId: 'generation' };
assert.equal(canChangeBranch(tab()), false);
tab().commitGeneration = undefined;

// Failed reads and conflicts block actions; unborn and detached states are explicit.
for (const failure of ['branches', 'status', 'conflict']) {
    failBranches = failure === 'branches';
    failStatus = failure === 'status';
    status = { head, branch: 'topic', entries: failure === 'conflict' ? [{ path: file.path, kind: 'conflict' }] : [] };
    send('RefreshRepositoryHistory', id);
    await settle();
    assert.equal(canChangeBranch(tab()), false, failure);
}
failBranches = false;
failStatus = false;
status = { head: undefined, branch: 'unborn', entries: [] };
branches = [];
send('RefreshRepositoryHistory', id);
await settle();
assert.match(render(), /disabled="">New branch/);
assert.match(render(), /No commits yet/);

// One transport path for local, WSL and SSH; remote tracking and detached recovery are explicit.
status = { head, branch: undefined, entries: [] };
branches = [branch('main'), branch('origin/topic', false, true)];
for (const endpoint of [{ kind: 'wsl', distribution: 'Ubuntu' }, { kind: 'ssh', host: 'example', username: 'tester' }]) {
    const remoteId = await open(endpoint);
    send('ReviewBranchAction', remoteId, create('tracking-topic', true, 'refs/remotes/origin/topic'));
    assert.match(render(), /detached HEAD/);
    assert.match(render(), /Upstream: refs\/remotes\/origin\/topic/);
    assert.match(render(), endpoint.kind === 'wsl' ? /WSL: Ubuntu/ : /SSH: tester@example/);
    send('ApplyBranchAction', remoteId);
    await settle();
    const remote = writes.shift();
    assert.deepEqual(remote.endpoint, endpoint);
    assert.deepEqual(remote.params.action, { kind: 'create', name: 'tracking-topic', startOid: head, trackingRef: 'refs/remotes/origin/topic', checkout: true });
    remote.resolve(true);
    await settle();
    assert.match(render(), /Created and switched to tracking-topic/);
}
console.log('Branch actions: confirmation, validation, routing, write/read races, refresh and tab lifecycle passed.');
