use super::*;
use tiny_http::{Header, Method, Request, Response, Server};

pub fn start(port: u16, no_open: bool) -> Result<(), String> {
    let server = Server::http(("127.0.0.1", port))
        .map_err(|e| format!("{e}. Try kermode serve --port 0"))?;
    let host = server.server_addr().to_string();
    let url = format!("http://{host}");
    println!("Kermode running at {url}  •  Press Ctrl+C to stop");
    if !no_open && let Err(e) = webbrowser::open(&url) {
        eprintln!("{e}")
    }
    for mut request in server.incoming_requests() {
        let (status, mime, bytes) = match handle(&mut request, &host) {
            Ok((mime, bytes)) => (200, mime, bytes),
            Err(e) => (400, "text/plain; charset=utf-8", e.into_bytes()),
        };
        let response=Response::from_data(bytes).with_status_code(status)
            .with_header(Header::from_bytes("Content-Type",mime).unwrap())
            .with_header("X-Content-Type-Options: nosniff".parse::<Header>().unwrap())
            .with_header("Cache-Control: no-store".parse::<Header>().unwrap())
            .with_header("Content-Security-Policy: default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'".parse::<Header>().unwrap());
        let _ = request.respond(response);
    }
    Ok(())
}

fn handle(req: &mut Request, host: &str) -> Result<(&'static str, Vec<u8>), String> {
    let header = |key: &'static str| {
        req.headers()
            .iter()
            .find(|h| h.field.equiv(key))
            .map(|h| h.value.as_str())
    };
    if header("Host") != Some(host) {
        return Err("Use the local Kermode URL".into());
    }
    match (req.method(), req.url()) {
        (&Method::Get, "/") => Ok((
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
        (&Method::Post, "/render") if header("Content-Type") == Some("application/json") => {
            let mut body = String::new();
            req.as_reader()
                .take(1048577)
                .read_to_string(&mut body)
                .map_err(|e| e.to_string())?;
            if body.len() > 1048576 {
                return Err("Editor limit is 1 MiB".into());
            }
            let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
            let mut drawing = draw(
                v["source"].as_str().unwrap_or(""),
                v["theme"].as_str().unwrap_or("bloom"),
            )?;
            let ext = v["format"].as_str().unwrap_or("");
            if ext.is_empty() {
                Ok(("application/json",json!({"svg":drawing.svg,"kind":drawing.kind,"placeable":drawing.placeable,"background":drawing.background,"warnings":drawing.warnings}).to_string().into_bytes()))
            } else {
                let mime = match ext {
                    "svg" => "image/svg+xml",
                    "png" => "image/png",
                    "jpg" => "image/jpeg",
                    _ => return Err("Invalid format".into()),
                };
                Ok((mime, drawing.encode(ext, 2.)?))
            }
        }
        _ => Err("Unknown request".into()),
    }
}
