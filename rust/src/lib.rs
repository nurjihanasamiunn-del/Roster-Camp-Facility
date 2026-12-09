mod calculator;
mod files;
mod windows;

use std::cell::RefCell;

use serde::Deserialize;
use serde_json::{Value, json};

use files::{Change, FileStore};
use windows::{Desktop, WindowAction};

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static DESKTOP: RefCell<Desktop> = RefCell::new(Desktop::default());
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum Request {
    Windows,
    Window {
        command: WindowAction,
    },
    Files {
        snapshot: Option<FileStore>,
    },
    ChangeFiles {
        snapshot: Option<FileStore>,
        change: Change,
    },
    Calculate {
        expression: String,
    },
}

fn handle(request: Request) -> Result<Value, String> {
    match request {
        Request::Windows => Ok(DESKTOP.with(|desktop| json!(desktop.borrow().view()))),
        Request::Window { command } => Ok(DESKTOP.with(|desktop| {
            let mut desktop = desktop.borrow_mut();
            desktop.apply(command);
            json!(desktop.view())
        })),
        Request::Files { snapshot } => Ok(json!(FileStore::load(snapshot)?)),
        Request::ChangeFiles { snapshot, change } => {
            let mut files = FileStore::load(snapshot)?;
            let id = files.apply(change)?;
            Ok(json!({ "snapshot": files, "id": id }))
        }
        Request::Calculate { expression } => Ok(json!(calculator::evaluate(&expression)?)),
    }
}

// JavaScript fills this buffer, dispatches the request, and copies the response.
// Each call completes before the next request can replace either buffer.
#[unsafe(no_mangle)]
pub extern "C" fn prepare_request(length: u32) -> *mut u8 {
    INPUT.with(|buffer| {
        let mut buffer = buffer.borrow_mut();
        buffer.resize(length as usize, 0);
        buffer.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn dispatch_request() {
    let request = INPUT.with(|buffer| serde_json::from_slice::<Request>(&buffer.borrow()));
    let response = match request {
        Ok(request) => handle(request),
        Err(_) => Err("Data ruang kerja tidak dapat dibaca.".into()),
    };
    let envelope = match response {
        Ok(value) => json!({ "value": value }),
        Err(error) => json!({ "error": error }),
    };
    OUTPUT.with(|buffer| *buffer.borrow_mut() = envelope.to_string().into_bytes());
}

#[unsafe(no_mangle)]
pub extern "C" fn response_pointer() -> *const u8 {
    OUTPUT.with(|buffer| buffer.borrow().as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn response_length() -> u32 {
    OUTPUT.with(|buffer| buffer.borrow().len() as u32)
}
