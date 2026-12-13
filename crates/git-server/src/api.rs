//! One method registry for stdio and the optional development HTTP/WS adapters.
use crate::{
    git::{
        self, Cursor,
        runner::{GitRunner, args},
    },
    session::Session,
};
use git_protocol::*;
use json_rpc::{Error, JsonRpc};
use std::sync::Arc;

#[derive(Default)]
pub struct GitService {
    pub runner: GitRunner,
}

fn rpc_error(error: anyhow::Error) -> Error {
    let message = format!("{error:#}");
    Error::rpc(
        if error
            .chain()
            .any(|cause| cause.to_string() == "Operation cancelled")
        {
            -32021
        } else {
            -32000
        },
        &message,
    )
}

pub fn git_api(session: Arc<Session>) -> JsonRpc {
    let hello = session.clone();
    let discover = session.clone();
    let open = session.clone();
    let status = session.clone();
    let branches = session.clone();
    let branch_action = session.clone();
    let remote_action = session.clone();
    let remote_progress = session.clone();
    let stashes = session.clone();
    let stash_action = session.clone();
    let log = session.clone();
    let files = session.clone();
    let patch = session.clone();
    let stage = session.clone();
    let unstage = session.clone();
    let commit = session.clone();
    let generate_message = session.clone();
    let subscribe = session.clone();
    let unsubscribe = session.clone();
    JsonRpc::new()
        .add("server.hello", move |_: serde_json::Value| {
            let session = hello.clone();
            async move {
                let bytes = session
                    .service
                    .runner
                    .run(
                        std::path::Path::new("."),
                        &args(&["--version"]),
                        &session.closed,
                    )
                    .await
                    .map_err(rpc_error)?;
                Ok(Hello {
                    server_version: env!("CARGO_PKG_VERSION").into(),
                    protocol_version: PROTOCOL_VERSION,
                    git_version: git::line(&bytes).map_err(rpc_error)?.into(),
                    capabilities: [
                        "project.discover",
                        "repo.open",
                        "repo.subscribe",
                        "repo.unsubscribe",
                        "git.status",
                        "git.branches",
                        "git.branchAction",
                        "git.remoteAction",
                        "git.remoteProgress",
                        "git.stashes",
                        "git.stashAction",
                        "git.log",
                        "git.diffFiles",
                        "git.diff",
                        "git.stage",
                        "git.unstage",
                        "git.commit",
                        "git.generateCommitMessage",
                        "git.cancel",
                    ]
                    .into_iter()
                    .map(Into::into)
                    .collect(),
                })
            }
        })
        .add("project.discover", move |params: OpenParams| {
            let session = discover.clone();
            async move {
                let operation = session.operation(&params.operation_id).map_err(rpc_error)?;
                tokio::select! {
                    _ = operation.cancel.cancelled() => Err(rpc_error(anyhow::anyhow!("Operation cancelled"))),
                    result = tokio::task::spawn_blocking(move || git_discovery::discover(&params.path)) => {
                        result.map_err(|error| rpc_error(error.into()))?.map_err(rpc_error)
                    }
                }
            }
        })
        .add("repo.open", move |params: OpenParams| {
            let session = open.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    let repo = git::open(
                        &params.path,
                        session.service.runner.clone(),
                        &operation.cancel,
                    )
                    .await?;
                    let mut repositories = session.repositories.lock().unwrap();
                    if let Some(existing) = repositories.values().find(|r| r.root == repo.root) {
                        return Ok(existing.info.clone());
                    }
                    anyhow::ensure!(
                        repositories.len() < 128,
                        "Too many open repositories; disconnect to release them"
                    );
                    repositories.insert(repo.info.repo_id.clone(), repo.clone());
                    Ok(repo.info.clone())
                }
                .await
                .map_err(rpc_error)
            }
        })
        .add("git.status", move |params: RepoParams| {
            let session = status.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session
                        .repo(&params.repo_id)?
                        .status(&operation.cancel)
                        .await
                }
                .await
                .map_err(rpc_error)
            }
        })
        .add("git.branches", move |params: RepoParams| {
            let session = branches.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session
                        .repo(&params.repo_id)?
                        .branches(&operation.cancel)
                        .await
                }
                .await
                .map_err(rpc_error)
            }
        })
        .add("git.branchAction", move |params: BranchActionParams| {
            let session = branch_action.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session.repo(&params.repo_id)?.branch_action(&params, &operation.cancel).await
                }.await.map_err(rpc_error)
            }
        })
        .add("git.remoteAction", move |params: RemoteActionParams| {
            let session = remote_action.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session.repo(&params.repo_id)?.remote_action(&params, operation.remote_progress(), &operation.cancel).await
                }.await.map_err(rpc_error)
            }
        })
        .add("git.remoteProgress", move |params: CancelParams| {
            let progress = remote_progress.progress(&params.operation_id);
            async move { Ok(progress) }
        })
        .add("git.stashes", move |params: RepoParams| {
            let session = stashes.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session.repo(&params.repo_id)?.stashes(&operation.cancel).await
                }.await.map_err(rpc_error)
            }
        })
        .add("git.stashAction", move |params: StashActionParams| {
            let session = stash_action.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session.repo(&params.repo_id)?.stash_action(&params, &operation.cancel).await
                }.await.map_err(rpc_error)
            }
        })
        .add("git.log", move |params: LogParams| {
            let session = log.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    let repo = session.repo(&params.repo_id)?;
                    let cursor = match params.cursor {
                        Some(id) => session.cursor(&id, &params.repo_id)?,
                        None => Cursor {
                            history: repo.history(&operation.cancel).await?,
                            offset: 0,
                        },
                    };
                    let (mut page, more) = repo
                        .log(&cursor, params.limit.unwrap_or(100), &operation.cancel)
                        .await?;
                    if more {
                        page.next_cursor = Some(session.save_cursor(Cursor {
                            history: cursor.history,
                            offset: cursor.offset + page.commits.len(),
                        }));
                    }
                    Ok(page)
                }
                .await
                .map_err(rpc_error)
            }
        })
        .add("git.diffFiles", move |params: DiffParams| {
            let session = files.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session
                        .repo(&params.repo_id)?
                        .diff_files(&params.target, &operation.cancel)
                        .await
                }
                .await
                .map_err(rpc_error)
            }
        })
        .add("git.diff", move |params: PatchParams| {
            let session = patch.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session
                        .repo(&params.repo_id)?
                        .patch(&params.target, &params.path, &operation.cancel)
                        .await
                }
                .await
                .map_err(rpc_error)
            }
        })
        .add("git.stage", move |params: IndexPathsParams| {
            let session = stage.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session.repo(&params.repo_id)?.change_index(true, &params.target, &params.paths, &operation.cancel).await
                }.await.map_err(rpc_error)
            }
        })
        .add("git.unstage", move |params: IndexPathsParams| {
            let session = unstage.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session.repo(&params.repo_id)?.change_index(false, &params.target, &params.paths, &operation.cancel).await
                }.await.map_err(rpc_error)
            }
        })
        .add("git.commit", move |params: CommitParams| {
            let session = commit.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    session.repo(&params.repo_id)?.commit(&params, &operation.cancel).await
                }.await.map_err(rpc_error)
            }
        })
        .add("git.generateCommitMessage", move |params: GenerateCommitMessageParams| {
            let session = generate_message.clone();
            async move {
                async {
                    let operation = session.operation(&params.operation_id)?;
                    tokio::time::timeout(std::time::Duration::from_secs(150), session.repo(&params.repo_id)?.generate_commit_message(params.agent, &operation.cancel))
                        .await.map_err(|_| anyhow::anyhow!("Commit message generation timed out"))?
                }.await.map_err(rpc_error)
            }
        })
        .add("repo.subscribe", move |params: SubscribeParams| {
            let session = subscribe.clone();
            async move { session.subscribe(params).await.map_err(rpc_error) }
        })
        .add("repo.unsubscribe", move |params: UnsubscribeParams| {
            let session = unsubscribe.clone();
            async move { Ok(session.unsubscribe(&params.subscription_id).await) }
        })
        .add("git.cancel", move |params: CancelParams| {
            let cancelled = session.cancel(&params.operation_id);
            async move { Ok(cancelled) }
        })
}
