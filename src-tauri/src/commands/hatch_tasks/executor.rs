use std::{
    path::{Path, PathBuf},
    process::{Command, ExitStatus},
    thread,
    time::Duration,
};

#[cfg(test)]
use crate::commands::ai::credentials::ai_get_local_credential_by_ref_from_file;
use crate::commands::ai::credentials::{
    ai_get_local_credential_by_ref, HATCH_PROVIDER_EMAIL_CREDENTIAL_REF,
    HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF,
};

use super::{
    constants::{
        DEFAULT_HATCH_EXECUTOR_COMMAND, HATCH_TASK_CANCEL_FILE_NAME,
        HATCH_TASK_CANCEL_POLL_INTERVAL, HATCH_TASK_PROGRESS_FILE_NAME,
    },
    markers::hatch_task_cancel_requested,
};

pub(super) trait HatchTaskExecutor {
    fn run_generate(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String>;
    fn run_bgremove(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String>;
    fn run_qa(&self, run_dir: &Path) -> Result<(), String>;
    fn run_package(&self, run_dir: &Path, package_output: &Path) -> Result<(), String>;
}

pub(super) struct CommandHatchTaskExecutor {
    command: String,
    allow_insecure_http: bool,
    provider_credentials: HatchProviderCredentials,
    ai_settings_path: Option<PathBuf>,
}

#[derive(Default)]
pub(super) struct HatchProviderCredentials {
    pub(super) email: Option<String>,
    pub(super) password: Option<String>,
}

impl CommandHatchTaskExecutor {
    pub(super) fn from_environment(ai_settings_path: Option<PathBuf>) -> Result<Self, String> {
        Ok(Self {
            command: std::env::var("ZPET_HATCH_COMMAND")
                .ok()
                .filter(|command| !command.trim().is_empty())
                .unwrap_or_else(|| DEFAULT_HATCH_EXECUTOR_COMMAND.to_string()),
            allow_insecure_http: std::env::var("ZPET_HATCH_ALLOW_INSECURE_HTTP")
                .ok()
                .is_some_and(|value| {
                    matches!(value.as_str(), "1" | "true" | "TRUE" | "yes" | "YES")
                }),
            provider_credentials: resolve_hatch_provider_credentials()?,
            ai_settings_path,
        })
    }
}

impl HatchTaskExecutor for CommandHatchTaskExecutor {
    fn run_generate(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String> {
        // Legacy CLI releases do not promise to apply this model/reference/
        // budget contract. Only a versioned provider adapter may execute it.
        if super::read_required_run_json(run_dir, "zpet_request.json")?
            .get("generationPlan")
            .is_some()
        {
            return super::grsai::generate(task_dir, run_dir, self.ai_settings_path.as_deref());
        }
        let mut command = Command::new(&self.command);
        command
            .arg("generate")
            .arg("--run-dir")
            .arg(run_dir)
            .arg("--resume")
            .arg("--cancel-file")
            .arg(task_dir.join(HATCH_TASK_CANCEL_FILE_NAME))
            .arg("--progress-file")
            .arg(task_dir.join(HATCH_TASK_PROGRESS_FILE_NAME));
        if let Some(email) = self.provider_credentials.email.as_deref() {
            command.env("ZPET_API_EMAIL", email);
        }
        if let Some(password) = self.provider_credentials.password.as_deref() {
            command.env("ZPET_API_PASSWORD", password);
        }
        if self.allow_insecure_http {
            command.arg("--allow-insecure-http");
        }

        run_hatch_command(command, Some(task_dir))
    }

    fn run_qa(&self, run_dir: &Path) -> Result<(), String> {
        if super::read_required_run_json(run_dir, "zpet_request.json")?
            .get("generationPlan")
            .is_some()
        {
            return super::grsai::qa(run_dir);
        }
        let mut command = Command::new(&self.command);
        command.arg("qa").arg("--run-dir").arg(run_dir);
        run_hatch_command(command, run_dir.parent())
    }

    fn run_bgremove(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String> {
        if super::read_required_run_json(run_dir, "zpet_request.json")?
            .get("generationPlan")
            .is_some()
        {
            return super::grsai::normalize(task_dir, run_dir);
        }
        let mut command = Command::new(&self.command);
        command
            .arg("bgremove")
            .arg("--run-dir")
            .arg(run_dir)
            .arg("--resume")
            .arg("--cancel-file")
            .arg(task_dir.join(HATCH_TASK_CANCEL_FILE_NAME))
            .arg("--progress-file")
            .arg(task_dir.join(HATCH_TASK_PROGRESS_FILE_NAME));
        run_hatch_command(command, Some(task_dir))
    }

    fn run_package(&self, run_dir: &Path, package_output: &Path) -> Result<(), String> {
        if super::read_required_run_json(run_dir, "zpet_request.json")?
            .get("generationPlan")
            .is_some()
        {
            return super::grsai::package(run_dir, package_output);
        }
        let mut command = Command::new(&self.command);
        command
            .arg("package")
            .arg("--run-dir")
            .arg(run_dir)
            .arg("--output")
            .arg(package_output)
            .arg("--overwrite");
        run_hatch_command(command, run_dir.parent())
    }
}

fn run_hatch_command(mut command: Command, task_dir: Option<&Path>) -> Result<(), String> {
    let mut child = command
        .spawn()
        .map_err(|_| "Hatch task executor could not be started".to_string())?;

    wait_for_hatch_child(&mut child, task_dir, HATCH_TASK_CANCEL_POLL_INTERVAL)
}

pub(super) trait HatchCommandChild {
    fn try_wait(&mut self) -> Result<Option<ExitStatus>, String>;
    fn kill(&mut self) -> Result<(), String>;
    fn wait(&mut self) -> Result<ExitStatus, String>;
}

impl HatchCommandChild for std::process::Child {
    fn try_wait(&mut self) -> Result<Option<ExitStatus>, String> {
        self.try_wait()
            .map_err(|_| "Hatch task executor status could not be read".to_string())
    }

    fn kill(&mut self) -> Result<(), String> {
        self.kill()
            .map_err(|_| "Hatch task executor could not be cancelled".to_string())
    }

    fn wait(&mut self) -> Result<ExitStatus, String> {
        self.wait()
            .map_err(|_| "Hatch task executor status could not be read".to_string())
    }
}

pub(super) fn wait_for_hatch_child(
    child: &mut dyn HatchCommandChild,
    task_dir: Option<&Path>,
    poll_interval: Duration,
) -> Result<(), String> {
    let status = loop {
        match child.try_wait()? {
            Some(status) => break status,
            None => {
                if let Some(task_dir) = task_dir {
                    if hatch_task_cancel_requested(task_dir)? {
                        let _ = child.kill();
                        let _ = child.wait();
                        return Err("Hatch task executor was cancelled".to_string());
                    }
                }
                thread::sleep(poll_interval);
            }
        }
    };

    hatch_command_status_result(status)
}

fn hatch_command_status_result(status: ExitStatus) -> Result<(), String> {
    if status.success() {
        Ok(())
    } else {
        Err("Hatch task executor failed".to_string())
    }
}

fn resolve_hatch_provider_credentials() -> Result<HatchProviderCredentials, String> {
    Ok(HatchProviderCredentials {
        email: ai_get_local_credential_by_ref(HATCH_PROVIDER_EMAIL_CREDENTIAL_REF)?,
        password: ai_get_local_credential_by_ref(HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF)?,
    })
}

#[cfg(test)]
pub(super) fn resolve_hatch_provider_credentials_from_file(
    path: &Path,
) -> Result<HatchProviderCredentials, String> {
    Ok(HatchProviderCredentials {
        email: ai_get_local_credential_by_ref_from_file(path, HATCH_PROVIDER_EMAIL_CREDENTIAL_REF)?,
        password: ai_get_local_credential_by_ref_from_file(
            path,
            HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF,
        )?,
    })
}
