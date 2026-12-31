use crate::store::Store;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

pub struct AppState {
    pub store: Mutex<Store>,
    pub quitting: AtomicBool,
    pub pending_manager_tab: Mutex<Option<String>>,
    pub focus_on_ready: Mutex<Option<String>>,
    pub hotkey_errors: Mutex<Vec<String>>,
}

impl AppState {
    pub fn new(store: Store) -> Self {
        Self {
            store: Mutex::new(store),
            quitting: AtomicBool::new(false),
            pending_manager_tab: Mutex::new(None),
            focus_on_ready: Mutex::new(None),
            hotkey_errors: Mutex::new(Vec::new()),
        }
    }
}
