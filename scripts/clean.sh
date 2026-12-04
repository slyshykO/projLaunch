#!/usr/bin/env bash
# Linux counterpart of clean.ps1. Keep artifact and discovery lists in sync.
set -eu
shopt -s nullglob dotglob

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
DRY_RUN=0
if [[ $# -eq 1 && $1 == --dry-run ]]; then
    DRY_RUN=1
elif [[ $# -ne 0 ]]; then
    echo "Usage: ./make.sh clean [--dry-run]" >&2
    exit 1
fi

declare -A artifacts=()
dotnet_outputs=(bin obj TestResults .fable .fable-build fable_modules fable-generated .fake)
node_outputs=(dist dist-ssr .vite .vite-temp node_modules/.vite node_modules/.vite-temp)

add_artifacts() {
    local directory=$1 name
    shift
    for name in "$@"; do
        artifacts["$directory/$name"]=1
    done
}

find_project_artifacts() {
    local directory=$1 entry name
    if [[ ! -r $directory || ! -x $directory ]]; then
        echo "Cannot inspect directory: $directory" >&2
        return 1
    fi
    local entries=("$directory"/*)
    for entry in "${entries[@]}"; do
        [[ -f $entry ]] || continue
        case "${entry##*/}" in
            *.fsproj | *.csproj | *.vbproj) add_artifacts "$directory" "${dotnet_outputs[@]}" ;;
            Cargo.toml) add_artifacts "$directory" target ;;
            package.json) add_artifacts "$directory" "${node_outputs[@]}" ;;
        esac
    done
    for entry in "${entries[@]}"; do
        [[ -d $entry && ! -L $entry ]] || continue
        name=${entry##*/}
        # Skip dependencies, outputs, private data and directory links. Paket
        # source checkouts remain discoverable because build-daisyui builds them.
        case "$name" in
            bin | obj | target | dist | dist-ssr | TestResults | \
            .fable | .fable-build | fable_modules | fable-generated | .fake | .vite | .vite-temp | \
            .git | .hg | .svn | .vs | .idea | node_modules | .paket | .config | \
            .appdata | .codex | .agents | .aws | nupkg) continue ;;
        esac
        find_project_artifacts "$entry"
    done
}

assert_local_path() {
    local path=$1 parent
    if [[ $path != "$ROOT_DIR/"* ]]; then
        echo "Refusing to clean outside the repository: $path" >&2
        return 1
    fi
    # rm does not follow the final symlink, but it would follow linked parents.
    parent=${path%/*}
    while [[ $parent != "$ROOT_DIR" ]]; do
        if [[ -L $parent ]]; then
            echo "Refusing to clean through a directory link: $parent" >&2
            return 1
        fi
        parent=${parent%/*}
    done
}

# Shared/copied outputs and generated Tauri/probe files outside normal trees.
add_artifacts "$ROOT_DIR" bin obj target dist dist-ssr TestResults .fake \
    src-tauri/binaries src-tauri/gen/schemas \
    serde-probe-lib/SerdeJsonCodecs.g.fs \
    paket-files/nupkg paket-files/github.com/slyshykO/Feliz.DaisyUI/publish
find_project_artifacts "$ROOT_DIR"

failures=0
for path in "${!artifacts[@]}"; do
    # Include dangling output symlinks, which -e alone would miss.
    [[ -e $path || -L $path ]] || continue
    if ! assert_local_path "$path"; then
        failures=$((failures + 1))
        continue
    fi
    if [[ $DRY_RUN -eq 1 ]]; then
        printf 'Would clean %s\n' "${path#"$ROOT_DIR/"}"
        continue
    fi
    printf 'Cleaning %s\n' "${path#"$ROOT_DIR/"}"
    # No trailing slash: remove output symlinks themselves, never their targets.
    if ! rm -rf -- "$path"; then
        echo "Could not clean: $path" >&2
        failures=$((failures + 1))
    fi
done

if [[ $failures -gt 0 ]]; then
    echo "Clean failed for $failures path(s). Check permissions and retry." >&2
    exit 1
fi
if [[ $DRY_RUN -eq 1 ]]; then
    echo 'Clean preview completed.'
else
    echo 'Clean completed.'
fi
