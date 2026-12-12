use super::{Repo, line, runner::args};
use anyhow::{Context, Result, ensure};
use git_protocol::{Branch, BranchAction, BranchActionParams, BranchList, Remote};
use std::collections::BTreeMap;
use tokio_util::sync::CancellationToken;

impl Repo {
    pub async fn branch_action(
        &self,
        params: &BranchActionParams,
        cancel: &CancellationToken,
    ) -> Result<bool> {
        let name = match &params.action {
            BranchAction::Create { name, .. }
            | BranchAction::Switch { name, .. }
            | BranchAction::Delete { name, .. } => name,
        };
        // Validate a literal name, never Git's previous-checkout shorthand or an option.
        ensure!(
            !name.is_empty()
                && !name.starts_with('-')
                && name != "HEAD"
                && !name.contains("@{")
                && !name.contains('\0'),
            "Enter a literal branch name (not HEAD, an option, or checkout shorthand)"
        );
        self.runner
            .run(
                &self.root,
                &args(&["check-ref-format", "--branch", name]),
                cancel,
            )
            .await?;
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
                "Repository operation in progress ({marker}); finish or abort it with Git before changing branches"
            );
        }
        let status = self.status(cancel).await?;
        ensure!(
            status.head == params.expected_head && status.branch == params.expected_branch,
            "HEAD or branch changed; review refreshed branches before retrying"
        );
        ensure!(
            status.entries.iter().all(|entry| entry.kind != "conflict"),
            "Resolve all conflicts before changing branches"
        );
        let command = match &params.action {
            BranchAction::Create {
                name,
                start_oid,
                tracking_ref,
                checkout,
            } => {
                let oid = self.resolve_commit(start_oid, cancel).await?;
                let start = if let Some(reference) = tracking_ref {
                    ensure!(
                        reference.starts_with("refs/remotes/") && !reference.contains('\0'),
                        "Tracking source must be a remote branch"
                    );
                    let branches = self.branches(cancel).await?;
                    ensure!(
                        branches
                            .branches
                            .iter()
                            .any(|b| b.is_remote && b.ref_name == *reference && b.oid == oid),
                        "Remote branch changed or disappeared; review refreshed branches before retrying"
                    );
                    reference.as_str()
                } else {
                    &oid
                };
                let tracking = if tracking_ref.is_some() {
                    "--track=direct"
                } else {
                    "--no-track"
                };
                if *checkout {
                    args(&[
                        "switch",
                        "--no-guess",
                        "--no-overwrite-ignore",
                        tracking,
                        "-c",
                        name,
                        start,
                    ])
                } else {
                    args(&["branch", tracking, "--", name, start])
                }
            }
            BranchAction::Switch { name, expected_oid }
            | BranchAction::Delete {
                name, expected_oid, ..
            } => {
                let reference = format!("refs/heads/{name}");
                let oid = self
                    .runner
                    .run(
                        &self.root,
                        &args(&["show-ref", "--verify", "--hash", &reference]),
                        cancel,
                    )
                    .await?;
                ensure!(
                    line(&oid)? == expected_oid,
                    "Branch changed; review refreshed branches before retrying"
                );
                match &params.action {
                    BranchAction::Switch { .. } => {
                        args(&["switch", "--no-guess", "--no-overwrite-ignore", name])
                    }
                    BranchAction::Delete { force, .. } => {
                        ensure!(
                            status.branch.as_ref() != Some(name),
                            "Cannot delete the current branch; switch to another branch first"
                        );
                        args(&["branch", if *force { "-D" } else { "-d" }, "--", name])
                    }
                    _ => unreachable!(),
                }
            }
        };
        // No force checkout, automatic stash, merge, or retry. Git protects dirty
        // files and branches checked out in other worktrees, including force delete.
        self.runner.run(&self.root, &command, cancel).await?;
        Ok(true)
    }

    /// Read all branch tips, independently of history pagination. Symbolic remote
    /// aliases (usually origin/HEAD) are not additional branches.
    pub async fn branches(&self, cancel: &CancellationToken) -> Result<BranchList> {
        let bytes = self.runner.run(&self.root, &args(&[
            "for-each-ref", "--sort=refname",
            "--format=%(refname)%00%(objectname)%00%(symref)%00%(upstream:short)%00%(upstream:track,nobracket)",
            "refs/heads", "refs/remotes",
        ]), cancel).await?;
        let status = self.status(cancel).await?;
        let mut branches = Vec::new();
        for record in std::str::from_utf8(&bytes)
            .context("Branch names must be valid UTF-8")?
            .lines()
        {
            let fields: Vec<_> = record.split('\0').collect();
            ensure!(fields.len() == 5, "Invalid branch record");
            if !fields[2].is_empty() {
                continue;
            }
            let (name, is_remote) = match fields[0].strip_prefix("refs/heads/") {
                Some(name) => (name, false),
                None => (
                    fields[0]
                        .strip_prefix("refs/remotes/")
                        .context("Invalid branch ref")?,
                    true,
                ),
            };
            branches.push(Branch {
                name: name.into(),
                ref_name: fields[0].into(),
                oid: fields[1].into(),
                is_remote,
                is_current: !is_remote && status.branch.as_deref() == Some(name),
                upstream: (!fields[3].is_empty()).then(|| fields[3].into()),
                tracking: (!fields[4].is_empty()).then(|| fields[4].into()),
            });
        }
        Ok(BranchList {
            branches,
            remotes: self.remotes(cancel).await?,
            head: status.head,
            current_branch: status.branch,
        })
    }

    pub(crate) async fn remotes(&self, cancel: &CancellationToken) -> Result<Vec<Remote>> {
        // NUL framing preserves spaces and newlines in configured URLs. Git
        // exits with 1 when no remote URL is configured, which is normal.
        let output = self
            .runner
            .output(
                &self.root,
                &args(&["config", "--null", "--get-regexp", r"^remote\..*\.url$"]),
                cancel,
                super::runner::OUTPUT_LIMIT,
                false,
                true,
            )
            .await?;
        let mut urls = BTreeMap::new();
        for record in std::str::from_utf8(&output.bytes)
            .context("Remote URLs must be valid UTF-8")?
            .split_terminator('\0')
        {
            let (key, url) = record
                .split_once('\n')
                .context("Invalid remote URL record")?;
            let name = key
                .strip_prefix("remote.")
                .and_then(|key| key.strip_suffix(".url"))
                .context("Invalid remote URL key")?;
            if url.is_empty() {
                urls.remove(name);
            } else {
                // Git fetch uses the first URL; later values are push alternatives.
                urls.entry(name).or_insert(url);
            }
        }
        let mut remotes = Vec::new();
        for (name, _) in urls {
            let url = self
                .runner
                .run(
                    &self.root,
                    &args(&["remote", "get-url", "--", name]),
                    cancel,
                )
                .await?;
            let push = self
                .runner
                .run(
                    &self.root,
                    &args(&["remote", "get-url", "--push", "--all", "--", name]),
                    cancel,
                )
                .await?;
            // Preserve a malformed multi-line URL as one value so actions can reject it.
            let raw_push = self
                .runner
                .output(
                    &self.root,
                    &args(&[
                        "config",
                        "--null",
                        "--get-all",
                        &format!("remote.{name}.pushurl"),
                    ]),
                    cancel,
                    super::runner::OUTPUT_LIMIT,
                    false,
                    true,
                )
                .await?;
            let malformed = raw_push
                .bytes
                .split(|b| *b == 0)
                .any(|value| value.iter().any(|b| *b == b'\n' || *b == b'\r'));
            let push_text = line(&push)?;
            remotes.push(Remote {
                name: name.into(),
                url: line(&url)?.into(),
                push_urls: if malformed {
                    vec![push_text.into()]
                } else {
                    push_text.split('\n').map(Into::into).collect()
                },
            });
        }
        Ok(remotes)
    }
}
