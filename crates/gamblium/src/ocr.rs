//! Copy text from any picture or video frame (owner, Dec 18 2026), with Windows' own on-device
//! text recognition (Windows.Media.Ocr): nothing leaves the computer, unlike Chrome's, which sends
//! the picture to Google.
//!
//! The extension sends a PNG of what is on screen (cropped to the picture, enlarged and, when
//! dark, inverted: the engine reads dark text on light best). Windows returns lines, but on code
//! and wide spacing it splits one visual line into several and returns them out of order
//! (spike: "await fetch(url);" before "const x ="). So the words are put back in reading order
//! here from their boxes: grouped into rows by their vertical middle, each row left to right,
//! with extra spaces where the gap is wide (indentation in code survives).

#[derive(Clone, Debug, PartialEq)]
pub struct Word {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// The words as lines of text in reading order.
pub fn reading_order(mut words: Vec<Word>) -> String {
    words.retain(|w| !w.text.trim().is_empty() && w.h > 0.0);
    if words.is_empty() {
        return String::new();
    }
    // Typical letter height: the median word height.
    let mut hs: Vec<f32> = words.iter().map(|w| w.h).collect();
    hs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let line_h = hs[hs.len() / 2].max(1.0);
    words.sort_by(|a, b| (a.y + a.h / 2.0).partial_cmp(&(b.y + b.h / 2.0)).unwrap());
    // Rows: a word joins the current row when its middle is within half a line of the row's.
    let mut rows: Vec<(f32, Vec<Word>)> = Vec::new();
    for w in words {
        let mid = w.y + w.h / 2.0;
        match rows.last_mut() {
            Some((m, row)) if (mid - *m).abs() <= line_h * 0.5 => {
                row.push(w);
                *m = row.iter().map(|w| w.y + w.h / 2.0).sum::<f32>() / row.len() as f32;
            }
            _ => rows.push((mid, vec![w])),
        }
    }
    // The left edge of the text block, for indentation.
    let left = rows.iter().flat_map(|(_, r)| r.iter().map(|w| w.x)).fold(f32::MAX, f32::min);
    // Width of one space: about a third of the letter height for proportional text.
    let space = line_h * 0.45;
    let mut out = Vec::with_capacity(rows.len());
    for (_, mut row) in rows {
        row.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap());
        let mut line = String::new();
        let indent = ((row[0].x - left) / space).round() as usize;
        if indent >= 2 {
            line.push_str(&" ".repeat(indent.min(40)));
        }
        let mut end = row[0].x;
        for (i, w) in row.iter().enumerate() {
            if i > 0 {
                let gap = w.x - end;
                // Touching boxes ("console." + "log(") join without a space.
                // One space inside a line: monospace text has wide gaps that are still one space.
                if gap > space * 0.35 {
                    line.push(' ');
                }
            }
            line.push_str(&digits_fixed(w.text.trim()));
            end = w.x + w.w;
        }
        out.push(line.trim_end().to_owned());
    }
    out.join("\n")
}

/// The engine reads a slashed zero as "ø": between or beside digits it is a zero.
fn digits_fixed(word: &str) -> String {
    let c: Vec<char> = word.chars().collect();
    (0..c.len())
        .map(|i| {
            let near_digit = (i > 0 && c[i - 1].is_ascii_digit()) || c.get(i + 1).is_some_and(|n| n.is_ascii_digit());
            if matches!(c[i], 'ø' | 'Ø') && near_digit { '0' } else { c[i] }
        })
        .collect()
}

/// Recognises the text in a PNG (or any picture Windows can decode).
#[cfg(windows)]
pub fn recognise(image: &[u8]) -> Result<(String, String), String> {
    use windows::Graphics::Imaging::BitmapDecoder;
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
    let e = |e: windows::core::Error| e.message().to_string();
    let stream = InMemoryRandomAccessStream::new().map_err(e)?;
    let writer = DataWriter::CreateDataWriter(&stream).map_err(e)?;
    writer.WriteBytes(image).map_err(e)?;
    writer.StoreAsync().map_err(e)?.join().map_err(e)?;
    writer.DetachStream().map_err(e)?;
    stream.Seek(0).map_err(e)?;
    let decoder = BitmapDecoder::CreateAsync(&stream).map_err(e)?.join().map_err(e)?;
    let bitmap = decoder.GetSoftwareBitmapAsync().map_err(e)?.join().map_err(e)?;
    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| "Windows has no text recognition for your languages (Settings > Time & language > Language: add the language's optical character recognition).".to_string())?;
    let max = OcrEngine::MaxImageDimension().unwrap_or(10000);
    if decoder.PixelWidth().unwrap_or(0) > max || decoder.PixelHeight().unwrap_or(0) > max {
        return Err(format!("the picture is larger than {max} pixels on a side"));
    }
    let result = engine.RecognizeAsync(&bitmap).map_err(e)?.join().map_err(e)?;
    let mut words = Vec::new();
    for line in result.Lines().map_err(e)? {
        for w in line.Words().map_err(e)? {
            let r = w.BoundingRect().map_err(e)?;
            words.push(Word { text: w.Text().map_err(e)?.to_string(), x: r.X, y: r.Y, w: r.Width, h: r.Height });
        }
    }
    let lang = engine.RecognizerLanguage().and_then(|l| l.LanguageTag()).map(|t| t.to_string()).unwrap_or_default();
    Ok((reading_order(words), lang))
}

#[cfg(not(windows))]
pub fn recognise(_image: &[u8]) -> Result<(String, String), String> {
    Err("text recognition needs Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(text: &str, x: f32, y: f32, width: f32) -> Word {
        Word { text: text.into(), x, y, w: width, h: 20.0 }
    }

    #[test]
    fn split_lines_come_back_in_reading_order() {
        // What the spike returned, with boxes: two visual lines split in four, out of order.
        let words = vec![
            w("await", 150.0, 30.0, 80.0),
            w("fetch(url);", 240.0, 30.0, 160.0),
            w("const", 20.0, 31.0, 75.0),
            w("x", 105.0, 30.0, 15.0),
            w("=", 128.0, 30.0, 14.0),
            w("log(", 135.0, 72.0, 60.0),
            w("'Gamblium", 200.0, 72.0, 140.0),
            w("OCR", 350.0, 72.0, 50.0),
            w("42", 410.0, 72.0, 30.0),
            w("console.", 20.0, 71.0, 114.0),
        ];
        assert_eq!(reading_order(words), "const x = await fetch(url);\nconsole.log( 'Gamblium OCR 42");
    }

    #[test]
    fn indentation_survives() {
        let words = vec![w("if", 20.0, 10.0, 20.0), w("(x)", 50.0, 10.0, 40.0), w("run();", 60.0, 40.0, 80.0)];
        assert_eq!(reading_order(words), "if (x)\n    run();");
    }

    #[test]
    fn slashed_zeros_beside_digits_are_zeros() {
        assert_eq!(digits_fixed("PORT=808ø"), "PORT=8080");
        assert_eq!(digits_fixed("søren"), "søren");
    }

    #[test]
    fn nothing_in_nothing_out() {
        assert_eq!(reading_order(vec![]), "");
    }
}
