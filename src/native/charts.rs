//! Lower structured chart data into the existing chart backends.
use super::*;
use std::fmt::Write;

fn caption(s: &str) -> Result<String> {
    let text = label(s)?;
    if text.contains(['"', ';']) || text.contains("%%") {
        return Err("Avoid double quotes, semicolons and %% inside chart labels".into());
    }
    Ok(text)
}
pub(super) fn draw(kind: &str, lines: &[(usize, Vec<&str>)], theme: &str) -> Result<Drawing> {
    let mut result = match kind {
        "sequence" => "sequenceDiagram",
        "bar" | "line" => "xychart",
        _ => kind,
    }
    .to_owned();
    let mut names = vec![];
    let mut values = vec![];
    let mut count = 0;
    let (mut low, mut high) = (0_f64, 0_f64);
    for (line, words) in lines {
        let mut parse = || -> Result<()> {
            let t = words.as_slice();
            match (kind, t) {
                ("sequence", ["actor", key, s]) => {
                    write!(result, "\nparticipant {} as {}", id(key)?, caption(s)?).unwrap();
                }
                ("sequence", [a, arrow @ ("->" | "=>"), b, s]) => {
                    let op = if *arrow == "->" { "->>" } else { "-->>" };
                    write!(result, "\n{}{op}{}: {}", id(a)?, id(b)?, caption(s)?).unwrap();
                    count += 1;
                }
                ("sequence", _) => return Err("Use actor ID \"Name\" or A -> B \"Message\"".into()),
                (_, ["title", s]) if result.find('\n').is_none() => {
                    let title = caption(s)?;
                    if matches!(kind, "bar" | "line") {
                        write!(result, "\ntitle \"{title}\"").unwrap()
                    } else {
                        write!(result, "\ntitle {title}").unwrap()
                    }
                }
                ("timeline", [when, event]) => {
                    let when = caption(when)?;
                    let event = caption(event)?;
                    if when.contains(':') || event.contains(':') {
                        return Err("Avoid colons in timeline entries".into());
                    }
                    write!(result, "\n{when} : {event}").unwrap();
                    count += 1;
                }
                ("pie" | "bar" | "line", [s, number]) => {
                    let name = caption(s)?;
                    let value = number
                        .parse::<f64>()
                        .ok()
                        .filter(|n| n.is_finite() && n.abs() <= 1e15)
                        .ok_or("Expected a finite number up to 10¹⁵")?;
                    if kind == "pie" {
                        if value <= 0. {
                            return Err("Slice values must be positive".into());
                        }
                        write!(result, "\n\"{name}\" : {value}").unwrap();
                    } else {
                        low = low.min(value);
                        high = high.max(value);
                        names.push(format!("\"{name}\""));
                        values.push(value.to_string());
                    }
                    count += 1;
                }
                ("timeline", _) => return Err("Use \"Date\" \"Event\"".into()),
                _ => return Err("Use \"Category\" 42 or start with title \"Name\"".into()),
            }
            Ok(())
        };
        parse().map_err(|e| format!("Line {line}: {e}"))?;
    }
    if count == 0 {
        return Err(format!("Add data to your {kind} diagram"));
    }
    if !names.is_empty() {
        write!(result, "\nx-axis [{}]", names.join(", ")).unwrap();
        if kind == "bar" {
            if high == low {
                high = 1.;
            }
            write!(result, "\ny-axis {low} --> {high}").unwrap();
        }
        write!(result, "\n{kind} [{}]", values.join(", ")).unwrap();
    }
    crate::mermaid(&result, theme)
}
