use super::{Repo, line, runner::args};
use anyhow::{Context, Result, ensure};
use git_protocol::{Remote, RemoteAction, RemoteActionParams, RemoteActionResult, RemoteProgress};
use std::sync::{Arc, Mutex};
use tokio_util::sync::CancellationToken;

impl Repo {
    async fn pull_ready(&self, cancel: &CancellationToken) -> Result<()> {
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
                "Repository operation in progress ({marker}); finish or abort it before pulling"
            );
        }
        ensure!(
            self.status(cancel)
                .await?
                .entries
                .iter()
                .all(|e| e.kind != "conflict"),
            "Resolve conflicts before pulling"
        );
        Ok(())
    }

    async fn remote_head(
        &self,
        params: &RemoteActionParams,
        cancel: &CancellationToken,
    ) -> Result<()> {
        let status = self.status(cancel).await?;
        ensure!(
            status.head == params.expected_head && status.branch == params.expected_branch,
            "HEAD or branch changed; refresh and review the operation again"
        );
        ensure!(
            status.head.is_some() && status.branch.is_some(),
            "Select a local branch with a commit first"
        );
        Ok(())
    }

    async fn remote_branch_name(&self, name: &str, cancel: &CancellationToken) -> Result<()> {
        ensure!(
            !name.is_empty()
                && !name.starts_with('-')
                && name != "HEAD"
                && !name.contains("@{")
                && !name.chars().any(char::is_control),
            "Enter a literal branch name"
        );
        self.runner
            .run(
                &self.root,
                &args(&["check-ref-format", &format!("refs/heads/{name}")]),
                cancel,
            )
            .await?;
        Ok(())
    }

    async fn reviewed_remote(
        &self,
        params: &RemoteActionParams,
        cancel: &CancellationToken,
    ) -> Result<Remote> {
        let expected = params
            .remote
            .as_ref()
            .context("Select a configured remote")?;
        let remotes = self.remotes(cancel).await?;
        let remote = remotes
            .iter()
            .find(|r| r.name == expected.name)
            .context("Remote disappeared; refresh and review again")?;
        ensure!(
            remote.url == expected.url && remote.push_urls == expected.push_urls,
            "Remote URLs changed; refresh and review the destination again"
        );
        ensure!(
            !remote.name.starts_with('-')
                && remote.name != "."
                && !remote.name.chars().any(char::is_control),
            "Invalid remote name"
        );
        self.runner
            .run(
                &self.root,
                &args(&[
                    "check-ref-format",
                    &format!("refs/remotes/{}/probe", remote.name),
                ]),
                cancel,
            )
            .await?;
        ensure!(
            remotes.iter().all(|other| other.name == remote.name
                || (!other.name.starts_with(&format!("{}/", remote.name))
                    && !remote.name.starts_with(&format!("{}/", other.name)))),
            "Remote namespaces overlap; rename the remotes before synchronizing"
        );
        ensure!(
            !remote.url.is_empty()
                && !remote.url.chars().any(char::is_control)
                && remote
                    .push_urls
                    .iter()
                    .all(|url| !url.is_empty() && !url.chars().any(char::is_control)),
            "Remote URLs contain unsupported control characters"
        );
        Ok(remote.clone())
    }

    async fn fetch_remote(
        &self,
        remote: &Remote,
        branch: Option<&str>,
        cancel: &CancellationToken,
    ) -> Result<()> {
        let branch = branch.unwrap_or("*");
        // Explicit mappings never apply remote.fetch to local branches or tags.
        let mapping = format!("+refs/heads/{branch}:refs/remotes/{}/{branch}", remote.name);
        self.runner
            .run(
                &self.root,
                &args(&[
                    "-c",
                    "fetch.prune=false",
                    "-c",
                    "fetch.pruneTags=false",
                    "fetch",
                    "--progress",
                    "--no-prune",
                    "--no-prune-tags",
                    "--no-tags",
                    "--no-recurse-submodules",
                    "--no-write-fetch-head",
                    "--no-auto-maintenance",
                    "--refmap=",
                    "--",
                    &remote.name,
                    &mapping,
                ]),
                cancel,
            )
            .await?;
        Ok(())
    }

    pub async fn remote_action(
        &self,
        params: &RemoteActionParams,
        progress: Arc<Mutex<RemoteProgress>>,
        cancel: &CancellationToken,
    ) -> Result<RemoteActionResult> {
        let mut repo = self.clone();
        repo.runner = repo.runner.with_remote_progress(progress.clone());
        let stage = |label: &str| {
            progress.lock().unwrap().stage = label.into();
        };
        if !matches!(params.action, RemoteAction::Fetch) {
            repo.remote_head(params, cancel).await?;
        }
        let remote = if matches!(params.action, RemoteAction::Upstream { reference: None }) {
            None
        } else {
            Some(repo.reviewed_remote(params, cancel).await?)
        };
        let message = match &params.action {
            RemoteAction::Fetch => {
                stage("Fetching branches");
                repo.fetch_remote(remote.as_ref().unwrap(), None, cancel)
                    .await?;
                "Fetch completed".to_string()
            }
            RemoteAction::Upstream { reference } => {
                stage("Updating upstream");
                let branch = params.expected_branch.as_deref().unwrap();
                if let Some(reference) = reference {
                    let prefix = format!("refs/remotes/{}/", remote.as_ref().unwrap().name);
                    ensure!(
                        reference.starts_with(&prefix),
                        "Upstream must belong to the selected remote"
                    );
                    let branches = repo.branches(cancel).await?;
                    ensure!(
                        branches
                            .branches
                            .iter()
                            .any(|b| b.is_remote && b.ref_name == *reference),
                        "Upstream branch disappeared; fetch and review again"
                    );
                    repo.runner
                        .run(
                            &repo.root,
                            &args(&[
                                "branch",
                                &format!("--set-upstream-to={reference}"),
                                "--",
                                branch,
                            ]),
                            cancel,
                        )
                        .await?;
                    "Upstream configured".into()
                } else {
                    // Status may omit a gone/unmapped upstream, but its branch
                    // configuration must still be removable.
                    let configured = repo
                        .runner
                        .output(
                            &repo.root,
                            &args(&["config", "--get-all", &format!("branch.{branch}.merge")]),
                            cancel,
                            65536,
                            false,
                            true,
                        )
                        .await?;
                    if configured.success {
                        repo.runner
                            .run(
                                &repo.root,
                                &args(&["branch", "--unset-upstream", "--", branch]),
                                cancel,
                            )
                            .await?;
                    }
                    "Upstream cleared".into()
                }
            }
            RemoteAction::Push {
                remote_branch,
                set_upstream,
            } => {
                repo.remote_branch_name(remote_branch, cancel).await?;
                let remote = remote.as_ref().unwrap();
                let oid = repo
                    .resolve_commit(params.expected_head.as_deref().unwrap(), cancel)
                    .await?;
                let mapping = format!("{oid}:refs/heads/{remote_branch}");
                stage("Pushing reviewed commit");
                repo.runner.run(&repo.root, &args(&[
                    "-c", &format!("remote.{}.mirror=false", remote.name), "-c", "push.followTags=false", "-c", "push.autoSetupRemote=false",
                    "push", "--porcelain", "--progress", "--no-force", "--no-follow-tags", "--recurse-submodules=no", "--", &remote.name, &mapping,
                ]), cancel).await.context("Push did not complete successfully. Check the destination before retrying; some remote updates may already have completed")?;
                if *set_upstream {
                    stage("Configuring pushed branch upstream");
                    async {
                        repo.remote_head(params, cancel).await?;
                        let reference = format!("refs/remotes/{}/{remote_branch}", remote.name);
                        repo.runner.run(&repo.root, &args(&["branch", &format!("--set-upstream-to={reference}"), "--", params.expected_branch.as_deref().unwrap()]), cancel).await?;
                        Ok::<_, anyhow::Error>(())
                    }.await.context("Push completed, but upstream was not configured; refresh and configure it separately")?;
                }
                format!("Pushed to {}/{}", remote.name, remote_branch)
            }
            RemoteAction::Pull { remote_branch } => {
                repo.remote_branch_name(remote_branch, cancel).await?;
                repo.pull_ready(cancel).await?;
                let remote = remote.as_ref().unwrap();
                stage("Fetching pull source");
                repo.fetch_remote(remote, Some(remote_branch), cancel)
                    .await?;
                repo.remote_head(params, cancel).await?;
                repo.pull_ready(cancel).await?;
                let reference = format!("refs/remotes/{}/{remote_branch}", remote.name);
                let bytes = repo
                    .runner
                    .run(
                        &repo.root,
                        &args(&["rev-parse", "--verify", &format!("{reference}^{{commit}}")]),
                        cancel,
                    )
                    .await?;
                let target = line(&bytes)?;
                let head = params.expected_head.as_deref().unwrap();
                let ancestor = repo
                    .runner
                    .output(
                        &repo.root,
                        &args(&["merge-base", "--is-ancestor", head, target]),
                        cancel,
                        1024,
                        false,
                        true,
                    )
                    .await?;
                if !ancestor.success {
                    let ahead = repo
                        .runner
                        .output(
                            &repo.root,
                            &args(&["merge-base", "--is-ancestor", target, head]),
                            cancel,
                            1024,
                            false,
                            true,
                        )
                        .await?;
                    ensure!(
                        ahead.success,
                        "Branches have diverged. Pull only supports fast-forward updates; merge or rebase with Git, then refresh"
                    );
                    "Already up to date (local branch includes the remote tip)".into()
                } else {
                    stage("Fast-forwarding current branch");
                    repo.runner
                        .run(
                            &repo.root,
                            &args(&[
                                "-c",
                                "merge.autostash=false",
                                "-c",
                                "submodule.recurse=false",
                                "merge",
                                "--ff-only",
                                "--no-autostash",
                                "--no-overwrite-ignore",
                                "--no-edit",
                                "--no-stat",
                                target,
                            ]),
                            cancel,
                        )
                        .await?;
                    "Pull completed (fast-forward only)".into()
                }
            }
        };
        Ok(RemoteActionResult {
            message,
            output: progress.lock().unwrap().output.clone(),
        })
    }
}
