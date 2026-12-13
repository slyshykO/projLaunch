module StashActions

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

let Toolbar (tab: RepositoryTab) dispatch =
    button "Stashes…" false (fun () -> dispatch (OpenStashes tab.id))

let Outcome (tab: RepositoryTab) =
    match tab.stashOutcome with
    | Some result ->
        let text, error =
            match result with
            | Ok message -> message, false
            | Error error -> error, true

        Html.p
            [
                prop.role (if error then "alert" else "status")
                prop.className (
                    "shrink-0 max-h-40 overflow-auto p-3 whitespace-pre-wrap break-words text-sm "
                    + if error then "text-error" else ""
                )
                prop.text text
            ]
    | None -> Html.none

let private Review (tab: RepositoryTab) (review: StashReview) dispatch =
    let busy = tab.gitWriteRequestId.IsSome

    let edit action =
        dispatch (EditStashAction(tab.id, action))

    let title, description, entry =
        match review.action with
        | CreateStash _ ->
            "Create stash", "Save current tracked changes and restore the index and working files to HEAD.", None
        | ApplyStash(entry, _, false) ->
            "Apply stash", "Restore this stash onto the current working tree and keep it in the list.", Some entry
        | ApplyStash(entry, _, true) ->
            "Pop stash",
            "Restore this stash, then drop it only if applying succeeds. Conflicts keep the stash in the list.",
            Some entry
        | DropStash entry ->
            "Drop stash",
            "Remove this stash from the shared stash list. Its saved changes will no longer be available here. This app cannot undo a drop.",
            Some entry

    let check label value change =
        Html.label
            [
                prop.className "flex items-center gap-2 my-3"
                prop.children
                    [
                        Html.input
                            [
                                prop.type' "checkbox"
                                prop.className "checkbox checkbox-sm"
                                prop.disabled busy
                                prop.isChecked value
                                prop.onChange (change: bool -> unit)
                            ]
                        Html.span [ prop.text (label: string) ]
                    ]
            ]

    Html.form
        [
            prop.className "p-4 border border-base-300 rounded-lg my-3"
            prop.onSubmit (fun event ->
                event.preventDefault ()
                dispatch (ApplyStashAction tab.id))
            prop.children
                [
                    Html.h3 [ prop.className "font-bold text-lg"; prop.text title ]
                    Html.p [ prop.className "text-sm my-2"; prop.text description ]
                    match entry with
                    | Some entry ->
                        Html.p
                            [
                                prop.className "text-sm break-words my-2"
                                prop.text $"stash@{{{entry.index}}}: {entry.message}"
                            ]

                        Html.p [ prop.className "font-mono text-xs break-all"; prop.text entry.oid ]
                    | None -> ()
                    Html.p
                        [
                            prop.className "text-xs my-2 break-all"
                            prop.text (
                                "Current: "
                                + (review.expectedBranch |> Option.defaultValue "detached HEAD")
                                + " · "
                                + (review.expectedHead |> Option.defaultValue "no commits")
                            )
                        ]
                    match review.action with
                    | CreateStash(message, untracked) ->
                        Html.label
                            [
                                prop.className "label"
                                prop.htmlFor ("stash-message-" + tab.id)
                                prop.text "Message (optional)"
                            ]

                        Html.input
                            [
                                prop.id ("stash-message-" + tab.id)
                                prop.className "input w-full"
                                prop.value message
                                prop.disabled busy
                                prop.onChange (fun (value: string) -> edit (CreateStash(value, untracked)))
                            ]

                        check "Include untracked files" untracked (fun value -> edit (CreateStash(message, value)))

                        Html.p
                            [
                                prop.className "text-sm text-base-content/70"
                                prop.text
                                    "Ignored files are excluded. Handle submodule changes inside the submodule first. Git saves the changes present when the operation runs."
                            ]
                    | ApplyStash(entry, restoreIndex, pop) ->
                        check "Restore staged changes to the index" restoreIndex (fun value ->
                            edit (ApplyStash(entry, value, pop)))

                        Html.p
                            [
                                prop.className "text-sm text-base-content/70"
                                prop.text
                                    "Existing compatible changes are kept. Git may stop with conflicts; inspect the working tree before trying again."
                            ]
                    | DropStash _ -> ()
                    if not busy && not (canApplyStashAction tab) then
                        Html.p
                            [
                                prop.role "status"
                                prop.className "text-warning text-sm my-3"
                                prop.text
                                    "Review requires a current stash list. Create/apply also need a first commit, no conflicts or submodule changes; creation needs changes to save. Refresh and review again if repository state changed."
                            ]
                    Html.div
                        [
                            prop.className "flex justify-end gap-2 mt-4"
                            prop.children
                                [
                                    button "Back" busy (fun () -> dispatch (CloseStashReview tab.id))
                                    Html.button
                                        [
                                            prop.type' "submit"
                                            prop.className (
                                                if
                                                    (match review.action with
                                                     | DropStash _ -> true
                                                     | _ -> false)
                                                then
                                                    "btn btn-error"
                                                else
                                                    "btn btn-primary"
                                            )
                                            prop.text title
                                            prop.disabled (not (canApplyStashAction tab))
                                        ]
                                ]
                        ]
                ]
        ]

let private Preview (tab: RepositoryTab) (browser: StashBrowser) dispatch =
    let busy = tab.gitWriteRequestId.IsSome

    Html.div
        [
            prop.className "min-w-0 flex flex-col gap-3"
            prop.children
                [
                    match browser.selected with
                    | None ->
                        Html.p
                            [
                                prop.className "text-sm text-base-content/60"
                                prop.text "Select a stash to inspect its saved files."
                            ]
                    | Some entry ->
                        Html.h3 [ prop.className "font-semibold break-words"; prop.text entry.message ]

                        Html.p
                            [
                                prop.className "text-xs break-all text-base-content/60"
                                prop.text $"{entry.createdAt} · {entry.oid}"
                            ]

                        Html.div
                            [
                                prop.className "flex flex-wrap gap-2"
                                prop.children
                                    [
                                        button "Apply…" (not (canReviewStash tab)) (fun () ->
                                            dispatch (ReviewStashAction(tab.id, ApplyStash(entry, true, false))))
                                        button "Pop…" (not (canReviewStash tab)) (fun () ->
                                            dispatch (ReviewStashAction(tab.id, ApplyStash(entry, true, true))))
                                        button "Drop…" (not (canReviewStash tab)) (fun () ->
                                            dispatch (ReviewStashAction(tab.id, DropStash entry)))
                                    ]
                            ]

                        if browser.filesRequestId.IsSome then
                            Html.p [ prop.role "status"; prop.text "Loading saved files…" ]

                        match browser.filesError with
                        | Some error ->
                            Html.p [ prop.role "alert"; prop.className "text-error text-sm"; prop.text error ]
                            button "Retry files" busy (fun () -> dispatch (SelectStash(tab.id, entry)))
                        | None -> ()

                        for label, target, files in browser.groups do
                            Html.div
                                [
                                    prop.children
                                        [
                                            Html.h4
                                                [
                                                    prop.className "text-sm font-semibold mb-1"
                                                    prop.text $"{label} ({files.Length})"
                                                ]
                                            if files.Length = 0 then
                                                Html.p
                                                    [
                                                        prop.className "text-xs text-base-content/60"
                                                        prop.text "No saved changes in this group."
                                                    ]
                                            for file in files do
                                                Html.button
                                                    [
                                                        prop.type' "button"
                                                        prop.className
                                                            "block w-full text-left text-sm px-2 py-1 hover:bg-base-200 rounded break-all"
                                                        prop.disabled busy
                                                        prop.text $"{file.status}  {file.path}"
                                                        prop.onClick (fun _ ->
                                                            dispatch (SelectStashFile(tab.id, target, file)))
                                                    ]
                                        ]
                                ]

                        match browser.diff with
                        | Some diff ->
                            Html.div
                                [
                                    prop.className "border border-base-300 rounded min-w-0"
                                    prop.children
                                        [
                                            Html.h4
                                                [
                                                    prop.className
                                                        "px-3 py-2 font-semibold text-sm break-all border-b border-base-300"
                                                    prop.text diff.file.path
                                                ]
                                            if diff.requestId.IsSome then
                                                Html.p
                                                    [
                                                        prop.role "status"
                                                        prop.className "p-3"
                                                        prop.text "Loading diff…"
                                                    ]
                                            match diff.error, diff.patch with
                                            | Some error, _ ->
                                                Html.p
                                                    [
                                                        prop.role "alert"
                                                        prop.className "p-3 text-error text-sm"
                                                        prop.text error
                                                    ]

                                                button "Retry diff" busy (fun () ->
                                                    dispatch (SelectStashFile(tab.id, diff.target, diff.file)))
                                            | None, Some patch ->
                                                if patch.truncated then
                                                    Html.p
                                                        [
                                                            prop.role "status"
                                                            prop.className "p-3 text-warning text-sm"
                                                            prop.text
                                                                "Diff is truncated; only part of the changes is shown."
                                                        ]

                                                if patch.binary then
                                                    Html.p
                                                        [
                                                            prop.role "status"
                                                            prop.className "p-3 text-sm"
                                                            prop.text "Binary file — text diff is not available."
                                                        ]
                                                else
                                                    match patch.text with
                                                    | Some text when text <> "" ->
                                                        Html.div
                                                            [
                                                                prop.className "max-h-80 overflow-auto"
                                                                prop.children [ CommitDiffView.PatchText text ]
                                                            ]
                                                    | _ ->
                                                        Html.p
                                                            [
                                                                prop.className "p-3 text-sm"
                                                                prop.text "No textual changes."
                                                            ]
                                            | _ -> ()
                                        ]
                                ]
                        | None -> ()
                ]
        ]

[<ReactComponent>]
let Dialog (tab: RepositoryTab) (browser: StashBrowser) dispatch =
    let modalId = "stashes-" + tab.id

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

    Html.dialog
        [
            prop.id modalId
            prop.className "modal"
            prop.ariaLabelledBy (modalId + "-title")
            prop.onCancel (fun event ->
                event.preventDefault ()
                dispatch (CloseStashes tab.id))
            prop.children
                [
                    Html.div
                        [
                            prop.className "modal-box w-11/12 max-w-6xl"
                            prop.children
                                [
                                    Html.div
                                        [
                                            prop.className "flex flex-wrap justify-between gap-3 items-center"
                                            prop.children
                                                [
                                                    Html.h2
                                                        [
                                                            prop.id (modalId + "-title")
                                                            prop.className "font-bold text-lg"
                                                            prop.text "Stashes"
                                                        ]
                                                    Html.div
                                                        [
                                                            prop.className "flex gap-2"
                                                            prop.children
                                                                [
                                                                    button
                                                                        "Create stash…"
                                                                        (not (canReviewStash tab))
                                                                        (fun () ->
                                                                            dispatch (
                                                                                ReviewStashAction(
                                                                                    tab.id,
                                                                                    CreateStash("", false)
                                                                                )
                                                                            ))
                                                                    button
                                                                        "Refresh"
                                                                        (busy || browser.requestId.IsSome)
                                                                        (fun () -> dispatch (RefreshStashes tab.id))
                                                                    button "Close" false (fun () ->
                                                                        dispatch (CloseStashes tab.id))
                                                                ]
                                                        ]
                                                ]
                                        ]
                                    Html.p
                                        [
                                            prop.className "text-sm my-2 break-all"
                                            prop.text $"{tab.root} ({endpointLabel tab.endpoint})"
                                        ]
                                    Html.p
                                        [
                                            prop.className "text-xs text-base-content/60 mb-3"
                                            prop.text
                                                "Stashes are shared by this repository’s worktrees. Tracked changes include the saved index; untracked files are shown separately."
                                        ]
                                    Outcome tab
                                    if busy then
                                        Html.p
                                            [
                                                prop.role "status"
                                                prop.className "text-sm my-3"
                                                prop.text
                                                    "Git operation in progress. Closing this view lets it continue."
                                            ]
                                    if browser.requestId.IsSome then
                                        Html.p
                                            [
                                                prop.role "status"
                                                prop.className "text-sm my-2"
                                                prop.text "Loading stashes…"
                                            ]
                                    match browser.error with
                                    | Some error ->
                                        Html.p
                                            [
                                                prop.role "alert"
                                                prop.className "text-error text-sm my-3 whitespace-pre-wrap"
                                                prop.text error
                                            ]
                                    | None -> ()
                                    match browser.review with
                                    | Some review -> Review tab review dispatch
                                    | None ->
                                        Html.div
                                            [
                                                prop.className "grid grid-cols-1 md:grid-cols-3 gap-5 mt-4"
                                                prop.children
                                                    [
                                                        Html.div
                                                            [
                                                                prop.className "min-w-0 max-h-96 overflow-auto"
                                                                prop.children
                                                                    [
                                                                        if
                                                                            browser.hasLoaded
                                                                            && browser.entries.Length = 0
                                                                        then
                                                                            Html.p
                                                                                [
                                                                                    prop.className "text-sm"
                                                                                    prop.text "No stashes yet."
                                                                                ]
                                                                        for entry in browser.entries do
                                                                            Html.button
                                                                                [
                                                                                    prop.type' "button"
                                                                                    prop.className (
                                                                                        "block w-full text-left p-3 mb-2 border border-base-300 rounded "
                                                                                        + if
                                                                                              browser.selected
                                                                                              |> Option.exists
                                                                                                  (fun selected ->
                                                                                                      selected.oid =
                                                                                                          entry.oid
                                                                                                      && selected.index =
                                                                                                          entry.index)
                                                                                          then
                                                                                              "bg-base-200"
                                                                                          else
                                                                                              ""
                                                                                    )
                                                                                    prop.disabled busy
                                                                                    prop.onClick (fun _ ->
                                                                                        dispatch (
                                                                                            SelectStash(tab.id, entry)
                                                                                        ))
                                                                                    prop.children
                                                                                        [
                                                                                            Html.p
                                                                                                [
                                                                                                    prop.className
                                                                                                        "font-semibold text-sm"
                                                                                                    prop.text
                                                                                                        $"stash@{{{entry.index}}}"
                                                                                                ]
                                                                                            Html.p
                                                                                                [
                                                                                                    prop.className
                                                                                                        "text-sm break-words"
                                                                                                    prop.text
                                                                                                        entry.message
                                                                                                ]
                                                                                            Html.p
                                                                                                [
                                                                                                    prop.className
                                                                                                        "text-xs text-base-content/60 mt-1"
                                                                                                    prop.text
                                                                                                        entry.createdAt
                                                                                                ]
                                                                                        ]
                                                                                ]
                                                                    ]
                                                            ]
                                                        Html.div
                                                            [
                                                                prop.className "md:col-span-2 min-w-0"
                                                                prop.children [ Preview tab browser dispatch ]
                                                            ]
                                                    ]
                                            ]
                                ]
                        ]
                ]
        ]
