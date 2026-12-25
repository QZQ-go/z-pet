//! Interruption-safe deletion. The durable intent precedes file removal and
//! prevents repair and new admissions until both databases are reconciled.
use super::*;
use crate::commands::chat_database;

impl HostState {
    pub(super) fn recover_deletions(&mut self) -> Result<(), String> {
        for (suite, id) in self.store.pending_deletions()? {
            self.delete_conversation(&suite, &id)?;
        }
        Ok(())
    }

    pub(super) fn delete_conversation(&mut self, suite: &str, id: &str) -> Result<(), String> {
        let turns = self.store.conversation(suite, id)?;
        let index = self.store.chat_database_path();
        chat_database::hosted::validate_delete(
            index,
            suite,
            id,
            turns.first().and_then(|turn| turn.companion_day.as_deref()),
        )?;
        if let Some(first) = turns.first() {
            self.store.mark_deleting(suite, id)?;
            let directory = self.store.sessions_directory();
            let file = match &first.pi_session_file {
                Some(file) => Some(file.clone()),
                None => pi_history::PiHistory::discover(directory, &first.pi_session_id)?,
            };
            if let Some(file) = file {
                match std::fs::remove_file(directory.join(file)) {
                    Ok(()) => {}
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                    Err(_) => return Err("hosted-delete-pending".into()),
                }
            }
        }
        chat_database::delete_hosted_conversation(index, id, suite)?;
        self.store.delete(suite, id)?;
        self.views.deleted(suite, id);
        Ok(())
    }
}
