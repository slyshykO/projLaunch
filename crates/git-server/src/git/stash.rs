use super::{Repo, runner::args};
use anyhow::{Context, Result, ensure};
use git_protocol::{StashAction, StashActionParams, StashActionResult, StashEntry};
use tokio_util::sync::CancellationToken;

impl Repo {
    pub async fn stashes(&self, cancel: &CancellationToken) -> Result<Vec<StashEntry>> {
        let bytes = self
            .runner
            .run(
                &self.root,
                &args(&[
                    "-c",
                    "log.showSignature=false",
                    "stash",
                    "list",
                    "-z",
                    "--format=%H%x00%P%x00%gs%x00%cI",
                ]),
                cancel,
            )
            .await?;
        let fields: Vec<_> = std::str::from_utf8(&bytes)
            .context("Stash descriptions must be UTF-8")?
            .split_terminator('\0')
            .collect();
        ensure!(fields.len().is_multiple_of(4), "Invalid stash list record");
        fields
            .as_chunks::<4>()
            .0
            .iter()
            .enumerate()
            .map(|(index, fields)| {
                let parents: Vec<String> = fields[1].split_whitespace().map(Into::into).collect();
                ensure!(
                    (2..=3).contains(&parents.len()),
                    "Invalid stash commit; inspect refs/stash using Git"
                );
                Ok(StashEntry {
                    index,
                    oid: fields[0].into(),
                    parents,
                    message: fields[2].into(),
                    created_at: fields[3].into(),
                })
            })
            .collect()
    }

    async fn reviewed_stashes(
        &self,
        params: &StashActionParams,
        cancel: &CancellationToken,
    ) -> Result<Vec<StashEntry>> {
        let stashes = self.stashes(cancel).await?;
        ensure!(
            stashes
                .iter()
                .map(|entry| &entry.oid)
                .eq(params.expected_stashes.iter()),
            "Stash list changed; refresh and review again"
        );
        Ok(stashes)
    }

    pub async fn stash_action(
        &self,
        params: &StashActionParams,
        cancel: &CancellationToken,
    ) -> Result<StashActionResult> {
        let stashes = self.reviewed_stashes(params, cancel).await?;
        if !matches!(params.action, StashAction::Drop { .. }) {
            let status = self.status(cancel).await?;
            ensure!(
                status.head == params.expected_head && status.branch == params.expected_branch,
                "HEAD or branch changed; refresh and review again"
            );
            ensure!(
                status.head.is_some(),
                "Create a first commit before using stash"
            );
            ensure!(
                status.entries.iter().all(|entry| entry.kind != "conflict"),
                "Resolve conflicts before creating or applying a stash"
            );
            ensure!(
                status
                    .entries
                    .iter()
                    .all(|entry| !entry.submodule.starts_with('S')),
                "Submodule changes are not stashed here; handle them inside the submodule first"
            );
            for marker in [
                "MERGE_HEAD",
                "CHERRY_PICK_HEAD",
                "REVERT_HEAD",
                "rebase-merge",
                "rebase-apply",
                "sequencer",
                "BISECT_LOG",
            ] {
                ensure!(
                    !std::path::Path::new(&self.info.git_dir)
                        .join(marker)
                        .try_exists()?,
                    "Repository operation in progress ({marker}); finish or abort it before using stash"
                );
            }
        }
        let entry = match &params.action {
            StashAction::Apply { index, oid, .. } | StashAction::Drop { index, oid } => {
                let entry = stashes
                    .get(*index)
                    .context("Stash disappeared; refresh the list")?;
                ensure!(entry.oid == *oid, "Stash changed; refresh and review again");
                self.resolve_commit(oid, cancel).await?;
                Some(entry)
            }
            _ => None,
        };
        let message = match &params.action {
            StashAction::Create {
                message,
                include_untracked,
            } => {
                ensure!(
                    message.len() <= 65536 && !message.contains('\0'),
                    "Stash message must contain at most 65536 UTF-8 bytes and no NUL"
                );
                let mut command = args(&[
                    // Stash constructs its own pathspecs when cleaning saved
                    // untracked paths. Inheriting literal mode can leave quoted
                    // names behind. No user pathspec is accepted by this action.
                    "--no-literal-pathspecs",
                    "-c",
                    "submodule.recurse=false",
                    "stash",
                    "push",
                    "--no-keep-index",
                    if *include_untracked {
                        "--include-untracked"
                    } else {
                        "--no-include-untracked"
                    },
                ]);
                if !message.trim().is_empty() {
                    command.extend(args(&["--message", message]));
                }
                command.push("--".into());
                self.runner.run(&self.root, &command, cancel).await.context("Stash creation did not complete successfully; inspect the stash list and working changes before retrying")?;
                let current = self.stashes(cancel).await?;
                if current.first().map(|s| &s.oid) == stashes.first().map(|s| &s.oid) {
                    "No stashable changes"
                } else {
                    "Stash created"
                }
            }
            StashAction::Apply {
                restore_index, pop, ..
            } => {
                let entry = entry.unwrap();
                let mut command = args(&["-c", "submodule.recurse=false", "stash", "apply"]);
                if *restore_index {
                    command.push("--index".into());
                }
                command.extend(args(&["--", &entry.oid]));
                self.runner.run(&self.root, &command, cancel).await.context("Stash apply did not complete successfully. The app did not drop the stash; inspect working changes and resolve any conflicts with Git before retrying")?;
                if *pop {
                    // Apply an immutable OID, never a selector that can move during the operation.
                    self.reviewed_stashes(params, cancel).await.context("Stash applied, but the list changed; it was not dropped. Refresh and drop it separately")?;
                    self.runner.run(&self.root, &args(&["stash", "drop", &format!("stash@{{{}}}", entry.index)]), cancel).await.context("Stash applied, but could not be dropped. Refresh and drop it separately")?;
                    "Stash applied and dropped"
                } else {
                    "Stash applied and kept"
                }
            }
            StashAction::Drop { .. } => {
                self.runner
                    .run(
                        &self.root,
                        &args(&[
                            "stash",
                            "drop",
                            &format!("stash@{{{}}}", entry.unwrap().index),
                        ]),
                        cancel,
                    )
                    .await?;
                "Stash dropped"
            }
        };
        Ok(StashActionResult {
            message: message.into(),
        })
    }
}
