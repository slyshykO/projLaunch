module RemoteActions

open System
open Feliz
open state
open GitProtocol

let private button label disabled action =
    Html.button
        [
            prop.type' "button"
            prop.className "btn btn-sm"
            prop.text (label: string)
            prop.disabled disabled
            prop.onClick (fun _ -> action ())
        ]

let private actionLabel =
    function
    | FetchRemote -> "Fetch"
    | SetUpstream _ -> "Set upstream"
    | PushRemote _ -> "Push"
    | PullRemote _ -> "Pull (fast-forward)"

let Toolbar (tab: RepositoryTab) dispatch =
    let ready = canSynchronize tab
    let hasRemote = (remoteChoices tab).Length > 0

    let status =
        tab.workingTree
        |> Option.bind (function
            | Ok status -> Some status
            | _ -> None)

    let hasBranch =
        status
        |> Option.exists (fun status -> status.branch.IsSome && status.head.IsSome)

    let review action =
        dispatch (ReviewRemoteAction(tab.id, action))

    Html.div
        [
            prop.className "flex flex-col gap-2 min-w-0"
            prop.children
                [
                    Html.div
                        [
                            prop.className "flex flex-wrap gap-2"
                            prop.children
                                [
                                    button "Fetch…" (not (ready && hasRemote)) (fun () -> review FetchRemote)
                                    button "Upstream…" (not (ready && hasBranch)) (fun () -> review (SetUpstream None))
                                    button "Push…" (not (ready && hasBranch && hasRemote)) (fun () ->
                                        review (PushRemote("", false)))
                                    button
                                        "Pull…"
                                        (not (ready && hasBranch && hasRemote && canChangeBranch tab))
                                        (fun () -> review (PullRemote ""))
                                ]
                        ]
                    match status with
                    | Some status ->
                        Html.p
                            [
                                prop.className "text-xs text-base-content/70 break-all"
                                prop.text (
                                    (status.branch |> Option.defaultValue "Detached HEAD")
                                    + " · "
                                    + (status.upstream
                                       |> Option.map (fun upstream ->
                                           $"{upstream} · {status.ahead} ahead / {status.behind} behind")
                                       |> Option.defaultValue "No upstream")
                                )
                            ]
                    | None -> ()
                    if ready && not hasRemote then
                        Html.p
                            [
                                prop.className "text-xs text-base-content/60"
                                prop.text "No remote configured. Add a remote with Git, then refresh."
                            ]
                ]
        ]

let Progress (tab: RepositoryTab) dispatch =
    match tab.remoteOperation with
    | None -> Html.none
    | Some operation ->
        let label, error =
            match operation.outcome with
            | Some(Ok result) -> result.message, false
            | Some(Error error) -> error, true
            | None when operation.cancelRequested -> "Cancelling… Waiting for Git to finish.", false
            | None -> operation.progress.stage + "…", false

        let output =
            match operation.outcome with
            | Some(Ok result) -> result.output
            | _ -> operation.progress.output

        Html.div
            [
                prop.className "shrink-0 max-h-56 overflow-auto px-6 py-3 border-b border-base-300 text-sm"
                prop.children
                    [
                        Html.div
                            [
                                prop.className "flex items-start justify-between gap-3"
                                prop.children
                                    [
                                        Html.p
                                            [
                                                prop.role (if error then "alert" else "status")
                                                prop.className (
                                                    "whitespace-pre-wrap break-words min-w-0 "
                                                    + if error then "text-error" else ""
                                                )
                                                prop.text label
                                            ]
                                        if operation.outcome.IsNone then
                                            button "Cancel" operation.cancelRequested (fun () ->
                                                dispatch (CancelRemoteAction(repositoryKey tab.endpoint tab.root)))
                                    ]
                            ]
                        if output <> "" then
                            Html.details
                                [
                                    prop.className "mt-2"
                                    prop.children
                                        [
                                            Html.summary
                                                [ prop.className "cursor-pointer text-xs"; prop.text "Git output" ]
                                            Html.pre
                                                [
                                                    prop.className
                                                        "mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-all text-xs"
                                                    prop.text output
                                                ]
                                        ]
                                ]
                    ]
            ]

[<ReactComponent>]
let Dialog (tab: RepositoryTab) (draft: RemoteDialog) dispatch =
    let modalId = "remote-action-" + tab.id

    React.useEffectOnce (fun () ->
        let modal =
            Browser.Dom.document.getElementById modalId :?> Browser.HTMLDialogElement

        if not modal.``open`` then
            modal.showModal ()

        { new IDisposable with
            member _.Dispose() =
                if modal.``open`` then
                    modal.close ()
        })

    let busy = tab.gitWriteRequestId.IsSome

    let edit action remote =
        dispatch (EditRemoteAction(tab.id, action, remote))

    let title = actionLabel draft.action
    let remotes = remoteChoices tab

    let remoteName =
        draft.remote |> Option.map (fun remote -> remote.name) |> Option.defaultValue ""

    let label name target =
        Html.label
            [
                prop.className "label mt-3"
                prop.htmlFor (modalId + target)
                prop.text (name: string)
            ]

    let branchInput branch action =
        [
            label "Remote branch" "-branch"
            Html.input
                [
                    prop.id (modalId + "-branch")
                    prop.className "input w-full"
                    prop.value (branch: string)
                    prop.disabled busy
                    prop.onChange (fun (value: string) -> edit (action value) draft.remote)
                ]
            if branch <> "" && not (validBranchName branch) then
                Html.p
                    [
                        prop.className "text-error text-sm"
                        prop.role "alert"
                        prop.text "Enter a valid literal branch name."
                    ]
        ]

    let fields =
        [
            label "Remote" "-remote"
            Html.select
                [
                    prop.id (modalId + "-remote")
                    prop.className "select w-full"
                    prop.value remoteName
                    prop.disabled busy
                    prop.onChange (fun (name: string) ->
                        let remote = remotes |> Array.tryFind (fun remote -> remote.name = name)

                        let action =
                            match draft.action with
                            | SetUpstream _ -> SetUpstream None
                            | other -> other

                        edit action remote)
                    prop.children
                        [
                            if remoteName = "" then
                                Html.option [ prop.value ""; prop.text "Select a remote" ]
                            for remote in remotes do
                                Html.option [ prop.value remote.name; prop.text remote.name ]
                        ]
                ]
            match draft.remote with
            | Some remote ->
                let urls, heading =
                    match draft.action with
                    | PushRemote _ -> remote.pushUrls |> Option.defaultValue [| remote.url |], "Push destination"
                    | _ -> [| remote.url |], "Fetch source"

                Html.div
                    [
                        prop.className "my-3 p-3 rounded bg-base-200 text-sm break-all"
                        prop.children
                            [
                                Html.p [ prop.className "font-medium"; prop.text heading ]
                                for url in urls do
                                    Html.p [ prop.text url ]
                                if urls.Length > 1 then
                                    Html.p
                                        [
                                            prop.className "mt-2"
                                            prop.text
                                                "Git will push to every destination listed above. A failure can leave some destinations updated."
                                        ]
                            ]
                    ]
            | None -> ()
            match draft.action with
            | FetchRemote ->
                Html.p
                    [
                        prop.className "text-sm my-3"
                        prop.text
                            "Fetch branches from this remote and refresh history. Your current branch and working files stay in place."
                    ]
            | SetUpstream reference ->
                label "Upstream branch" "-upstream"

                Html.select
                    [
                        prop.id (modalId + "-upstream")
                        prop.className "select w-full"
                        prop.disabled busy
                        prop.value (reference |> Option.defaultValue "")
                        prop.onChange (fun (value: string) ->
                            edit (SetUpstream(if value = "" then None else Some value)) draft.remote)
                        prop.children
                            [
                                Html.option [ prop.value ""; prop.text "No upstream (clear tracking)" ]
                                match tab.branches with
                                | Some branches ->
                                    for branch in branches.branches do
                                        if
                                            branch.isRemote
                                            && branch.refName.StartsWith("refs/remotes/" + remoteName + "/")
                                        then
                                            Html.option [ prop.value branch.refName; prop.text branch.name ]
                                | None -> ()
                            ]
                    ]

                Html.p
                    [
                        prop.className "text-sm my-3"
                        prop.text
                            "Tracking applies to the current local branch. Fetch first if the branch you need is missing."
                    ]
            | PushRemote(branch, tracking) ->
                yield! branchInput branch (fun value -> PushRemote(value, tracking))

                Html.label
                    [
                        prop.className "flex items-center gap-2 my-3"
                        prop.children
                            [
                                Html.input
                                    [
                                        prop.type' "checkbox"
                                        prop.className "checkbox checkbox-sm"
                                        prop.isChecked tracking
                                        prop.disabled busy
                                        prop.onChange (fun value -> edit (PushRemote(branch, value)) draft.remote)
                                    ]
                                Html.span [ prop.text "Set upstream after a successful push" ]
                            ]
                    ]

                Html.p
                    [
                        prop.className "text-sm my-3"
                        prop.text
                            "Push the reviewed commit to this one remote branch, creating it if needed. Non-fast-forward updates will be rejected."
                    ]
            | PullRemote branch ->
                yield! branchInput branch PullRemote

                Html.p
                    [
                        prop.className "text-sm my-3"
                        prop.text
                            "Fetch this branch and fast-forward the current branch. Diverged histories require a separate merge or rebase. Git will stop if local files would be overwritten."
                    ]
            match tab.workingTree with
            | Some(Ok status) when status.entries.Length > 0 ->
                Html.p
                    [
                        prop.className "text-sm text-warning my-3"
                        prop.text
                            "This repository has uncommitted changes. They are not included in a push or automatically stashed for a pull."
                    ]
            | _ -> ()
        ]

    Html.dialog
        [
            prop.id modalId
            prop.className "modal"
            prop.ariaLabelledBy (modalId + "-title")
            prop.onCancel (fun event ->
                event.preventDefault ()
                dispatch (CloseRemoteDialog tab.id))
            prop.children
                [
                    Html.div
                        [
                            prop.className "modal-box w-11/12 max-w-xl"
                            prop.children
                                [
                                    Html.h2
                                        [
                                            prop.id (modalId + "-title")
                                            prop.className "font-bold text-lg"
                                            prop.text title
                                        ]
                                    Html.p
                                        [
                                            prop.className "text-sm mt-2 break-all"
                                            prop.text $"{tab.root} ({endpointLabel tab.endpoint})"
                                        ]
                                    Html.p
                                        [
                                            prop.className "text-xs mt-1 break-all"
                                            prop.text (
                                                (draft.expectedBranch |> Option.defaultValue "Detached HEAD")
                                                + " · "
                                                + (draft.expectedHead |> Option.defaultValue "No commits")
                                            )
                                        ]
                                    Html.form
                                        [
                                            prop.onSubmit (fun event ->
                                                event.preventDefault ()
                                                dispatch (ApplyRemoteAction tab.id))
                                            prop.children
                                                [
                                                    yield! fields
                                                    if busy then
                                                        Progress tab dispatch
                                                    elif not (canApplyRemoteAction tab) then
                                                        Html.p
                                                            [
                                                                prop.role "status"
                                                                prop.className "text-sm text-warning mt-3"
                                                                prop.text
                                                                    "Choose a valid destination. If repository state changed, close this form, refresh, and review again."
                                                            ]
                                                    Html.div
                                                        [
                                                            prop.className "modal-action"
                                                            prop.children
                                                                [
                                                                    button
                                                                        (if busy then "Hide" else "Cancel")
                                                                        false
                                                                        (fun () -> dispatch (CloseRemoteDialog tab.id))
                                                                    Html.button
                                                                        [
                                                                            prop.type' "submit"
                                                                            prop.className "btn btn-primary"
                                                                            prop.disabled (
                                                                                not (canApplyRemoteAction tab)
                                                                            )
                                                                            prop.text title
                                                                        ]
                                                                ]
                                                        ]
                                                ]
                                        ]
                                ]
                        ]
                ]
        ]
