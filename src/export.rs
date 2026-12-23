//! Standalone exports consume the same compiled schedule as the player.
use super::*;
use crate::walk::{Step, Tour};
use kurbo::{BezPath, ParamCurve, ParamCurveArclen, Shape};
use std::fmt::Write as _;
use std::process::{Command, Stdio};

type Result<T> = std::result::Result<T, String>;
pub const PLAYER: &str = include_str!("../ui/player.js");
pub const STYLES: &str = include_str!("../ui/player.css");

impl Drawing {
    pub fn data(&self) -> Value {
        json!({"svg":self.svg,"kind":self.kind,"placeable":self.placeable,"background":self.background,"warnings":self.warnings,"scene":self.scene,"tours":self.tours})
    }
    pub fn export(
        &mut self,
        ext: &str,
        scale: f64,
        scenario: usize,
        step: Option<usize>,
    ) -> Result<Vec<u8>> {
        if matches!(ext, "svg" | "jpg" | "jpeg" | "png") && step.is_none() {
            return self.encode(ext, scale);
        }
        let t = self
            .tours
            .get(scenario)
            .ok_or("Choose an existing walkthrough or use SVG, PNG or JPG for a static diagram")?;
        if step.is_some() && !matches!(ext, "svg" | "png" | "jpg" | "jpeg") {
            return Err("Use PNG, JPEG or SVG for a step snapshot".into());
        }
        if ext == "html" {
            let data = self
                .data()
                .to_string()
                .replace('<', "\\u003c")
                .replace('>', "\\u003e");
            return Ok(format!(r#"<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; media-src data:; style-src 'unsafe-inline'"><title>Kermode walkthrough</title><style>{STYLES}body{{margin:0}}.player{{height:100dvh}}</style><script type="application/json" id="data">{data}</script><main class="player"></main><script>{PLAYER}
createPlayer(document.querySelector('main'),JSON.parse(document.getElementById('data').textContent),{scenario});</script></html>"#).into_bytes());
        }
        let board = Board::new(self, t)?;
        if let Some(index) = step {
            let s = t.steps.get(index).ok_or("Step number is out of range")?;
            let frame = board.svg(Some(mid(s)), Some(index));
            return match ext {
                "svg" => Ok(frame.into_bytes()),
                "png" | "jpg" | "jpeg" => {
                    Ok(raster(&frame, ImageFormat::from_name(ext).unwrap(), scale)?.data)
                }
                _ => Err("Use PNG, JPEG or SVG for a step snapshot".into()),
            };
        }
        match ext {
            "animated" => Ok(board.svg(None, None).into_bytes()),
            "gif" | "mp4" => board.movie(ext),
            "pdf" => board.pdf(),
            _ => Err("Choose SVG, PNG, JPEG, HTML, GIF, MP4 or PDF".into()),
        }
    }
}
fn mid(s: &Step) -> u64 {
    s.start + (s.end - s.start) / 2
}
fn raster(svg: &str, format: ImageFormat, scale: f64) -> Result<naiad_raster::Image> {
    if !(0.01..=8.).contains(&scale) {
        return Err("Unsupported raster scale".into());
    }
    naiad_raster::rasterize(
        svg,
        format,
        &RasterOptions {
            scale,
            ..Default::default()
        },
        &[],
        &mut vec![],
    )
    .map_err(|e| e.to_string())
}
fn xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
// Fixed-size frames share a footer. Bound its height even for very long logs.
fn snippet_caption(caption: &mut String, step: &Step, width: usize, dy: &mut usize) {
    if step.snippets.iter().all(|b| b.language == "narration") {
        return;
    }
    const ROWS: usize = 18;
    let cols = (width - 64) / 12;
    let mut rows = Vec::new();
    'blocks: for block in &step.snippets {
        if block.language == "narration" {
            continue;
        }
        let label = match block.language.to_ascii_lowercase().as_str() {
            "log" | "logs" => "Logs",
            "" => "Code",
            _ => &block.language,
        };
        rows.push((label.to_owned(), true));
        for line in block.text.split('\n') {
            let mut chars = line
                .chars()
                .flat_map(|c| {
                    if c == '\t' {
                        std::iter::repeat_n(' ', 4)
                    } else {
                        std::iter::repeat_n(c, 1)
                    }
                })
                .peekable();
            loop {
                rows.push((chars.by_ref().take(cols).collect(), false));
                if rows.len() > ROWS {
                    rows.truncate(ROWS - 1);
                    if rows.last().is_some_and(|(_, header)| *header) {
                        rows.pop();
                    }
                    rows.push(("… Full text in the HTML export".into(), true));
                    break 'blocks;
                }
                if chars.peek().is_none() {
                    break;
                }
            }
        }
    }
    write!(
        caption,
        r##"<rect x="18" y="{}" width="{}" height="{}" rx="8" fill="#202038"/>"##,
        *dy - 5,
        width - 36,
        rows.len() * 17 + 16
    )
    .unwrap();
    *dy += 16;
    for (line, header) in rows {
        let color = if header { "#b5f3e2" } else { "#edf0ff" };
        write!(caption, r#"<text x="32" y="{dy}" font-family="monospace" font-size="12" xml:space="preserve" fill="{color}">{}</text>"#,xml(&line)).unwrap();
        *dy += 17;
    }
    *dy += 9;
}
fn at_path(path: &str, p: f64) -> (f64, f64) {
    let Ok(curve) = BezPath::from_svg(path) else {
        return (0., 0.);
    };
    let mut dist = curve.perimeter(0.01) * p;
    for seg in curve.segments() {
        let len = seg.arclen(0.01);
        if dist <= len + 0.01 {
            let pt = seg.eval(seg.inv_arclen(dist.min(len), 0.01));
            return (pt.x, pt.y);
        }
        dist -= len;
    }
    (0., 0.)
}
fn timed(svg: &str, start: u64, end: u64, now: Option<u64>) -> String {
    if let Some(t) = now {
        return if t >= start && t < end {
            svg.into()
        } else {
            String::new()
        };
    }
    format!(
        r#"<g visibility="hidden"><set attributeName="visibility" to="visible" begin="{start}ms" dur="{}ms"/>{svg}</g>"#,
        end - start
    )
}
struct Board<'a> {
    d: &'a Drawing,
    t: &'a Tour,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    base: &'a str,
    captions: Vec<(String, usize)>,
    footer: f64,
}
impl<'a> Board<'a> {
    fn new(d: &'a Drawing, t: &'a Tour) -> Result<Self> {
        let doc = roxmltree::Document::parse(&d.svg).map_err(|e| e.to_string())?;
        let view: Vec<f64> = doc
            .root_element()
            .attribute("viewBox")
            .unwrap_or_default()
            .split_whitespace()
            .filter_map(|s| s.parse().ok())
            .collect();
        let &[x, y, width, h] = view.as_slice() else {
            return Err("Missing diagram dimensions".into());
        };
        let w = width.max(540.);
        let x = x - (w - width) / 2.;
        let mut footer = 0_f64;
        let mut captions = vec![];
        for (i, s) in t.steps.iter().enumerate() {
            let mut caption = String::new();
            let mut dy = 26;
            let mut parts = vec![
                format!("{} / {}   ·   {}", i + 1, t.steps.len(), s.title),
                s.description.clone(),
            ];
            for e in &t.events {
                if e.start >= s.start
                    && e.start < s.end
                    && (!e.branch.is_empty() || !e.description.is_empty())
                {
                    let detail = [e.branch.as_str(), e.description.as_str()]
                        .into_iter()
                        .filter(|v| !v.is_empty())
                        .collect::<Vec<_>>()
                        .join(" · ");
                    if !parts.contains(&detail) {
                        parts.push(detail)
                    }
                }
            }
            for (j, part) in parts.iter().enumerate() {
                let size = if j == 0 { 16 } else { 14 };
                let chars = (w as usize - 42) / size;
                let mut line = String::new();
                for word in part.split_whitespace() {
                    if !line.is_empty()
                        && line.rsplit('\n').next().unwrap_or_default().chars().count()
                            + word.chars().count()
                            + 1
                            > chars
                    {
                        line.push('\n')
                    }
                    if !line.is_empty() && !line.ends_with('\n') {
                        line.push(' ')
                    }
                    for (k, c) in word.chars().enumerate() {
                        if k > 0 && k % chars == 0 {
                            line.push('\n')
                        }
                        line.push(c)
                    }
                }
                for l in line.lines() {
                    write!(caption,r#"<text x="18" y="{dy}" font-size="{size}" font-weight="{}" fill="{}">{}</text>"#,if j==0{700}else{400},if j==0{"#5631c7"}else{"#33334e"},xml(l)).unwrap();
                    dy += 20;
                }
            }
            snippet_caption(&mut caption, s, w as usize, &mut dy);
            footer = footer.max(dy as f64);
            captions.push((caption, dy));
        }
        let base = d
            .svg
            .split_once('>')
            .unwrap()
            .1
            .strip_suffix("</svg>")
            .ok_or("Invalid SVG")?;
        Ok(Self {
            d,
            t,
            x,
            y,
            w,
            h,
            base,
            captions,
            footer,
        })
    }
    fn svg(&self, now: Option<u64>, forced: Option<usize>) -> String {
        let Self { x, y, w, h, .. } = *self;
        // Snapshots and PDF pages can fit their content. Animation needs a stable frame.
        let footer = forced.map_or(self.footer, |i| self.captions[i].1 as f64);
        let height = h + footer + 24.;
        let bg = self.d.background.unwrap_or("#ffffff");
        let mut svg = format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{height}" viewBox="0 0 {w} {height}" font-family="Arial,sans-serif"><rect width="{w}" height="{height}" fill="{bg}"/><g transform="translate({},{})">"#,
            -x,
            12. - y
        );
        let attrs = self.d.svg.split_once('>').unwrap().0;
        let mut content = String::new();
        for key in ["font-size", "font-weight", "text-anchor", "fill"] {
            if let Some(v) = attrs
                .split_once(&format!(" {key}=\""))
                .and_then(|v| v.1.split_once('"'))
            {
                write!(content, " {key}=\"{}\"", v.0).unwrap()
            }
        }
        // Keep the camera independent of the caption area.
        svg.push_str("<g>");
        for e in self.t.events.iter().filter(|e| e.action == "zoom") {
            let [cx, cy, nw, nh] = self.d.scene.nodes[&e.from];
            let factor = 0.58_f64.max((nw + 32.) / w).max((nh + 32.) / h);
            let transform = format!(
                "translate({},{}) scale({}) translate({},{})",
                x + w / 2.,
                y + h / 2.,
                1. / factor,
                -cx,
                -cy
            );
            if let Some(time) = now {
                if time >= e.start && time < e.end {
                    svg.pop();
                    write!(svg, " transform=\"{transform}\">").unwrap();
                    break;
                }
            } else {
                write!(
                    svg,
                    r#"<set attributeName="transform" begin="{}ms" dur="{}ms" to="{transform}"/>"#,
                    e.start,
                    e.end - e.start
                )
                .unwrap()
            }
        }
        write!(svg, "<g{content}>{}</g>", self.base).unwrap();
        let mut hides = Vec::new();
        let groups = &self.d.scene.groups;
        for (i, e) in self.t.events.iter().enumerate() {
            let end = if e.action == "hide" {
                self.t.events[i + 1..]
                    .iter()
                    .find(|v| v.from == e.from && matches!(v.action.as_str(), "hide" | "show"))
                    .map_or(self.t.duration, |v| v.start)
            } else {
                e.end
            };
            if end <= e.start || now.is_some_and(|t| t < e.start || t >= end) {
                continue;
            }
            if e.action == "hide" && groups.iter().any(|g| g.id == e.from) {
                hides.push((&e.from, e.start, end));
                continue;
            }
            let color = &e.color;
            let mut marks = String::new();
            for key in [&e.from, &e.to] {
                if key.is_empty() {
                    continue;
                }
                let [cx, cy, width, high] = self.d.scene.nodes[key];
                let pad = if e.action == "pulse" && now.is_some() {
                    6. + 4.
                        * (((now.unwrap_or_default() - e.start) as f64 / (end - e.start) as f64)
                            * 12.56637)
                            .sin()
                } else {
                    5.
                };
                if e.action == "hide" {
                    write!(
                        marks,
                        r#"<rect x="{}" y="{}" width="{}" height="{}" fill="{bg}"/>"#,
                        cx - width / 2. - pad,
                        cy - high / 2. - pad,
                        width + 2. * pad,
                        high + 2. * pad
                    )
                    .unwrap();
                } else {
                    let pulse = if e.action == "pulse" && now.is_none() {
                        r#"<animate attributeName="stroke-width" values="2;7;2" dur="1s" repeatCount="indefinite"/>"#
                    } else {
                        ""
                    };
                    write!(marks,r#"<rect x="{}" y="{}" width="{}" height="{}" rx="12" stroke="{color}" stroke-width="3" fill="none">{pulse}</rect>"#,cx-width/2.-pad,cy-high/2.-pad,width+2.*pad,high+2.*pad).unwrap()
                }
            }
            if let Some(edge) = e.edge {
                let path = &self.d.scene.edges[edge].2;
                write!(
                    marks,
                    r#"<path d="{path}" stroke="{color}" stroke-width="3" fill="none"/>"#
                )
                .unwrap();
                let duration = end - e.start;
                let dot = if let Some(t) = now {
                    let p = (t - e.start) as f64 / duration as f64;
                    let (cx, cy) = at_path(path, if e.reverse { 1. - p } else { p });
                    format!(r#"cx="{cx}" cy="{cy}">"#)
                } else {
                    let points = if e.reverse { "1;0" } else { "0;1" };
                    format!(
                        r#"><animateMotion begin="{}ms" dur="{duration}ms" path="{path}" keyPoints="{points}" keyTimes="0;1" calcMode="linear"/>"#,
                        e.start
                    )
                };
                write!(
                    marks,
                    r#"<circle fill="{color}" r="7" stroke="white" stroke-width="2" {dot}</circle>"#
                )
                .unwrap()
            }
            // Keep overlays under the same visibility controls as their targets.
            let mut depth = 0;
            for group in groups {
                if [&e.from, &e.to]
                    .iter()
                    .any(|id| group.id == **id || group.members.contains(id))
                {
                    write!(svg, r#"<g data-owner="{}">"#, group.id).unwrap();
                    depth += 1;
                }
            }
            svg.push_str(&timed(&marks, e.start, end, now));
            svg.push_str(&"</g>".repeat(depth));
        }
        for (id, start, end) in hides {
            let tag = format!(r#"<g data-owner="{id}">"#);
            let hidden = if now.is_some() {
                r#"<g opacity="0">"#.to_owned()
            } else {
                format!(
                    r#"{tag}<set attributeName="opacity" to="0" begin="{start}ms" dur="{}ms"/>"#,
                    end - start
                )
            };
            svg = svg.replace(&tag, &hidden);
        }
        write!(svg,r##"</g></g><g transform="translate(0,{})"><rect width="{w}" height="{footer}" fill="#f4f2ff"/>"##,h+24.).unwrap();
        for (i, s) in self.t.steps.iter().enumerate() {
            let caption = &self.captions[i].0;
            if let Some(idx) = forced {
                if i == idx {
                    svg.push_str(caption)
                }
            } else {
                if now.is_none() && i + 1 == self.t.steps.len() {
                    write!(svg,r#"<g visibility="hidden"><set attributeName="visibility" to="visible" begin="{}ms" fill="freeze"/>{caption}</g>"#,s.start).unwrap();
                } else {
                    svg.push_str(&timed(caption, s.start, s.end, now))
                }
            }
        }
        svg.push_str("</g></svg>");
        svg
    }
    fn pdf(&self) -> Result<Vec<u8>> {
        use pdf_writer::{Content, Filter, Finish, Name, Pdf, Rect, Ref};
        let mut pdf = Pdf::new();
        let tree = Ref::new(2);
        pdf.catalog(Ref::new(1)).pages(tree);
        let pages: Vec<_> = (0..self.t.steps.len())
            .map(|i| Ref::new(3 + i as i32 * 3))
            .collect();
        pdf.pages(tree)
            .kids(pages.iter().copied())
            .count(pages.len() as i32);
        for (i, &id) in pages.iter().enumerate() {
            let image_id = id.next();
            let content = image_id.next();
            let name = Name(b"Step");
            let frame = self.svg(Some(mid(&self.t.steps[i])), Some(i));
            let img = raster(&frame, ImageFormat::Jpeg, 1.5)?;
            let (w, h) = (img.width as f32 / 2., img.height as f32 / 2.);
            let mut page = pdf.page(id);
            page.media_box(Rect::new(0., 0., w, h))
                .parent(tree)
                .contents(content);
            page.resources().x_objects().pair(name, image_id);
            page.finish();
            let mut object = pdf.image_xobject(image_id, &img.data);
            object.filter(Filter::DctDecode);
            object.width(img.width as i32).height(img.height as i32);
            object.color_space().device_rgb();
            object.bits_per_component(8);
            object.finish();
            let mut commands = Content::new();
            commands.transform([w, 0., 0., h, 0., 0.]);
            commands.x_object(name);
            pdf.stream(content, &commands.finish());
        }
        Ok(pdf.finish())
    }
    fn movie(&self, ext: &str) -> Result<Vec<u8>> {
        let frames = self.t.duration.div_ceil(100);
        if frames > 1800 {
            return Err(
                "Video exports support up to three minutes. Use HTML for longer walkthroughs."
                    .into(),
            );
        }
        let scale = (880. / self.w.max(self.h + self.footer + 24.)).min(1.);
        let render = |i| raster(&self.svg(Some(i * 100), None), ImageFormat::Png, scale);
        if ext == "mp4" {
            let executable = std::env::var_os("KERMODE_FFMPEG")
                .map(PathBuf::from)
                .or_else(|| {
                    std::env::current_exe()
                        .ok()
                        .map(|path| {
                            path.with_file_name(format!(
                                "kermode-ffmpeg{}",
                                std::env::consts::EXE_SUFFIX
                            ))
                        })
                        .filter(|p| p.is_file())
                })
                .unwrap_or_else(|| PathBuf::from("ffmpeg"));
            let mut child=Command::new(executable)
                .args(["-loglevel","error","-f","image2pipe","-framerate","10","-i","pipe:0","-vf","pad=ceil(iw/2)*2:ceil(ih/2)*2","-c:v","libx264","-pix_fmt","yuv420p","-movflags","frag_keyframe+empty_moov","-f","mp4","pipe:1"])
                .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().map_err(|e|format!("MP4 requires local FFmpeg with libx264. Set KERMODE_FFMPEG or add ffmpeg to PATH ({e})"))?;
            let mut input = child.stdin.take().unwrap();
            let output = std::thread::spawn(move || child.wait_with_output());
            let result = (0..frames)
                .try_for_each(|i| input.write_all(&render(i)?.data).map_err(|e| e.to_string()));
            drop(input);
            let out = output
                .join()
                .map_err(|_| "FFmpeg exited")?
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Err("FFmpeg failed to encode MP4".into());
            }
            result?;
            return Ok(out.stdout);
        }
        let mut bytes = vec![];
        let first = render(0)?;
        let w = first.width as u16;
        let h = first.height as u16;
        let mut encoder = gif::Encoder::new(&mut bytes, w, h, &[]).map_err(|e| e.to_string())?;
        encoder
            .set_repeat(gif::Repeat::Infinite)
            .map_err(|e| e.to_string())?;
        for i in 0..frames {
            let img = render(i)?;
            let mut reader = png::Decoder::new(io::Cursor::new(img.data))
                .read_info()
                .map_err(|e| e.to_string())?;
            let mut rgba = vec![0; w as usize * h as usize * 4];
            let info = reader.next_frame(&mut rgba).map_err(|e| e.to_string())?;
            let mut frame = match info.color_type {
                png::ColorType::Rgba => gif::Frame::from_rgba_speed(w, h, &mut rgba, 20),
                png::ColorType::Rgb => {
                    gif::Frame::from_rgb_speed(w, h, &rgba[..info.buffer_size()], 20)
                }
                _ => return Err("Unsupported PNG pixel format".into()),
            };
            frame.delay = 10;
            encoder.write_frame(&frame).map_err(|e| e.to_string())?;
        }
        drop(encoder);
        Ok(bytes)
    }
}
