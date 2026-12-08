use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;

use super::is_valid_id;

const READY_MARKER: &str = "request.json";

pub(super) fn watch(
    inbox: &Path,
    on_pending: impl Fn() + Send + 'static,
) -> notify::Result<RecommendedWatcher> {
    let inbox = inbox.canonicalize()?;
    let watched = inbox.clone();
    let mut watcher = RecommendedWatcher::new(
        move |result: notify::Result<Event>| {
            // A backend error or overflow is also a reason to reconcile the inbox.
            if result.is_err() || result.is_ok_and(|event| has_ready_change(&watched, &event)) {
                on_pending();
            }
        },
        Config::default().with_follow_symlinks(false),
    )?;
    watcher.watch(&inbox, RecursiveMode::Recursive)?;
    Ok(watcher)
}

fn has_ready_change(inbox: &Path, event: &Event) -> bool {
    if event.need_rescan() {
        return true;
    }
    if event.kind.is_access() || event.kind.is_remove() {
        return false;
    }
    event.paths.iter().any(|path| {
        let Ok(relative) = path.strip_prefix(inbox) else {
            return false;
        };
        let mut components = relative.iter();
        let Some(request_id) = components.next() else {
            // FSEvents can coalesce a subtree update to the watched root.
            return true;
        };
        if !is_valid_id(&request_id.to_string_lossy()) {
            return false;
        }
        match components.next() {
            // The sender can also publish the request directory by renaming it.
            None => path.join(READY_MARKER).is_file(),
            Some(name) => name == READY_MARKER && components.next().is_none() && path.is_file(),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, sync::mpsc, time::Duration};

    #[test]
    fn notices_a_ready_marker_renamed_into_a_new_request_directory() {
        let inbox = tempfile::tempdir().unwrap();
        let (pending, received) = mpsc::channel();
        let _watcher = watch(inbox.path(), move || {
            let _ = pending.send(());
        })
        .unwrap();
        let request = inbox.path().join("request-1");
        fs::create_dir(&request).unwrap();
        let temporary = request.join("request.json.tmp");
        fs::write(&temporary, b"{}").unwrap();
        fs::rename(&temporary, request.join(READY_MARKER)).unwrap();

        received.recv_timeout(Duration::from_secs(5)).unwrap();
    }
}
