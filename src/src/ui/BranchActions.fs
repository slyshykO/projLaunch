module BranchActions

open System
open Feliz
open state
open GitProtocol

let private shortOid (oid: string) = oid.Substring(0, min 8 oid.Length)

let private button (label: string) disabled action =
    Html.button
        [
            prop.type' "button"
            prop.className "btn btn-xs"
            prop.text label
            prop.disabled disabled
            prop.onClick (fun _ -> action ())
        ]

let Toolbar (tab: RepositoryTab) dispatch =
    let head = tab.branches |> Option.bind (fun data -> data.head)

    Html.div
        [
            prop.className "branch-actions-toolbar"
            prop.children
                [
                    button "New branch" (not (canChangeBranch tab) || head.IsNone) (fun () ->
                        dispatch (ReviewBranchAction(tab.id, CreateBranch("", head.Value, None, true))))
                    match tab.selection |> Option.bind (fun selection -> selection.commit) with
                    | Some commit ->
                        button "From selected commit" (not (canChangeBranch tab)) (fun () ->
                            dispatch (ReviewBranchAction(tab.id, CreateBranch("", commit.oid, None, false))))
                    | None -> ()
                ]
        ]

let RowActions (tab: RepositoryTab) (branch: Branch) dispatch =
    let review action =
        dispatch (ReviewBranchAction(tab.id, action))

    let disabled = not (canChangeBranch tab)

    Html.details
        [
            prop.className "branch-actions-menu"
            prop.children
                [
                    Html.summary
                        [
                            prop.className "branch-icon-button"
                            prop.ariaLabel $"Actions for branch {branch.name}"
                            prop.title $"Actions for {branch.name}"
                            prop.children [ Icons.chevronDown 14 ]
                        ]
                    Html.div
                        [
                            prop.className "branch-actions-options"
                            prop.children
                                [
                                    if branch.isRemote then
                                        let name = branch.name.Substring(branch.name.IndexOf('/') + 1)

                                        button "Create tracking branch…" disabled (fun () ->
                                            review (CreateBranch(name, branch.oid, Some branch.refName, true)))
                                    else
                                        button "Switch…" (disabled || branch.isCurrent) (fun () ->
                                            review (SwitchBranch(branch.name, branch.oid)))

                                        button "Create branch here…" disabled (fun () ->
                                            review (CreateBranch("", branch.oid, None, false)))

                                        button "Delete…" (disabled || branch.isCurrent) (fun () ->
                                            review (DeleteBranch(branch.name, branch.oid, false)))
                                ]
                        ]
                ]
        ]

let Outcome (tab: RepositoryTab) =
    match tab.branchOutcome with
    | Some(Ok message) ->
        Html.p
            [
                prop.role "status"
                prop.className "branch-operation-result"
                prop.text message
            ]
    | Some(Error error) ->
        Html.p
            [
                prop.role "alert"
                prop.className "branch-operation-result text-error whitespace-pre-wrap"
                prop.text error
            ]
    | None when tab.gitWriteRequestId.IsSome ->
        Html.p
            [
                prop.role "status"
                prop.className "branch-operation-result"
                prop.text "Git operation in progress…"
            ]
    | None -> Html.none

[<ReactComponent>]
let Dialog (tab: RepositoryTab) (draft: BranchDialog) dispatch =
    let modalId = "branch-action-" + tab.id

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

    let edit action =
        dispatch (EditBranchAction(tab.id, action))

    let title, submit =
        match draft.action with
        | CreateBranch _ -> "Create local branch", "Create branch"
        | SwitchBranch _ -> "Switch branch", "Switch branch"
        | DeleteBranch _ -> "Delete local branch", "Delete branch"

    let checkbox (label: string) value (onChange: bool -> unit) =
        Html.label
            [
                prop.className "flex items-center gap-2 my-3"
                prop.children
                    [
                        Html.input
                            [
                                prop.type' "checkbox"
                                prop.className "checkbox checkbox-sm"
                                prop.isChecked value
                                prop.disabled busy
                                prop.onChange onChange
                            ]
                        Html.span [ prop.text label ]
                    ]
            ]

    Html.dialog
        [
            prop.id modalId
            prop.className "modal"
            prop.ariaLabelledBy (modalId + "-title")
            prop.onCancel (fun event ->
                event.preventDefault ()

                if not busy then
                    dispatch (CloseBranchDialog tab.id))
            prop.children
                [
                    Html.div
                        [
                            prop.className "modal-box w-11/12 max-w-lg"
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
                                            prop.className "text-sm my-2 break-all"
                                            prop.text $"Repository: {tab.root} ({endpointLabel tab.endpoint})"
                                        ]
                                    Html.p
                                        [
                                            prop.className "text-sm my-2"
                                            prop.text (
                                                "Current: "
                                                + (draft.expectedBranch |> Option.defaultValue "detached HEAD")
                                                + " · "
                                                + (draft.expectedHead
                                                   |> Option.map shortOid
                                                   |> Option.defaultValue "no commits")
                                            )
                                        ]
                                    Html.form
                                        [
                                            prop.onSubmit (fun event ->
                                                event.preventDefault ()
                                                dispatch (ApplyBranchAction tab.id))
                                            prop.children
                                                [
                                                    match draft.action with
                                                    | CreateBranch(name, oid, tracking, checkout) ->
                                                        Html.label
                                                            [
                                                                prop.htmlFor (modalId + "-name")
                                                                prop.className "label"
                                                                prop.text "Branch name"
                                                            ]

                                                        Html.input
                                                            [
                                                                prop.id (modalId + "-name")
                                                                prop.className "input w-full"
                                                                prop.autoFocus true
                                                                prop.value name
                                                                prop.disabled busy
                                                                prop.onChange (fun value ->
                                                                    edit (CreateBranch(value, oid, tracking, checkout)))
                                                            ]

                                                        if name <> "" && not (validBranchName name) then
                                                            Html.p
                                                                [
                                                                    prop.role "alert"
                                                                    prop.className "text-error text-sm"
                                                                    prop.text
                                                                        "Enter a valid literal Git branch name, without spaces or revision syntax."
                                                                ]

                                                        if
                                                            tab.branches
                                                            |> Option.exists (fun data ->
                                                                data.branches
                                                                |> Array.exists (fun b ->
                                                                    not b.isRemote && b.name = name))
                                                        then
                                                            Html.p
                                                                [
                                                                    prop.role "alert"
                                                                    prop.className "text-error text-sm"
                                                                    prop.text
                                                                        "A local branch with this name already exists. Choose another name."
                                                                ]

                                                        Html.p
                                                            [
                                                                prop.className "text-sm my-2 break-all"
                                                                prop.text ("Starting commit: " + oid)
                                                            ]

                                                        match tracking with
                                                        | Some reference ->
                                                            Html.p
                                                                [
                                                                    prop.className "text-sm my-2 break-all"
                                                                    prop.text ("Upstream: " + reference)
                                                                ]
                                                        | None -> ()

                                                        checkbox "Switch to the new branch" checkout (fun value ->
                                                            edit (CreateBranch(name, oid, tracking, value)))
                                                    | SwitchBranch(name, oid) ->
                                                        Html.p
                                                            [
                                                                prop.className "my-3 break-all"
                                                                prop.text
                                                                    $"Switch to {name} at {shortOid oid}. The index and working files will be updated."
                                                            ]
                                                    | DeleteBranch(name, oid, force) ->
                                                        Html.p
                                                            [
                                                                prop.className "my-3 break-all"
                                                                prop.text
                                                                    $"Delete {name} at {shortOid oid} from this repository. The remote branch is unchanged."
                                                            ]

                                                        Html.p
                                                            [
                                                                prop.className "text-sm"
                                                                prop.text
                                                                    "Safe deletion requires the branch to be merged into its upstream, or HEAD when no upstream is configured. A branch in use by any worktree cannot be deleted."
                                                            ]

                                                        checkbox
                                                            "Force delete this branch, even if it is unmerged"
                                                            force
                                                            (fun value -> edit (DeleteBranch(name, oid, value)))

                                                        if force then
                                                            Html.p
                                                                [
                                                                    prop.role "alert"
                                                                    prop.className "text-warning text-sm"
                                                                    prop.text
                                                                        "Commits unique to this branch may become unreachable. Confirm only if you no longer need this branch."
                                                                ]
                                                    match draft.action with
                                                    | SwitchBranch _
                                                    | CreateBranch(_, _, _, true) ->
                                                        Html.p
                                                            [
                                                                prop.className "text-sm my-3"
                                                                prop.text
                                                                    "Local changes are carried over when compatible. Git refuses changes that would overwrite tracked, untracked, or ignored files. Resolve conflicts or commit/stash your work before retrying; this action does not discard or stash files."
                                                            ]

                                                        match tab.workingTree with
                                                        | Some(Ok status) when status.entries.Length > 0 ->
                                                            Html.p
                                                                [
                                                                    prop.className "text-warning text-sm"
                                                                    prop.text
                                                                        $"Uncommitted paths in this worktree: {status.entries.Length}."
                                                                ]
                                                        | _ -> ()
                                                    | _ -> ()
                                                    Outcome tab
                                                    if not busy && not (canChangeBranch tab) then
                                                        Html.p
                                                            [
                                                                prop.className "text-sm my-2"
                                                                prop.text
                                                                    "Wait for refreshed repository data and resolve conflicts before changing branches."
                                                            ]
                                                    match tab.workingTree with
                                                    | Some(Ok status) when
                                                        status.head <> draft.expectedHead
                                                        || status.branch <> draft.expectedBranch
                                                        ->
                                                        Html.p
                                                            [
                                                                prop.role "alert"
                                                                prop.className "text-warning text-sm"
                                                                prop.text
                                                                    "HEAD changed. Cancel and reopen this action to review the new destination."
                                                            ]
                                                    | _ -> ()
                                                    if not (branchActionTargetIsCurrent tab draft.action) then
                                                        Html.p
                                                            [
                                                                prop.role "alert"
                                                                prop.className "text-warning text-sm"
                                                                prop.text
                                                                    "The selected branch changed, disappeared, or is now current. Cancel and reopen this action to review it."
                                                            ]
                                                    Html.div
                                                        [
                                                            prop.className "modal-action"
                                                            prop.children
                                                                [
                                                                    button "Cancel" busy (fun () ->
                                                                        dispatch (CloseBranchDialog tab.id))
                                                                    Html.button
                                                                        [
                                                                            prop.type' "submit"
                                                                            prop.className "btn btn-primary btn-sm"
                                                                            prop.disabled (
                                                                                not (canApplyBranchAction tab)
                                                                            )
                                                                            prop.ariaBusy busy
                                                                            prop.text (
                                                                                if busy then
                                                                                    "Changing branch…"
                                                                                else
                                                                                    submit
                                                                            )
                                                                        ]
                                                                ]
                                                        ]
                                                ]
                                        ]
                                ]
                        ]
                ]
        ]
