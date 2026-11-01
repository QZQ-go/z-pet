use std::sync::{RwLock, RwLockReadGuard, RwLockWriteGuard};

// Acquire the preferences write lock before this gate. Assistant callers take
// this gate before assistant state locks and release it before external work.
static SUITE_LIFECYCLE_LOCK: RwLock<()> = RwLock::new(());

pub(crate) fn read_guard() -> RwLockReadGuard<'static, ()> {
    SUITE_LIFECYCLE_LOCK
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub(crate) fn write_guard() -> RwLockWriteGuard<'static, ()> {
    SUITE_LIFECYCLE_LOCK
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}
