// Linux clean regression checks. Runs only in an isolated temporary fixture.
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
    readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const projectRoot = fileURLToPath(new URL('../..', import.meta.url));
const testRoot = mkdtempSync(join(tmpdir(), 'projlaunch-clean-'));
const fixture = join(testRoot, 'repo with spaces');
const outside = join(testRoot, 'outside');
const toolPath = join(testRoot, 'tools');

function write(relativePath, content = 'fixture') {
    const path = join(fixture, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
}

function clean(args = [], extraEnv = {}, expectedStatus = 0) {
    // Only core shell utilities are on PATH: no dotnet, pwsh, npm or cargo.
    const result = spawnSync('/bin/bash', [join(fixture, 'make.sh'), 'clean', ...args], {
        cwd: outside,
        env: { ...process.env, PATH: toolPath, ...extraEnv },
        encoding: 'utf8',
    });
    assert.ifError(result.error);
    assert.equal(result.status, expectedStatus, result.stdout + result.stderr);
    return result;
}

try {
    mkdirSync(outside, { recursive: true });
    mkdirSync(toolPath);
    write('scripts/placeholder');
    copyFileSync(join(projectRoot, 'make.sh'), join(fixture, 'make.sh'));
    copyFileSync(join(projectRoot, 'scripts/clean.sh'), join(fixture, 'scripts/clean.sh'));
    for (const tool of ['bash', 'dirname', 'uname']) {
        symlinkSync(`/bin/${tool}`, join(toolPath, tool));
    }
    // Deterministically simulate a failed removal, even when tests run as root.
    writeFileSync(join(toolPath, 'rm'), `#!/bin/bash
if [[ -n \${FAIL_CLEAN_PATH:-} && \${!#} == "$FAIL_CLEAN_PATH" ]]; then
    echo 'Simulated permission denied' >&2
    exit 1
fi
exec /bin/rm "$@"
`);
    chmodSync(join(toolPath, 'rm'), 0o755);

    const dotnetProjects = ['build/build.fsproj', 'src/app.fsproj', 'src-test/src-test.fsproj',
        'serde-probe-lib/serde-probe-lib.fsproj', 'serde-fable-probe/Shared/Shared.fsproj',
        'serde-fable-probe/Client/Client.fsproj', 'nested/new project/new.csproj',
        'nested/[literal]\nЮнікод/new.vbproj',
        'paket-files/github.com/slyshykO/Feliz.DaisyUI/Build.fsproj',
        'paket-files/github.com/slyshykO/Feliz.DaisyUI/src/Feliz.DaisyUI/Feliz.DaisyUI.fsproj'];
    const cargoProjects = ['src-tauri/Cargo.toml', 'crates/Cargo.toml',
        'crates/git-server/Cargo.toml', 'crates/git-client/Cargo.toml', 'crates/git-protocol/Cargo.toml'];
    const nodeProjects = ['package.json', 'nested/frontend/package.json'];
    const preserved = [...dotnetProjects, ...cargoProjects, ...nodeProjects,
        'package-lock.json', 'Cargo.lock', '.git/config', 'src/Source.fs',
        'src-tauri/src/main.rs', 'src-tauri/Cargo.lock', 'src-tauri/icons/icon.ico',
        'src-tauri/gen/android/keep.txt', 'node_modules/library/bin/tool.js',
        'node_modules/library/package.json', 'node_modules/library/dist/keep.js',
        '.paket/Paket.Restore.targets', '.config/dotnet-tools.json',
        '.config/.nuget/packages/keep.txt', '.appdata/Roaming/com.projlaunch.app/projlaunch.db',
        '.codex/private.fsproj', '.codex/bin/keep.txt', 'docs/bin/keep.txt',
        'paket-files/github.com/slyshykO/Feliz.DaisyUI/src/Feliz.DaisyUI/Source.fs'];
    const removed = ['target/custom-target/release/output', 'bin/Release/output', 'obj/cache',
        'TestResults/result.trx', '.fake/cache',
        'src-tauri/binaries/project-launch-git-server-x86_64-pc-windows-msvc.exe',
        'src-tauri/binaries/project-launch-git-server-aarch64-unknown-linux-gnu',
        'src-tauri/gen/schemas/desktop-schema.json', 'serde-probe-lib/SerdeJsonCodecs.g.fs',
        'paket-files/nupkg/library.nupkg', 'paket-files/github.com/slyshykO/Feliz.DaisyUI/publish/docs/index.html'];
    for (const project of dotnetProjects) {
        for (const output of ['bin/Debug/net10.0/app.dll', 'bin/Release/net11.0/linux-x64/publish/app',
            'bin/fable-js/fable_modules/runtime.js', 'obj/cache', 'TestResults/result.trx',
            '.fable/cache', '.fable-build/output.js', 'fable_modules/runtime.js',
            'fable-generated/codec.fs', '.fake/cache']) {
            removed.push(join(dirname(project), output));
        }
    }
    for (const project of cargoProjects) {
        for (const output of ['target/debug/app', 'target/release/bundle/app.deb',
            'target/x86_64-pc-windows-msvc/debug/server.exe', 'target/aarch64-unknown-linux-gnu/custom/server']) {
            removed.push(join(dirname(project), output));
        }
    }
    for (const project of nodeProjects) {
        for (const output of ['dist/index.html', 'dist-ssr/server.js', '.vite/cache', '.vite-temp/cache',
            'node_modules/.vite/cache', 'node_modules/.vite-temp/cache']) {
            removed.push(join(dirname(project), output));
        }
    }
    for (const path of [...preserved, ...removed]) write(path);
    chmodSync(join(fixture, 'dist/index.html'), 0o444);

    writeFileSync(join(outside, 'external.fsproj'), 'external');
    mkdirSync(join(outside, 'bin'));
    const sentinel = join(outside, 'bin/keep.txt');
    writeFileSync(sentinel, 'outside');
    symlinkSync(outside, join(fixture, 'linked-project'));
    symlinkSync(outside, join(fixture, 'src/bin/external'));
    write('linked-output/project.fsproj');
    symlinkSync(outside, join(fixture, 'linked-output/bin'));
    symlinkSync(join(outside, 'missing'), join(fixture, 'linked-output/obj'));

    clean(['--dry-run']);
    clean(['--unknown'], {}, 1);
    for (const path of removed) assert.ok(existsSync(join(fixture, path)), `Preview removed ${path}`);
    clean();
    for (const path of removed) assert.ok(!existsSync(join(fixture, path)), `Artifact remains: ${path}`);
    for (const path of preserved) assert.equal(readFileSync(join(fixture, path), 'utf8'), 'fixture', path);
    assert.equal(readFileSync(sentinel, 'utf8'), 'outside');
    assert.ok(lstatSync(join(fixture, 'linked-project')).isSymbolicLink());
    for (const path of ['build/bin', 'linked-output/bin', 'linked-output/obj']) {
        assert.throws(() => lstatSync(join(fixture, path)), { code: 'ENOENT' });
    }
    clean(); // Idempotent, with the helper's outputs already gone.

    write('dist/failure.txt');
    write('src-test/bin/Debug/after-failure.dll');
    clean([], { FAIL_CLEAN_PATH: join(fixture, 'dist') }, 1);
    assert.ok(existsSync(join(fixture, 'dist/failure.txt')));
    assert.ok(!existsSync(join(fixture, 'src-test/bin')), 'Failure stopped independent cleanup');
    clean();

    // Fixed outputs and package caches must not be removed through linked parents.
    mkdirSync(join(outside, 'schemas'));
    writeFileSync(join(outside, 'schemas/keep.json'), 'outside');
    mkdirSync(join(outside, '.vite'));
    writeFileSync(join(outside, '.vite/keep.txt'), 'outside');
    rmSync(join(fixture, 'src-tauri/gen'), { recursive: true });
    symlinkSync(outside, join(fixture, 'src-tauri/gen'));
    rmSync(join(fixture, 'nested/frontend/node_modules'), { recursive: true });
    symlinkSync(outside, join(fixture, 'nested/frontend/node_modules'));
    write('build/obj/after-link');
    const result = clean([], {}, 1);
    assert.match(result.stderr, /Refusing to clean through a directory link/);
    assert.equal(readFileSync(join(outside, 'schemas/keep.json'), 'utf8'), 'outside');
    assert.equal(readFileSync(join(outside, '.vite/keep.txt'), 'utf8'), 'outside');
    assert.ok(!existsSync(join(fixture, 'build/obj')), 'Linked ancestor stopped independent cleanup');
    console.log('Linux clean regression checks passed.');
} finally {
    rmSync(testRoot, { recursive: true, force: true });
}
