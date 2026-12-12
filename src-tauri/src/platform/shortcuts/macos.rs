use std::cell::RefCell;
use std::collections::HashMap;
use std::ffi::c_void;
use std::mem::size_of;
use std::ptr::null_mut;
use std::sync::{mpsc, Arc};

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};

type CarbonRef = *mut c_void;
type Callback = Arc<dyn Fn() + Send + Sync>;
const HOTKEY_SIGNATURE: u32 = u32::from_be_bytes(*b"ZPet");
const HOTKEY_EXCLUSIVE: u32 = 1;
const HOTKEY_EXISTS: i32 = -9878;
const EVENT_NOT_HANDLED: i32 = -9874;

#[repr(C, packed(2))]
struct EventHotKeyId {
    signature: u32,
    id: u32,
}

#[repr(C, packed(2))]
struct EventType {
    class: u32,
    kind: u32,
}

#[link(name = "Carbon", kind = "framework")]
extern "C" {
    fn GetApplicationEventTarget() -> CarbonRef;
    fn InstallEventHandler(
        target: CarbonRef,
        handler: unsafe extern "C" fn(CarbonRef, CarbonRef, CarbonRef) -> i32,
        type_count: usize,
        event_types: *const EventType,
        user_data: CarbonRef,
        handler_ref: *mut CarbonRef,
    ) -> i32;
    fn GetEventParameter(
        event: CarbonRef,
        param: u32,
        param_type: u32,
        actual_type: *mut u32,
        buffer_size: usize,
        actual_size: *mut usize,
        data: CarbonRef,
    ) -> i32;
    fn RegisterEventHotKey(
        code: u32,
        modifiers: u32,
        id: EventHotKeyId,
        target: CarbonRef,
        options: u32,
        hotkey_ref: *mut CarbonRef,
    ) -> i32;
    fn UnregisterEventHotKey(hotkey_ref: CarbonRef) -> i32;
}

#[derive(Default)]
struct RegistrationTable {
    installed_handler: bool,
    entries: HashMap<u32, (CarbonRef, Callback)>,
}

thread_local! {
    // Carbon event APIs and their callbacks run on the application main thread.
    static REGISTRATIONS: RefCell<RegistrationTable> = RefCell::default();
}

pub(super) fn register(
    app: &AppHandle,
    shortcut: Shortcut,
    callback: impl Fn() + Send + Sync + 'static,
) -> Result<(), String> {
    on_main_thread(app, move || {
        let code = virtual_key_code(shortcut.key).ok_or("invalid-shortcut")?;
        let modifiers = carbon_modifiers(shortcut.mods);
        REGISTRATIONS.with_borrow_mut(|table| {
            if !table.installed_handler {
                install_handler()?;
                table.installed_handler = true;
            }
            let id = shortcut.id();
            let mut registration = null_mut();
            // The exclusive registration determines whether this chord can
            // be used. The symbolic catalog can list chords Carbon accepts.
            let status = unsafe {
                RegisterEventHotKey(
                    code,
                    modifiers,
                    EventHotKeyId {
                        signature: HOTKEY_SIGNATURE,
                        id,
                    },
                    GetApplicationEventTarget(),
                    HOTKEY_EXCLUSIVE,
                    &mut registration,
                )
            };
            match status {
                0 => {
                    table.entries.insert(id, (registration, Arc::new(callback)));
                    Ok(())
                }
                HOTKEY_EXISTS => Err("shortcut-system-conflict".to_owned()),
                _ => Err(format!(
                    "shortcut-registration-failed: Carbon status {status}"
                )),
            }
        })
    })
}

pub(super) fn unregister(app: &AppHandle, shortcut: Shortcut) -> Result<(), String> {
    on_main_thread(app, move || {
        REGISTRATIONS.with_borrow_mut(|table| {
            let id = shortcut.id();
            let Some((registration, _)) = table.entries.get(&id) else {
                return Ok(());
            };
            let status = unsafe { UnregisterEventHotKey(*registration) };
            if status != 0 {
                return Err(format!("Carbon unregister status {status}"));
            }
            table.entries.remove(&id);
            Ok(())
        })
    })
}

fn on_main_thread(
    app: &AppHandle,
    operation: impl FnOnce() -> Result<(), String> + Send + 'static,
) -> Result<(), String> {
    if unsafe { libc::pthread_main_np() } != 0 {
        return operation();
    }
    let (send, receive) = mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = send.send(operation());
    })
    .map_err(|error| format!("shortcut-registration-failed: {error}"))?;
    receive
        .recv()
        .map_err(|error| format!("shortcut-registration-failed: {error}"))?
}

fn install_handler() -> Result<(), String> {
    let pressed = EventType {
        class: u32::from_be_bytes(*b"keyb"),
        kind: 5, // kEventHotKeyPressed
    };
    // The application event target owns the handler for the process lifetime.
    let status = unsafe {
        InstallEventHandler(
            GetApplicationEventTarget(),
            handle_hotkey,
            1,
            &pressed,
            null_mut(),
            null_mut(),
        )
    };
    if status == 0 {
        Ok(())
    } else {
        Err(format!(
            "shortcut-registration-failed: Carbon handler status {status}"
        ))
    }
}

unsafe extern "C" fn handle_hotkey(_: CarbonRef, event: CarbonRef, _: CarbonRef) -> i32 {
    let mut hotkey = EventHotKeyId {
        signature: 0,
        id: 0,
    };
    // Carbon guarantees this signature and payload type for its pressed event.
    let status = unsafe {
        GetEventParameter(
            event,
            u32::from_be_bytes(*b"----"), // kEventParamDirectObject
            u32::from_be_bytes(*b"hkid"), // typeEventHotKeyID
            null_mut(),
            size_of::<EventHotKeyId>(),
            null_mut(),
            (&mut hotkey as *mut EventHotKeyId).cast(),
        )
    };
    if status != 0 || hotkey.signature != HOTKEY_SIGNATURE {
        return EVENT_NOT_HANDLED;
    }
    let id = hotkey.id;
    let callback = REGISTRATIONS.with_borrow(|table| {
        table
            .entries
            .get(&id)
            .map(|(_, callback)| Arc::clone(callback))
    });
    if let Some(callback) = callback {
        callback();
    }
    0
}

fn carbon_modifiers(modifiers: Modifiers) -> u32 {
    let bits = [
        (Modifiers::SUPER, 1 << 8),
        (Modifiers::SHIFT, 1 << 9),
        (Modifiers::ALT, 1 << 11),
        (Modifiers::CONTROL, 1 << 12),
    ];
    bits.into_iter().fold(0, |flags, (modifier, carbon)| {
        if modifiers.contains(modifier) {
            flags | carbon
        } else {
            flags
        }
    })
}

// Virtual key codes from the Carbon Events.h SDK header.
fn virtual_key_code(code: Code) -> Option<u32> {
    Some(match code {
        Code::KeyA => 0x00,
        Code::KeyS => 0x01,
        Code::KeyD => 0x02,
        Code::KeyF => 0x03,
        Code::KeyH => 0x04,
        Code::KeyG => 0x05,
        Code::KeyZ => 0x06,
        Code::KeyX => 0x07,
        Code::KeyC => 0x08,
        Code::KeyV => 0x09,
        Code::KeyB => 0x0b,
        Code::KeyQ => 0x0c,
        Code::KeyW => 0x0d,
        Code::KeyE => 0x0e,
        Code::KeyR => 0x0f,
        Code::KeyY => 0x10,
        Code::KeyT => 0x11,
        Code::Digit1 => 0x12,
        Code::Digit2 => 0x13,
        Code::Digit3 => 0x14,
        Code::Digit4 => 0x15,
        Code::Digit6 => 0x16,
        Code::Digit5 => 0x17,
        Code::Equal => 0x18,
        Code::Digit9 => 0x19,
        Code::Digit7 => 0x1a,
        Code::Minus => 0x1b,
        Code::Digit8 => 0x1c,
        Code::Digit0 => 0x1d,
        Code::BracketRight => 0x1e,
        Code::KeyO => 0x1f,
        Code::KeyU => 0x20,
        Code::BracketLeft => 0x21,
        Code::KeyI => 0x22,
        Code::KeyP => 0x23,
        Code::KeyL => 0x25,
        Code::KeyJ => 0x26,
        Code::Quote => 0x27,
        Code::KeyK => 0x28,
        Code::Semicolon => 0x29,
        Code::Backslash => 0x2a,
        Code::Comma => 0x2b,
        Code::Slash => 0x2c,
        Code::KeyN => 0x2d,
        Code::KeyM => 0x2e,
        Code::Period => 0x2f,
        Code::Backquote => 0x32,
        Code::NumpadDecimal => 0x41,
        Code::NumpadMultiply => 0x43,
        Code::NumpadAdd => 0x45,
        Code::NumLock | Code::NumpadClear => 0x47,
        Code::NumpadDivide => 0x4b,
        Code::NumpadEnter => 0x4c,
        Code::NumpadSubtract => 0x4e,
        Code::NumpadEqual => 0x51,
        Code::Numpad0 => 0x52,
        Code::Numpad1 => 0x53,
        Code::Numpad2 => 0x54,
        Code::Numpad3 => 0x55,
        Code::Numpad4 => 0x56,
        Code::Numpad5 => 0x57,
        Code::Numpad6 => 0x58,
        Code::Numpad7 => 0x59,
        Code::Numpad8 => 0x5b,
        Code::Numpad9 => 0x5c,
        Code::Enter => 0x24,
        Code::Tab => 0x30,
        Code::Space => 0x31,
        Code::Backspace => 0x33,
        Code::Escape => 0x35,
        Code::CapsLock => 0x39,
        Code::PrintScreen => 0x46,
        Code::F17 => 0x40,
        Code::AudioVolumeUp => 0x48,
        Code::AudioVolumeDown => 0x49,
        Code::AudioVolumeMute => 0x4a,
        Code::F18 => 0x4f,
        Code::F19 => 0x50,
        Code::F20 => 0x5a,
        Code::F5 => 0x60,
        Code::F6 => 0x61,
        Code::F7 => 0x62,
        Code::F3 => 0x63,
        Code::F8 => 0x64,
        Code::F9 => 0x65,
        Code::F11 => 0x67,
        Code::F13 => 0x69,
        Code::F16 => 0x6a,
        Code::F14 => 0x6b,
        Code::F10 => 0x6d,
        Code::F12 => 0x6f,
        Code::F15 => 0x71,
        Code::Insert => 0x72,
        Code::Home => 0x73,
        Code::PageUp => 0x74,
        Code::Delete => 0x75,
        Code::F4 => 0x76,
        Code::End => 0x77,
        Code::F2 => 0x78,
        Code::PageDown => 0x79,
        Code::F1 => 0x7a,
        Code::ArrowLeft => 0x7b,
        Code::ArrowRight => 0x7c,
        Code::ArrowDown => 0x7d,
        Code::ArrowUp => 0x7e,
        Code::IntlBackslash => 0x0a,
        _ => return None,
    })
}
