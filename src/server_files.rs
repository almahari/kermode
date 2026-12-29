//! Local diagram storage. All paths in the protocol are relative slash-separated names.
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    fs::{self, Metadata, OpenOptions},
    hash::{DefaultHasher, Hash, Hasher},
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

pub struct Library {
    root: PathBuf,
    projects: Vec<(String, PathBuf)>,
    // Keep version checks and replacement together across HTTP workers.
    lock: Mutex<()>,
}
#[derive(Deserialize)]
struct Command {
    action: String,
    path: String,
    source: Option<String>,
    version: Option<String>,
    destination: Option<String>,
    workspace: Option<String>,
}
const LIMIT: u64 = 1 << 20;
const CONFLICT: &str = "This file changed on disk. Reopen it in Files or save a copy.";

fn valid(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !name.is_empty()
        && !name.starts_with('.')
        && !name.ends_with(['.', ' '])
        && !name
            .chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
        && !matches!(
            stem.as_str(),
            "NUL" | "CON" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
        )
        && !(stem
            .strip_prefix("COM")
            .or_else(|| stem.strip_prefix("LPT"))
            .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s)))
}
fn document(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, ext)| {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "kmd" | "kermode" | "mmd" | "mermaid" | "md" | "markdown"
        )
    })
}
fn link(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}
fn io_error(e: std::io::Error) -> String {
    format!("Diagram folder: {e}")
}
fn check_dir(dir: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(dir).map_err(io_error)?;
    if link(&meta) || !meta.is_dir() {
        return Err("Choose a real folder inside the diagram directory".into());
    }
    Ok(())
}
fn revision(path: &Path, data: &[u8]) -> String {
    let mut hash = DefaultHasher::new();
    path.hash(&mut hash);
    data.hash(&mut hash);
    format!("{:016x}", hash.finish())
}
fn read_bytes(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    let meta = fs::symlink_metadata(path).map_err(io_error)?;
    if link(&meta) || !meta.is_file() {
        return Err("Choose a regular file".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(io_error)?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    if bytes.len() as u64 > limit {
        return Err(format!("File exceeds {} MiB", limit / LIMIT));
    }
    Ok(bytes)
}
fn read(path: &Path) -> Result<String, String> {
    String::from_utf8(read_bytes(path, LIMIT)?).map_err(|_| "Expected UTF-8 source".into())
}

impl Library {
    pub fn new(root: PathBuf) -> Self {
        let projects = std::env::var_os("KERMODE_WORKSPACES")
            .map(|paths| {
                std::env::split_paths(&paths)
                    .filter(|p| !p.as_os_str().is_empty())
                    .filter_map(|p| std::path::absolute(p).ok())
                    .map(|p| (revision(&p, &[]), p))
                    .collect()
            })
            .unwrap_or_default();
        Self {
            root,
            projects,
            lock: Mutex::new(()),
        }
    }
    pub fn request(&self, v: Value) -> Result<Value, String> {
        let cmd: Command =
            serde_json::from_value(v).map_err(|_| "Expected a file action and path")?;
        let _guard = self.lock.lock().map_err(|_| "File browser unavailable")?;
        if cmd.action == "workspaces" {
            let mut roots = vec![
                json!({"id":"main","name":self.root.file_name().unwrap_or_default().to_string_lossy()}),
            ];
            for (id, path) in &self.projects {
                roots.push(
                    json!({"id":id,"name":path.file_name().unwrap_or_default().to_string_lossy()}),
                );
            }
            return Ok(json!({"roots":roots}));
        }
        let mut scope = cmd.workspace.as_deref().unwrap_or("main").split('/');
        let id = scope.next().unwrap();
        let mut root = if id == "main" {
            if !self.root.try_exists().map_err(io_error)? {
                fs::create_dir_all(&self.root).map_err(io_error)?;
            }
            self.root.clone()
        } else {
            self.projects
                .iter()
                .find(|(key, _)| key == id)
                .ok_or("Unknown workspace")?
                .1
                .clone()
        };
        check_dir(&root)?;
        for part in scope {
            if !valid(part) {
                return Err("Invalid workspace folder".into());
            }
            root.push(part);
            check_dir(&root)?;
        }
        let mut dir = root.clone();
        let mut parts: Vec<_> = if cmd.path.is_empty() {
            vec![]
        } else {
            cmd.path.split('/').collect()
        };
        if parts.iter().any(|s| !valid(s)) {
            return Err("Invalid file or folder name".into());
        }
        let name = if cmd.action == "list" {
            ""
        } else {
            parts.pop().ok_or("Enter a name")?
        };
        for part in parts {
            dir.push(part);
            check_dir(&dir)?;
        }
        let path = dir.join(name);
        match cmd.action.as_str() {
            "list" => {
                let mut entries = Vec::new();
                for entry in fs::read_dir(&dir).map_err(io_error)? {
                    let entry = entry.map_err(io_error)?;
                    let Ok(name) = entry.file_name().into_string() else {
                        continue;
                    };
                    if !valid(&name) {
                        continue;
                    }
                    let Ok(meta) = fs::symlink_metadata(entry.path()) else {
                        continue;
                    };
                    if !link(&meta) && (meta.is_dir() || meta.is_file() && document(&name)) {
                        entries.push(json!({"name":name,"folder":meta.is_dir()}));
                    }
                }
                Ok(
                    json!({"entries":entries,"root":root.file_name().unwrap_or_default().to_string_lossy()}),
                )
            }
            "mkdir" => {
                fs::create_dir(path).map_err(io_error)?;
                Ok(json!({}))
            }
            "image" => {
                use base64::prelude::*;
                let ext = path
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or_default();
                let mime = match ext.to_ascii_lowercase().as_str() {
                    "jpg" | "jpeg" => "image/jpeg",
                    "png" => "image/png",
                    "webp" => "image/webp",
                    "gif" => "image/gif",
                    "svg" => "image/svg+xml",
                    "avif" => "image/avif",
                    _ => return Err("Unsupported image format".into()),
                };
                let data = BASE64_STANDARD.encode(read_bytes(&path, 10 * LIMIT)?);
                Ok(json!({"mime":mime, "data":data}))
            }
            _ if !document(name) => {
                Err("Use .md, .markdown, .kmd, .kermode, .mmd or .mermaid".into())
            }
            "open" => {
                let text = read(&path)?;
                Ok(
                    json!({"version":revision(&path,text.as_bytes()),"source":text.strip_prefix('\u{feff}').unwrap_or(&text)}),
                )
            }
            "move" | "duplicate" | "delete" => {
                let text = read(&path)?;
                if cmd.version.ok_or(CONFLICT)? != revision(&path, text.as_bytes()) {
                    return Err(CONFLICT.into());
                }
                if cmd.action == "delete" {
                    fs::remove_file(path).map_err(io_error)?;
                    return Ok(json!({}));
                }
                let mut parts = cmd
                    .destination
                    .as_deref()
                    .unwrap_or("")
                    .split('/')
                    .peekable();
                let mut dest = root;
                while let Some(part) = parts.next() {
                    if !valid(part) {
                        return Err("Invalid destination".into());
                    }
                    dest.push(part);
                    if parts.peek().is_some() {
                        check_dir(&dest)?;
                    } else if !document(part) {
                        return Err("Choose a Markdown or diagram filename".into());
                    }
                }
                // Create exclusively, including on drives without hard-link support.
                if cmd.action == "duplicate" || fs::hard_link(&path, &dest).is_err() {
                    let mut copy = fs::File::create_new(&dest).map_err(io_error)?;
                    let result = (|| {
                        copy.set_permissions(fs::metadata(&path)?.permissions())?;
                        copy.write_all(text.as_bytes())?;
                        copy.sync_all()
                    })();
                    if let Err(e) = result {
                        drop(copy);
                        let _ = fs::remove_file(&dest);
                        return Err(io_error(e));
                    }
                }
                if cmd.action == "move" {
                    fs::remove_file(path).map_err(io_error)?;
                }
                Ok(json!({"version":revision(&dest,text.as_bytes())}))
            }
            "save" => {
                let mut text = cmd.source.ok_or("Missing source")?;
                let mut permissions = None;
                if let Some(expected) = &cmd.version {
                    let old = read(&path).map_err(|_| CONFLICT)?;
                    if revision(&path, old.as_bytes()) != *expected {
                        return Err(CONFLICT.into());
                    }
                    if old.starts_with('\u{feff}') && !text.starts_with('\u{feff}') {
                        text.insert(0, '\u{feff}');
                    }
                    if old.contains("\r\n") {
                        text = text.replace("\r\n", "\n").replace('\n', "\r\n");
                    }
                    let mode = fs::metadata(&path).map_err(io_error)?.permissions();
                    if mode.readonly() {
                        return Err("This file is read-only".into());
                    }
                    permissions = Some(mode);
                } else {
                    match fs::symlink_metadata(&path) {
                        Err(e) if e.kind() == ErrorKind::NotFound => {}
                        Err(e) => return Err(io_error(e)),
                        Ok(_) => {
                            return Err("That name already exists. Choose another name.".into());
                        }
                    }
                }
                if text.len() as u64 > LIMIT {
                    return Err("File exceeds 1 MiB".into());
                }
                let tmp = dir.join(format!(
                    ".kermode-{}-{}.tmp",
                    std::process::id(),
                    std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_nanos()
                ));
                let mut file = OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&tmp)
                    .map_err(io_error)?;
                let result = (|| {
                    if let Some(mode) = &permissions {
                        file.set_permissions(mode.clone()).map_err(io_error)?;
                    }
                    file.write_all(text.as_bytes()).map_err(io_error)?;
                    file.sync_all().map_err(io_error)?;
                    drop(file);
                    if let Some(expected) = cmd.version {
                        if revision(&path, read(&path).map_err(|_| CONFLICT)?.as_bytes())
                            != expected
                        {
                            return Err(CONFLICT.to_owned());
                        }
                        fs::rename(&tmp, &path).map_err(io_error)?;
                    } else {
                        // Never overwrite a file that appeared during Save As.
                        if fs::hard_link(&tmp, &path).is_err() {
                            // Some shared drives do not support hard links.
                            let mut new_file = fs::File::create_new(&path).map_err(io_error)?;
                            if let Err(e) = new_file
                                .write_all(text.as_bytes())
                                .and_then(|_| new_file.sync_all())
                            {
                                drop(new_file);
                                let _ = fs::remove_file(&path);
                                return Err(io_error(e));
                            }
                        }
                    }
                    Ok(json!({"version":revision(&path,text.as_bytes())}))
                })();
                let _ = fs::remove_file(tmp);
                result
            }
            _ => Err("Unknown file action".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browse_edit_and_reject_conflicts() {
        let root = std::env::temp_dir().join(format!("kermode-files-test-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let lib = Library::new(root.clone());
        let path = "Nested/Login.kmd";
        lib.request(json!({"action":"mkdir","path":"Nested"}))
            .unwrap();
        lib.request(json!({"action":"save","path":path,"source":"kermode\nA -> B"}))
            .unwrap();
        let listed = lib
            .request(json!({"action":"list","path":"Nested"}))
            .unwrap();
        assert_eq!(listed["entries"][0]["name"], "Login.kmd");
        let opened = lib.request(json!({"action":"open","path":path})).unwrap();
        let edit = json!({"action":"save","path":path,"source":"kermode\nA -> Changed","version":opened["version"]});
        lib.request(edit.clone()).unwrap();
        assert!(lib.request(edit).is_err());
        assert_eq!(
            fs::read_to_string(root.join(path)).unwrap(),
            "kermode\nA -> Changed"
        );
        for invalid in [
            "../outside.kmd",
            "/diagram.kmd",
            "foo.txt",
            r"c:\a.kmd",
            "x:stream.mmd",
            "NUL.kmd",
            ".hidden.mmd",
        ] {
            assert!(
                lib.request(json!({"action":"open","path":invalid}))
                    .is_err()
            );
        }
        fs::remove_dir_all(root).unwrap();
    }
}
