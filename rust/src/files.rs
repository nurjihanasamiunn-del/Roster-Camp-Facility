use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

const MAX_DOCUMENT_BYTES: usize = 2 * 1024 * 1024;

#[derive(Clone, Copy, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Folder,
    Text,
}

#[derive(Deserialize, Serialize)]
struct Entry {
    id: u32,
    parent: u32,
    name: String,
    kind: Kind,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    text: String,
    revision: u32,
    modified: u64,
}

#[derive(Deserialize, Serialize)]
pub struct FileStore {
    version: u32,
    next_id: u32,
    entries: Vec<Entry>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Change {
    Create {
        parent: u32,
        name: String,
        kind: Kind,
        #[serde(default)]
        text: String,
        modified: u64,
    },
    Rename {
        id: u32,
        name: String,
        modified: u64,
    },
    Write {
        id: u32,
        text: String,
        expected_revision: u32,
        modified: u64,
    },
    Remove {
        id: u32,
    },
}

impl Default for FileStore {
    fn default() -> Self {
        Self {
            version: 1,
            next_id: 3,
            entries: vec![
                Entry {
                    id: 1,
                    parent: 0,
                    name: "Mulai di sini.txt".into(),
                    kind: Kind::Text,
                    text: concat!(
                        "Selamat datang di Ruang 85.\n\n",
                        "1. Buat berkas atau folder dari Pengelola File.\n",
                        "2. Buka berkas untuk menulis di Editor Teks.\n",
                        "3. Tekan Ctrl+S untuk menyimpan tulisan.\n\n",
                        "Berkas tersimpan di browser ini. Gunakan Unduh ",
                        "untuk membawa salinannya ke perangkat lain.\n"
                    )
                    .into(),
                    revision: 0,
                    modified: 0,
                },
                Entry {
                    id: 2,
                    parent: 0,
                    name: "Catatan".into(),
                    kind: Kind::Folder,
                    text: String::new(),
                    revision: 0,
                    modified: 0,
                },
            ],
        }
    }
}

impl FileStore {
    pub fn load(snapshot: Option<Self>) -> Result<Self, String> {
        let store = snapshot.unwrap_or_default();
        let bad_data = || "Struktur berkas tersimpan tidak valid.".to_string();
        if store.version != 1 || store.next_id < 1 {
            return Err(bad_data());
        }
        let mut entries = HashMap::new();
        let mut names = HashSet::new();
        for entry in &store.entries {
            if entry.id == 0
                || entry.id >= store.next_id
                || entries.insert(entry.id, entry).is_some()
                || !names.insert((entry.parent, entry.name.to_lowercase()))
            {
                return Err(bad_data());
            }
        }
        for entry in &store.entries {
            if entry.parent == 0 {
                continue;
            }
            let mut parent = entry.parent;
            let mut depth = 0;
            while parent != 0 {
                let Some(folder) = entries.get(&parent) else {
                    return Err(bad_data());
                };
                depth += 1;
                if folder.kind != Kind::Folder || depth > store.entries.len() {
                    return Err(bad_data());
                }
                parent = folder.parent;
            }
        }
        Ok(store)
    }

    fn find(&self, id: u32) -> Result<usize, String> {
        self.entries
            .iter()
            .position(|entry| entry.id == id)
            .ok_or_else(|| "Berkas atau folder sudah tidak tersedia.".into())
    }

    fn check_parent(&self, id: u32) -> Result<(), String> {
        if id == 0 || self.entries[self.find(id)?].kind == Kind::Folder {
            return Ok(());
        }
        Err("Pilih folder sebagai lokasi penyimpanan.".into())
    }

    fn checked_name(&self, parent: u32, name: &str, exclude: u32) -> Result<String, String> {
        let name = name.trim();
        if name.is_empty()
            || name.chars().count() > 120
            || matches!(name, "." | "..")
            || name.chars().any(|character| {
                character.is_control()
                    || matches!(
                        character,
                        '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'
                    )
            })
        {
            return Err(
                "Masukkan nama berkas atau folder yang valid, maksimal 120 karakter.".into(),
            );
        }
        let comparison = name.to_lowercase();
        if self.entries.iter().any(|entry| {
            entry.parent == parent && entry.id != exclude && entry.name.to_lowercase() == comparison
        }) {
            return Err("Nama itu sudah dipakai di folder ini.".into());
        }
        Ok(name.into())
    }

    fn check_text(text: &str) -> Result<(), String> {
        if text.len() > MAX_DOCUMENT_BYTES {
            return Err("Ukuran satu berkas teks maksimal 2 MiB.".into());
        }
        if text.contains('\0') {
            return Err("Berkas harus berisi teks UTF-8.".into());
        }
        Ok(())
    }

    pub fn apply(&mut self, change: Change) -> Result<u32, String> {
        match change {
            Change::Create {
                parent,
                name,
                kind,
                text,
                modified,
            } => {
                self.check_parent(parent)?;
                let name = self.checked_name(parent, &name, 0)?;
                Self::check_text(&text)?;
                let id = self.next_id;
                self.next_id = id.checked_add(1).ok_or("Penyimpanan berkas penuh.")?;
                self.entries.push(Entry {
                    id,
                    parent,
                    name,
                    kind,
                    text,
                    modified,
                    revision: 0,
                });
                Ok(id)
            }
            Change::Rename { id, name, modified } => {
                let position = self.find(id)?;
                let name = self.checked_name(self.entries[position].parent, &name, id)?;
                let entry = &mut self.entries[position];
                entry.name = name;
                entry.modified = modified;
                Ok(id)
            }
            Change::Write {
                id,
                text,
                expected_revision,
                modified,
            } => {
                Self::check_text(&text)?;
                let position = self.find(id)?;
                let entry = &mut self.entries[position];
                if entry.kind != Kind::Text {
                    return Err("Pilih berkas teks untuk disunting.".into());
                }
                if entry.revision != expected_revision {
                    return Err(
                        "Berkas berubah di tab lain. Unduh draf ini sebelum membukanya lagi."
                            .into(),
                    );
                }
                entry.revision = entry
                    .revision
                    .checked_add(1)
                    .ok_or("Batas revisi tercapai.")?;
                entry.text = text;
                entry.modified = modified;
                Ok(id)
            }
            Change::Remove { id } => {
                self.find(id)?;
                let mut children = HashMap::<u32, Vec<u32>>::new();
                for entry in &self.entries {
                    children.entry(entry.parent).or_default().push(entry.id);
                }
                let mut removed = HashSet::new();
                let mut pending = vec![id];
                while let Some(next) = pending.pop() {
                    removed.insert(next);
                    if let Some(ids) = children.get(&next) {
                        pending.extend(ids);
                    }
                }
                self.entries.retain(|entry| !removed.contains(&entry.id));
                Ok(id)
            }
        }
    }
}
