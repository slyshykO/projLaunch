// Real Elmish transitions and rendered stash browser, with isolated IPC fixtures.
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { init, update, Msg, canApplyStashAction } from '../../src/bin/fable-js/src/State.js';
import { StashAction, DiffTarget, BranchAction } from '../../src/bin/fable-js/src/domain/GitProtocol.js';
import { RepositoryPanel } from '../../src/bin/fable-js/src/ui/DesktopTabs.js';

const cases = new Msg(0, []).cases();
const head = 'a'.repeat(40), saved = 'b'.repeat(40), savedIndex = 'c'.repeat(40), untracked = 'd'.repeat(40);
const first = { index: 0, oid: saved, parents: [head, savedIndex, untracked], message: 'On main: зберегти <script>', createdAt: '2026-12-13T10:00:00Z' };
const second = { index: 1, oid: 'e'.repeat(40), parents: [head, savedIndex], message: 'Older work', createdAt: '2026-12-12T10:00:00Z' };
const create = (message = 'Save my work', include = true) => new StashAction(0, [message, include]);
const apply = (entry = first, restore = true, pop = false) => new StashAction(1, [entry, restore, pop]);
const drop = (entry = first) => new StashAction(2, [entry]);
let entries = [first, second];
let status = { head, branch: 'main', ahead: 0, behind: 0, entries: [{ path: 'file.txt', kind: 'tracked', index: 'M', worktree: 'M', submodule: 'N...' }] };
let runtime = 'session-1', slowList = false, failList = false, slowFiles = false, slowPatch = false;
const calls = [], writes = [], lists = [], files = [], patches = [], responses = [];
const changed = [{ path: 'file.txt', status: 'M' }, { path: 'other.txt', status: 'A' }];
let state = init()[0];
globalThis.isTauri = true;
globalThis.window = { __TAURI_INTERNALS__: { invoke(command, args) {
    calls.push({ command, ...args });
    if (command === 'git_open') return Promise.resolve({ repoId: runtime });
    if (command === 'git_status') return Promise.resolve(status);
    if (command === 'git_branches') return Promise.resolve({ branches: [], remotes: [], head: status.head, currentBranch: status.branch });
    if (command === 'git_log') return Promise.resolve({ commits: [{ oid: head, parents: [], subject: 'Base', refs: ['refs/heads/main'], authorName: 'A', authorEmail: 'a@b', authorDate: '', commitDate: '' }], nextCursor: 'old-cursor' });
    if (command === 'git_stashes') return failList ? Promise.reject(new Error('List unavailable')) : slowList ? new Promise(resolve => lists.push(resolve)) : Promise.resolve(entries);
    if (command === 'git_diff_files') return slowFiles && args.params.target.oid === saved ? new Promise(resolve => files.push(resolve)) : Promise.resolve(changed);
    if (command === 'git_diff') return slowPatch ? new Promise(resolve => patches.push(resolve)) : Promise.resolve({ text: '+saved text <script>', binary: false, truncated: false });
    if (command === 'git_stash_action') return new Promise((resolve, reject) => writes.push({ ...args, resolve, reject }));
    throw new Error(`Unexpected IPC ${command}`);
} } };
const dispatch = msg => {
    if (cases[msg.tag] === 'OnStashAction') responses.push(msg);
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
    send('OpenStashes', tab().id);
    await settle();
    return tab().id;
};
let id = await open(undefined);
assert.match(render(), /зберегти &lt;script&gt;/);
send('SelectStash', id, first);
await settle();
assert.equal(tab().stashBrowser.groups.length, 3);
assert.deepEqual(calls.filter(c => c.command === 'git_diff_files').slice(-3).map(c => c.params.target), [
    { kind: 'commit', oid: saved, parent: 1 }, { kind: 'commit', oid: savedIndex, parent: undefined }, { kind: 'commit', oid: untracked, parent: undefined }
]);
const target = tab().stashBrowser.groups[0][1];
send('SelectStashFile', id, target, changed[0]);
await settle();
assert.match(render(), /saved text &lt;script&gt;/);
for (const action of [create(), apply(), apply(first, false, true), drop()]) {
    send('ReviewStashAction', id, action);
    assert.ok(canApplyStashAction(tab()));
    if (action.tag === 2) assert.match(render(), /cannot undo a drop/);
    send('CloseStashReview', id);
    send('ApplyStashAction', id);
}
assert.equal(writes.length, 0, 'Back and closing a review never write');

// HEAD and stash stack are independently reviewed, including shifted indices.
send('ReviewStashAction', id, apply());
status = { ...status, head: 'f'.repeat(40) };
send('RefreshRepositoryHistory', id);
await settle();
assert.equal(canApplyStashAction(tab()), false);
status = { ...status, head };
send('RefreshRepositoryHistory', id);
await settle();
send('ReviewStashAction', id, drop());
entries = [{ ...second, index: 0 }, { ...first, index: 1 }];
send('RefreshStashes', id);
await settle();
assert.equal(canApplyStashAction(tab()), false);
send('ApplyStashAction', id);
assert.equal(writes.length, 0);
entries = [first, second];
send('CloseStashReview', id);
send('RefreshStashes', id);
await settle();

// Late file and patch responses cannot overwrite another stash/file selection.
slowFiles = true;
send('SelectStash', id, first);
await settle();
send('SelectStash', id, second);
await settle();
files.shift()([{ path: 'obsolete', status: 'M' }]);
await settle();
assert.equal(tab().stashBrowser.selected.oid, second.oid);
assert.doesNotMatch(render(), /obsolete/);
slowFiles = false;
slowPatch = true;
const secondTarget = tab().stashBrowser.groups[0][1];
send('SelectStashFile', id, secondTarget, changed[0]);
await settle();
send('SelectStashFile', id, secondTarget, changed[1]);
await settle();
patches.shift()({ text: 'obsolete patch' });
patches.shift()({ text: '', binary: true, truncated: true });
await settle();
assert.doesNotMatch(render(), /obsolete patch/);
assert.match(render(), /Binary file/);
assert.match(render(), /truncated/);
slowPatch = false;

// Serialize writes, reopen runtime handles, preserve drafts and refresh every outcome.
send('SelectWorkingTree', id);
await settle();
send('EditCommitMessage', id, 'Keep my commit draft');
send('ReviewStashAction', id, apply(first, true, true));
runtime = 'session-2';
send('ApplyStashAction', id);
await settle();
const pending = writes.shift();
assert.equal(pending.params.repoId, runtime);
assert.deepEqual(pending.params.expectedStashes, [first.oid, second.oid]);
assert.deepEqual(pending.params.action, { kind: 'apply', index: 0, oid: saved, restoreIndex: true, pop: true });
const count = calls.length;
send('ApplyStashAction', id);
send('CreateCommit', id);
send('ChangeIndex', id, new DiffTarget(0, []), ['file.txt']);
send('ReviewBranchAction', id, new BranchAction(0, ['new', head, undefined, true]));
send('RefreshStashes', id);
send('RefreshRepositoryHistory', id);
await settle();
assert.equal(calls.length, count);
state.isWindowClosePending = true;
assert.equal(Array.from(update(new Msg(cases.indexOf('ContinueWindowClose'), []), state)[1]).length, 0);
state.isWindowClosePending = false;
send('CloseRepositoryTab', id);
id = await open(undefined);
assert.ok(tab().gitWriteRequestId);
pending.reject(new Error('Stash apply conflicted; entry kept'));
await settle();
assert.equal(tab().gitWriteRequestId, undefined);
assert.equal(tab().commitDraft.message, 'Keep my commit draft');
assert.match(render(), /entry kept/);
assert.ok(calls.slice(count).some(c => c.command === 'git_log' && c.params.cursor == null));
assert.equal(tab().stashBrowser.entries.length, 2);

// Mutations and results route by endpoint/root and survive closing the tab.
for (const endpoint of [undefined, { kind: 'wsl', distribution: 'Ubuntu' }, { kind: 'ssh', host: 'example.invalid', username: 'dev' }]) {
    id = await open(endpoint);
    for (const [action, payload] of [[create(), { kind: 'create', message: 'Save my work', includeUntracked: true }], [apply(), { kind: 'apply', index: 0, oid: saved, restoreIndex: true, pop: false }], [drop(), { kind: 'drop', index: 0, oid: saved }]]) {
        send('ReviewStashAction', id, action);
        send('ApplyStashAction', id);
        await settle();
        const writing = writes.shift();
        assert.ok(writing);
        assert.deepEqual(writing.endpoint, endpoint);
        assert.deepEqual(writing.params.action, payload);
        const stale = responses[0];
        dispatch(stale);
        assert.ok(tab().gitWriteRequestId, 'Old result cannot release a newer write guard');
        send('CloseRepositoryTab', id);
        writing.resolve({ message: 'Saved while closed' });
        await settle();
        id = await open(endpoint);
        assert.match(render(), /Saved while closed/);
    }
}
// A list failure is visible and disables writes, and closing cancels application of old reads.
failList = true;
send('RefreshStashes', id);
await settle();
send('ReviewStashAction', id, drop());
assert.equal(canApplyStashAction(tab()), false);
assert.match(render(), /List unavailable/);
failList = false;
slowList = true;
send('RefreshStashes', id);
await settle();
send('CloseStashes', id);
lists.shift()([]);
await settle();
assert.equal(tab().stashBrowser, undefined);
slowList = false;
send('OpenStashes', id);
await settle();
for (const entriesChanged of [[], [{ ...status.entries[0], kind: 'untracked' }], [{ ...status.entries[0], kind: 'conflict' }], [{ ...status.entries[0], submodule: 'S.M.' }]]) {
    const before = status;
    status = { ...status, entries: entriesChanged };
    send('RefreshRepositoryHistory', id);
    await settle();
    send('ReviewStashAction', id, create('', false));
    assert.equal(canApplyStashAction(tab()), false);
    status = before;
}
console.log('Stash actions: review, preview groups, stale reads, endpoints, write guards, conflicts and tab/window lifecycle passed.');
