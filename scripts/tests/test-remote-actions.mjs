// Real Elmish transitions and rendered review UI; isolated, controllable IPC.
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { init, update, Msg, canApplyRemoteAction } from '../../src/bin/fable-js/src/State.js';
import { RemoteAction, BranchAction, DiffTarget, repositoryKey } from '../../src/bin/fable-js/src/domain/GitProtocol.js';
import { RepositoryPanel } from '../../src/bin/fable-js/src/ui/DesktopTabs.js';

const cases = new Msg(0, []).cases();
const head = 'a'.repeat(40), nextHead = 'b'.repeat(40);
const fetch = () => new RemoteAction(0, []);
const upstream = reference => new RemoteAction(1, [reference]);
const push = (branch = 'main', tracking = true) => new RemoteAction(2, [branch, tracking]);
const pull = (branch = 'main') => new RemoteAction(3, [branch]);
const origin = { name: 'origin', url: '/bare-fetch', pushUrls: ['/bare-push', '/mirror'] };
const other = { name: 'other', url: '/other', pushUrls: ['/other'] };
let remotes = [origin, other];
let status = { head, branch: 'main', upstream: 'origin/main', ahead: 2, behind: 1,
    entries: [{ path: 'file.txt', kind: 'tracked', index: 'M', worktree: 'M' }] };
let runtime = 'session-1', slowOpen = false, slowProgress = false, slowPatch = false;
let state = init()[0];
const calls = [], writes = [], opens = [], polls = [], patches = [], responses = [];
globalThis.isTauri = true;
globalThis.window = { __TAURI_INTERNALS__: { invoke(command, args) {
    calls.push({ command, ...args });
    if (command === 'git_open') return slowOpen ? new Promise(resolve => opens.push(resolve)) : Promise.resolve({ repoId: runtime });
    if (command === 'git_status') return Promise.resolve(status);
    if (command === 'git_branches') return Promise.resolve({ remotes, head: status.head, currentBranch: status.branch, branches: [
        { name: 'main', oid: head, refName: 'refs/heads/main', isRemote: false, isCurrent: true },
        { name: 'origin/main', oid: head, refName: 'refs/remotes/origin/main', isRemote: true, isCurrent: false }
    ] });
    if (command === 'git_log') return Promise.resolve({ commits: [{ oid: head, parents: [], subject: 'Base', refs: ['refs/heads/main'], authorName: 'A', authorEmail: 'a@b', authorDate: '', commitDate: '' }], nextCursor: 'old-cursor' });
    if (command === 'git_diff_files') return Promise.resolve(args.params.target.kind === 'untracked' ? [] : [{ path: 'file.txt', status: 'M' }]);
    if (command === 'git_diff') return slowPatch ? new Promise(resolve => patches.push(resolve)) : Promise.resolve({ text: 'fresh diff', binary: false, truncated: false });
    if (command === 'git_remote_action') return new Promise((resolve, reject) => writes.push({ ...args, resolve, reject }));
    if (command === 'git_remote_progress') return slowProgress ? new Promise(resolve => polls.push(resolve)) : Promise.resolve({ stage: 'Receiving objects', output: '50% <script>' });
    if (command === 'git_cancel') return Promise.resolve(false); // Registration can race: retry until the write settles.
    throw new Error(`Unexpected IPC ${command}`);
} } };
const dispatch = msg => {
    if (cases[msg.tag] === 'OnRemoteAction') responses.push(msg);
    const [next, commands] = update(msg, state);
    state = next;
    for (const command of commands) command(dispatch);
};
const send = (name, ...fields) => dispatch(new Msg(cases.indexOf(name), fields));
const settle = async () => { for (let i = 0; i < 16; i++) await new Promise(resolve => setImmediate(resolve)); };
const tab = () => Array.from(state.repositoryTabs).find(t => t.id === state.activeRepositoryTab);
const render = () => renderToStaticMarkup(React.createElement(RepositoryPanel, { tab: tab(), dispatch }));
const open = async endpoint => {
    send('OpenRepositoryTab', { root: '/fixture', name: 'fixture', endpoint });
    await settle();
    return tab().id;
};
let id = await open(undefined);
assert.match(render(), /2 ahead \/ 1 behind/);
for (const action of [fetch(), upstream('refs/remotes/origin/main'), push(), pull()]) {
    send('ReviewRemoteAction', id, action);
    assert.ok(canApplyRemoteAction(tab()));
    assert.match(render(), /remote-action-/);
    send('CloseRemoteDialog', id);
    send('ApplyRemoteAction', id);
    assert.equal(writes.length, 0, 'Closing a review does not write');
}
send('ReviewRemoteAction', id, push());
assert.match(render(), /\/bare-push/);
assert.match(render(), /\/mirror/);
assert.match(render(), /uncommitted changes/);
for (const name of ['', '-force', 'HEAD', '@{-1}', 'bad name', 'a..b']) {
    send('EditRemoteAction', id, push(name), origin);
    assert.equal(canApplyRemoteAction(tab()), false, name);
    send('ApplyRemoteAction', id);
}
assert.equal(writes.length, 0);
send('EditRemoteAction', id, push('topic/<script>'), origin);
assert.match(render(), /topic\/&lt;script&gt;/);
// Review is invalidated by changed URLs or HEAD, including watcher refreshes.
remotes = [{ ...origin, pushUrls: ['/different'] }, other];
send('RefreshRepositoryHistory', id);
await settle();
assert.equal(canApplyRemoteAction(tab()), false);
remotes = [origin, other];
status = { ...status, head: nextHead };
send('RefreshRepositoryHistory', id);
await settle();
assert.equal(canApplyRemoteAction(tab()), false);
status = { ...status, head };
send('CloseRemoteDialog', id);
send('RefreshRepositoryHistory', id);
await settle();

// Reopen before writing; protect every competing write and stale working diff.
send('SelectWorkingTree', id);
await settle();
send('EditCommitMessage', id, 'Keep my draft');
slowPatch = true;
send('SelectWorkingTreeFile', id, new DiffTarget(0, []), 'file.txt');
await settle();
send('ReviewRemoteAction', id, push());
send('EditRemoteAction', id, push('feature/new'), origin);
runtime = 'session-2';
send('ApplyRemoteAction', id);
await settle();
const pending = writes.shift();
assert.equal(pending.params.repoId, runtime);
assert.equal(pending.params.expectedHead, head);
assert.equal(pending.params.expectedBranch, 'main');
assert.deepEqual(pending.params.remote, origin);
assert.deepEqual(pending.params.action, { kind: 'push', remoteBranch: 'feature/new', setUpstream: true });
const count = calls.length;
send('ApplyRemoteAction', id);
send('CreateCommit', id);
send('ReviewBranchAction', id, new BranchAction(0, ['new', head, undefined, true]));
send('ChangeIndex', id, new DiffTarget(0, []), ['file.txt']);
send('GitChanged', undefined, '/fixture', true, true);
send('RefreshRepositoryHistory', id);
await settle();
assert.equal(calls.length, count);
patches.shift()({ text: 'obsolete diff' });
await settle();
assert.doesNotMatch(render(), /obsolete diff/);
slowPatch = false;
send('CloseRemoteDialog', id);
send('Tick', new Date());
await settle();
assert.match(render(), /Receiving objects/);
assert.match(render(), /50% &lt;script&gt;/);
state.isWindowClosePending = true;
assert.equal(Array.from(update(new Msg(cases.indexOf('ContinueWindowClose'), []), state)[1]).length, 0);
state.isWindowClosePending = false;
send('CloseRepositoryTab', id);
id = await open(undefined);
assert.ok(tab().gitWriteRequestId);
assert.match(render(), /Receiving objects/);
const key = repositoryKey(undefined, '/fixture');
send('CancelRemoteAction', key);
await settle();
send('Tick', new Date());
await settle();
assert.ok(calls.filter(c => c.command === 'git_cancel').length >= 2);
assert.ok(tab().gitWriteRequestId, 'Cancel acknowledgement never releases the write guard');
pending.reject(new Error('Operation cancelled'));
await settle();
assert.equal(tab().gitWriteRequestId, undefined);
assert.equal(tab().commitDraft.message, 'Keep my draft');
assert.match(render(), /Remote updates may already have completed/);
assert.ok(calls.slice(count).some(c => c.command === 'git_log' && c.params.cursor == null));

// Cancel while reopening prevents the mutation, even when the response arrives later.
send('ReviewRemoteAction', id, fetch());
slowOpen = true;
send('ApplyRemoteAction', id);
await settle();
send('CancelRemoteAction', key);
slowOpen = false;
opens.shift()({ repoId: 'session-3' });
await settle();
assert.equal(writes.length, 0);
assert.match(render(), /Cancelled before starting/);

// Stale progress and completion never overwrite a later operation.
send('ReviewRemoteAction', id, fetch());
send('ApplyRemoteAction', id);
await settle();
const fetching = writes.shift();
slowProgress = true;
send('Tick', new Date());
await settle();
fetching.resolve({ message: 'Fetch complete', output: 'done' });
await settle();
send('ReviewRemoteAction', id, pull());
send('ApplyRemoteAction', id);
await settle();
const pulling = writes.shift();
polls.shift()({ stage: 'Obsolete progress', output: 'obsolete' });
dispatch(responses[responses.length - 1]);
await settle();
assert.ok(tab().gitWriteRequestId);
assert.doesNotMatch(render(), /Obsolete progress/);
slowProgress = false;
pulling.resolve({ message: 'Pull complete', output: '' });
await settle();

// Route every action through the chosen endpoint; results survive closed tabs.
const endpoints = [undefined, { kind: 'wsl', distribution: 'Ubuntu' }, { kind: 'ssh', host: 'example.invalid', username: 'dev' }];
for (const endpoint of endpoints) {
    id = await open(endpoint);
    for (const [action, payload] of [[fetch(), { kind: 'fetch' }], [upstream(undefined), { kind: 'upstream', reference: undefined }], [push('topic', false), { kind: 'push', remoteBranch: 'topic', setUpstream: false }], [pull('topic'), { kind: 'pull', remoteBranch: 'topic' }]]) {
        send('ReviewRemoteAction', id, action);
        send('EditRemoteAction', id, action, origin);
        send('ApplyRemoteAction', id);
        await settle();
        const writing = writes.shift();
        assert.ok(writing);
        assert.deepEqual(writing.endpoint, endpoint);
        assert.deepEqual(writing.params.action, payload);
        send('CloseRepositoryTab', id);
        writing.resolve({ message: 'Completed while closed', output: '' });
        await settle();
        id = await open(endpoint);
        assert.match(render(), /Completed while closed/);
        assert.equal(tab().gitWriteRequestId, undefined);
    }
}
// Fetch remains available for unborn/detached/conflicted worktrees; pull needs a branch without conflicts.
for (const change of [{ head: undefined }, { branch: undefined }, { entries: [{ path: 'conflict', kind: 'conflict', index: 'U', worktree: 'U' }] }]) {
    const before = status;
    status = { ...status, ...change };
    send('RefreshRepositoryHistory', id);
    await settle();
    send('ReviewRemoteAction', id, fetch());
    assert.ok(canApplyRemoteAction(tab()));
    send('ReviewRemoteAction', id, pull());
    assert.equal(canApplyRemoteAction(tab()), false);
    status = before;
}
console.log('Remote actions: review, payloads, endpoints, cancellation, progress races, refresh and tab/window lifecycle passed.');
