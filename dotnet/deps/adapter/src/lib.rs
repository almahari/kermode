//! Import-free WebAssembly bindings to third-party drawing primitives.
//! The host creates a new instance for each request and drops the entire
//! linear memory after copying the result. No filesystem, clock or network.
use kurbo::{BezPath, ParamCurve, ParamCurveArclen, Shape};
use naiad_core::{
    layout::*,
    text::{Font, Measurer, Style, TableMeasurer},
    theme::{Theme, ThemeConfig},
};
use serde_json::{Value as V, json};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn call(req: &V) -> Result<Vec<u8>> {
    let s = |v: &V| v.as_str().unwrap_or_default().to_owned();
    let n = |v: &V| v.as_f64().unwrap_or_default();
    let list = |k: &str| req[k].as_array().unwrap();
    let theme = req["theme"].as_str().map(str::to_owned);
    let value = match req["op"].as_str().unwrap() {
        "render" => {
            let source = s(&req["source"]);
            let kind = naiad::detect(&source)
                .ok_or("Start with kermode or a Mermaid type such as flowchart TD")?;
            let mut options = naiad::Options::default();
            options.theme = theme.map(V::String);
            if kind != "flowchart" && !req["variables"].is_null() {
                options.theme_variables = Some(req["variables"].clone());
            }
            let result = naiad::render_flat_svg_with_warnings(&source, &options)?;
            json!({"kind":kind,"svg":result.svg,"warnings":result.warnings.into_iter().map(|d|d.message).collect::<Vec<_>>()})
        }
        "metrics" => {
            let palette = Theme::new(
                &ThemeConfig {
                    theme,
                    literal: true,
                    ..Default::default()
                },
                "flowchart",
                &mut vec![],
            );
            let widths: Vec<_> = list("labels")
                .iter()
                .map(|pair| {
                    TableMeasurer
                        .width(
                            &s(&pair[0]),
                            &Font {
                                family: "Arial".into(),
                                size: n(&pair[1]),
                                weight: 700,
                            },
                            Style::NONE,
                        )
                        .ceil()
                })
                .collect();
            let inks: Vec<_> = list("fills")
                .iter()
                .map(|f| f.as_str().and_then(|c| palette.ink(c)))
                .collect();
            json!({"widths":widths,"inks":inks,"fill":palette.value("mainBkg"),"stroke":palette.value("nodeBorder"),"ink":palette.value("nodeTextColor"),"line":palette.value("lineColor")})
        }
        "layout" => {
            let mut g = LayoutGraph {
                direction: Dir::parse(&s(&req["dir"])),
                spacing: LayoutSpacing {
                    node: n(&req["node"]),
                    rank: n(&req["rank"]),
                    edge: n(&req["edge"]),
                },
                ..Default::default()
            };
            for v in list("nodes") {
                g.nodes.push(LayoutNode {
                    id: s(&v[0]),
                    width: n(&v[1]),
                    height: n(&v[2]),
                    ..Default::default()
                });
            }
            for v in list("edges") {
                g.edges.push(LayoutEdge {
                    id: s(&v[0]),
                    source: s(&v[1]),
                    target: s(&v[2]),
                    min_len: 1.,
                    label: v[3].as_f64().map(|width| Size {
                        width,
                        height: n(&v[4]),
                    }),
                    ..Default::default()
                });
            }
            let m = layout(&g).map_err(|e| format!("Layout failed: {e:?}"))?;
            let mut nodes = json!({});
            let mut edges = json!({});
            for v in m.nodes {
                nodes[v.id] = json!([v.x, v.y]);
            }
            for v in m.edges {
                edges[v.id] = json!({"points":v.points.iter().map(|p|[p.x,p.y]).collect::<Vec<_>>(),"label":v.label.map(|p|[p.x,p.y])});
            }
            json!({"nodes":nodes,"edges":edges})
        }
        "bounds" => V::Array(
            list("paths")
                .iter()
                .map(|p| {
                    let b = BezPath::from_svg(&s(p)).unwrap_or_default().bounding_box();
                    json!([b.width(), b.height()])
                })
                .collect(),
        ),
        "sample" => {
            let path = BezPath::from_svg(&s(&req["path"]))?;
            let mut dist = path.perimeter(0.01) * n(&req["fraction"]);
            let mut p = kurbo::Point::ZERO;
            for segment in path.segments() {
                let len = segment.arclen(0.01);
                p = segment.eval(segment.inv_arclen(dist.min(len), 0.01));
                if dist <= len + 0.01 {
                    break;
                }
                dist -= len;
            }
            json!([p.x, p.y])
        }
        "raster" => {
            let format = s(&req["format"]);
            let img = naiad_raster::rasterize(
                &s(&req["svg"]),
                naiad::ImageFormat::from_name(&format).unwrap_or(naiad::ImageFormat::Png),
                &naiad::RasterOptions {
                    scale: n(&req["scale"]),
                    ..Default::default()
                },
                &[],
                &mut vec![],
            )?;
            let mut out = Vec::new();
            out.extend_from_slice(&img.width.to_le_bytes());
            out.extend_from_slice(&img.height.to_le_bytes());
            if format == "gif" {
                let mut reader = png::Decoder::new(std::io::Cursor::new(img.data)).read_info()?;
                let mut buf = vec![0; reader.output_buffer_size().ok_or("Frame too large")?];
                let info = reader.next_frame(&mut buf)?;
                let (w, h) = (img.width as u16, img.height as u16);
                let mut frame = match info.color_type {
                    png::ColorType::Rgba => gif::Frame::from_rgba_speed(w, h, &mut buf, 20),
                    png::ColorType::Rgb => gif::Frame::from_rgb_speed(w, h, &buf, 20),
                    _ => return Err("Unsupported frame format".into()),
                };
                frame.delay = req["delay"].as_u64().unwrap_or(10) as u16;
                let mut enc = gif::Encoder::new(Vec::new(), w, h, &[])?;
                let start = enc.get_ref().len();
                enc.write_frame(&frame)?;
                out.extend_from_slice(&enc.get_ref()[start..]);
            } else {
                out.extend(img.data)
            }
            return Ok(out);
        }
        _ => return Err("Unknown operation".into()),
    };
    Ok(serde_json::to_vec(&value)?)
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(size: usize) -> *mut u8 {
    vec![0u8; size].leak().as_mut_ptr()
}

/// # Safety
/// ptr and size must refer to the buffer just allocated by alloc.
/// Result packs pointer (low bits), length and error flag (high bit).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn invoke(ptr: *const u8, size: usize) -> u64 {
    let input = unsafe { std::slice::from_raw_parts(ptr, size) };
    let result = serde_json::from_slice(input)
        .map_err(Into::into)
        .and_then(|v| call(&v));
    let flag = (result.is_err() as u64) << 63;
    let buf = result.unwrap_or_else(|e| e.to_string().into_bytes()).leak();
    flag | ((buf.len() as u64) << 32) | buf.as_ptr() as u64
}
