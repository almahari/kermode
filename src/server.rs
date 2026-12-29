use super::*;
use crate::server_files::Library;
use tiny_http::{Header, Method, Request, Response, Server};

pub fn start(port: u16, no_open: bool, diagrams_dir: PathBuf) -> Result<(), String> {
    let root = std::path::absolute(diagrams_dir).map_err(|e| e.to_string())?;
    let server = Server::http(("127.0.0.1", port))
        .map_err(|e| format!("{e}. Try kermode serve --port 0"))?;
    let host = server.server_addr().to_string();
    let url = format!("http://{host}");
    println!("Kermode running at {url}  •  Press Ctrl+C to stop");
    println!("Diagram folder: {}", root.display());
    let library = Library::new(root);
    if !no_open && let Err(e) = webbrowser::open(&url) {
        eprintln!("{e}")
    }
    // Keep the editor responsive during CPU-intensive movie exports.
    std::thread::scope(|scope| {
        for _ in 0..3 {
            scope.spawn(|| serve(&server, &host, &library));
        }
        serve(&server, &host, &library);
    });
    Ok(())
}

fn serve(server: &Server, host: &str, library: &Library) {
    for mut request in server.incoming_requests() {
        let (status, mime, bytes) = match handle(&mut request, host, library) {
            Ok((mime, bytes)) => (200, mime, bytes),
            Err(e) => (400, "text/plain; charset=utf-8", e.into_bytes()),
        };
        let images = if matches!(
            request.url().split('?').next(),
            Some("/" | "/editor" | "/files" | "/markdown" | "/preview")
        ) {
            "https: http:"
        } else {
            ""
        };
        let response=Response::from_data(bytes).with_status_code(status)
            .with_header(Header::from_bytes("Content-Type",mime).unwrap())
            .with_header("X-Content-Type-Options: nosniff".parse::<Header>().unwrap())
            .with_header("Cache-Control: no-store".parse::<Header>().unwrap())
            .with_header(format!("Content-Security-Policy: default-src 'self'; img-src {images} 'self' blob: data:; media-src data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'").parse::<Header>().unwrap());
        let _ = request.respond(response);
    }
}

fn handle(
    req: &mut Request,
    host: &str,
    library: &Library,
) -> Result<(&'static str, Vec<u8>), String> {
    let header = |key: &'static str| {
        req.headers()
            .iter()
            .find(|h| h.field.equiv(key))
            .map(|h| h.value.as_str())
    };
    if header("Host") != Some(host) {
        return Err("Use the local Kermode URL".into());
    }
    let route = req.url().split('?').next().unwrap();
    match (req.method(), route) {
        (&Method::Get, "/help") => Ok((
            "text/html; charset=utf-8",
            include_bytes!("../ui/help.html").to_vec(),
        )),
        (&Method::Get, "/help.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/help.js").to_vec(),
        )),
        (&Method::Get, "/reference.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/reference.js").to_vec(),
        )),
        (&Method::Get, "/help.css") => Ok(("text/css", include_bytes!("../ui/help.css").to_vec())),
        (&Method::Get, "/favicon.ico") => Ok((
            "image/x-icon",
            include_bytes!("../assets/kermode.ico").to_vec(),
        )),
        (&Method::Get, "/bear.png") => Ok((
            "image/png",
            include_bytes!("../assets/kermode-bear.png").to_vec(),
        )),
        (&Method::Get, "/guides.png") => {
            Ok(("image/png", include_bytes!("../assets/guides.png").to_vec()))
        }
        (&Method::Get, "/player.js") => Ok((
            "text/javascript; charset=utf-8",
            export::PLAYER.as_bytes().to_vec(),
        )),
        (&Method::Get, "/player.css") => Ok(("text/css", export::STYLES.as_bytes().to_vec())),
        (&Method::Get, "/author.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/author.js").to_vec(),
        )),
        (&Method::Get, "/arrows.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/arrows.js").to_vec(),
        )),
        (&Method::Get, "/files.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/files.js").to_vec(),
        )),
        (&Method::Get, "/files.css") => {
            Ok(("text/css", include_bytes!("../ui/files.css").to_vec()))
        }
        (&Method::Get, "/projects.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/projects.js").to_vec(),
        )),
        (&Method::Get, "/projects.css") => {
            Ok(("text/css", include_bytes!("../ui/projects.css").to_vec()))
        }
        (&Method::Get, "/workspace.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/workspace.js").to_vec(),
        )),
        (&Method::Get, "/reader.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/reader.js").to_vec(),
        )),
        (&Method::Get, "/reader.css") => {
            Ok(("text/css", include_bytes!("../ui/reader.css").to_vec()))
        }
        (&Method::Get, "/studio.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/studio.js").to_vec(),
        )),
        (&Method::Get, "/placement.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/placement.js").to_vec(),
        )),
        (&Method::Get, "/studio.css") => {
            Ok(("text/css", include_bytes!("../ui/studio.css").to_vec()))
        }
        (&Method::Get, "/js-yaml.min.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/js-yaml.min.js").to_vec(),
        )),
        (&Method::Get, "/importers.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/importers.js").to_vec(),
        )),
        (&Method::Get, "/markdown" | "/preview") => Ok((
            "text/html; charset=utf-8",
            include_bytes!("../ui/markdown.html").to_vec(),
        )),
        (&Method::Get, "/markdown.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/markdown.js").to_vec(),
        )),
        (&Method::Get, "/gfm.min.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/gfm.min.js").to_vec(),
        )),
        (&Method::Get, "/gfm.min.css") => {
            Ok(("text/css", include_bytes!("../ui/gfm.min.css").to_vec()))
        }
        (&Method::Get, "/markdown.css") => {
            Ok(("text/css", include_bytes!("../ui/markdown.css").to_vec()))
        }
        (&Method::Get, "/" | "/files" | "/editor") => Ok((
            "text/html; charset=utf-8",
            include_bytes!("../ui/index.html").to_vec(),
        )),
        (&Method::Get, "/app.js") => Ok((
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/app.js").to_vec(),
        )),
        (&Method::Get, "/app.css") => Ok(("text/css", include_bytes!("../ui/app.css").to_vec())),
        (&Method::Get, "/examples/kermode") => {
            Ok(("application/json", NATIVE_EXAMPLES.as_bytes().to_vec()))
        }
        (&Method::Get, "/examples") => Ok(("application/json", EXAMPLES.as_bytes().to_vec())),
        (&Method::Post, "/render" | "/files")
            if header("Content-Type") == Some("application/json") =>
        {
            let files = route == "/files";
            if files && header("Origin").is_some_and(|s| s != format!("http://{host}")) {
                return Err("Use the local Kermode editor".into());
            }
            let mut body = String::new();
            req.as_reader()
                .take(1048577)
                .read_to_string(&mut body)
                .map_err(|e| e.to_string())?;
            if body.len() > 1048576 {
                return Err("Editor limit is 1 MiB".into());
            }
            let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
            if files {
                return Ok((
                    "application/json",
                    library.request(v)?.to_string().into_bytes(),
                ));
            }
            let mut drawing = draw(
                v["source"].as_str().unwrap_or(""),
                v["theme"].as_str().unwrap_or("bloom"),
            )?;
            let ext = v["format"].as_str().unwrap_or("");
            if ext.is_empty() {
                Ok(("application/json", drawing.data().to_string().into_bytes()))
            } else {
                let mime = match ext {
                    "svg" | "animated" => "image/svg+xml",
                    "html" => "text/html",
                    "pdf" => "application/pdf",
                    "gif" => "image/gif",
                    "mp4" => "video/mp4",
                    "png" => "image/png",
                    "jpg" => "image/jpeg",
                    _ => return Err("Invalid format".into()),
                };
                Ok((
                    mime,
                    drawing.export(
                        ext,
                        2.,
                        v["scenario"].as_u64().unwrap_or(0) as usize,
                        v["step"].as_u64().map(|s| s as usize),
                    )?,
                ))
            }
        }
        _ => Err("Unknown request".into()),
    }
}
