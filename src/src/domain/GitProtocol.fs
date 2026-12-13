module GitProtocol

/// Missing endpoint means local execution, including workspace snapshots saved before WSL support.
type Endpoint =
    {
        kind: string
        distribution: string option
        host: string option
        username: string option
    }

let endpointKey (endpoint: Endpoint option) =
    match endpoint with
    | Some value when value.kind = "wsl" -> "wsl:" + (value.distribution |> Option.defaultValue "")
    | Some value when value.kind = "ssh" ->
        let host = value.host |> Option.defaultValue ""
        let username = value.username |> Option.defaultValue ""
        $"ssh:{host.Length}:{host}:{username}"
    | _ -> "local"

let endpointLabel (endpoint: Endpoint option) =
    match endpoint with
    | Some value when value.kind = "wsl" -> "WSL: " + (value.distribution |> Option.defaultValue "")
    | Some value when value.kind = "ssh" ->
        let host = value.host |> Option.defaultValue ""
        let username = value.username |> Option.defaultValue ""
        "SSH: " + (if username = "" then host else username + "@" + host)
    | _ -> "Local"

let repositoryLabel endpoint name =
    match endpoint with
    | Some value when value.kind = "wsl" || value.kind = "ssh" -> name + " [" + endpointLabel endpoint + "]"
    | _ -> name

let repositoryKey endpoint root = endpointKey endpoint + "\n" + root

type ChangeEvent =
    {
        endpoint: Endpoint option
        subscriptionId: string option
        history: bool
        workingTree: bool
        error: string option
    }

type RepositoryStatus =
    {
        root: string
        endpoint: Endpoint option
        name: string
        branch: string option
        dirty: bool option
        error: string option
    }

type ProjectStatus =
    {
        repositories: RepositoryStatus array
        warnings: string array
        unsupported: bool
    }

type Hello =
    {
        serverVersion: string
        protocolVersion: int
        gitVersion: string
        capabilities: string array
    }

type Repository =
    {
        repoId: string
        root: string
        gitDir: string
        commonDir: string
    }

type StatusEntry =
    {
        path: string
        originalPath: string option
        index: string
        worktree: string
        kind: string
        submodule: string
    }

type Status =
    {
        head: string option
        branch: string option
        upstream: string option
        ahead: int
        behind: int
        entries: StatusEntry array
    }

type Branch =
    {
        name: string
        refName: string
        oid: string
        isRemote: bool
        isCurrent: bool
        upstream: string option
        tracking: string option
    }

type Remote =
    {
        name: string
        url: string
        pushUrls: string array option
    }

type RemoteAction =
    | FetchRemote
    | SetUpstream of reference: string option
    | PushRemote of remoteBranch: string * setUpstream: bool
    | PullRemote of remoteBranch: string

type RemoteProgress = { stage: string; output: string }

type RemoteActionResult = { message: string; output: string }

type StashEntry =
    {
        index: int
        oid: string
        parents: string array
        message: string
        createdAt: string
    }

type StashAction =
    | CreateStash of message: string * includeUntracked: bool
    | ApplyStash of entry: StashEntry * restoreIndex: bool * pop: bool
    | DropStash of entry: StashEntry

type StashActionResult = { message: string }

type BranchList =
    {
        branches: Branch array
        remotes: Remote array option
        head: string option
        currentBranch: string option
    }

type BranchAction =
    | CreateBranch of name: string * startOid: string * trackingRef: string option * checkout: bool
    | SwitchBranch of name: string * expectedOid: string
    | DeleteBranch of name: string * expectedOid: string * force: bool

type Commit =
    {
        oid: string
        parents: string array
        authorName: string
        authorEmail: string
        authorDate: string
        commitDate: string
        subject: string
        refs: string array
    }

type LogPage =
    {
        commits: Commit array
        nextCursor: string option
    }

type CommitResult = { oid: string }

type GeneratedCommitMessage = { message: string; scope: string }

type DiffTarget =
    | Unstaged
    | Staged
    | Commit of oid: string * parent: int option
    | Untracked

type DiffFile =
    {
        path: string
        originalPath: string option
        status: string
    }

type Patch =
    {
        path: string
        text: string option
        binary: bool
        truncated: bool
        untracked: bool
    }
