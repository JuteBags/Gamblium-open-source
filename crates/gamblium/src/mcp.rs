//! `gamblium-cli mcp [session]`: the same browser for agents that cannot run a terminal, over the
//! Model Context Protocol (JSON-RPC, one message a line, on standard input and output).
//!
//! It is a thin door to `gamblium-cli`: every call becomes a command line and goes through the same
//! checks (`sessions::cli_may`: the owner's yes for their own windows) and the same agent log.
//! Six tools, not one for each command: a list of tools is read by the model on every turn.

use crate::sessions;
use serde_json::{json, Value};
use std::io::{BufRead, Write};

const PROTOCOL: &str = "2025-06-18";
/// The session used when none is named; made at the first call if it is not there.
const DEFAULT_SESSION: &str = "mcp-agent";

const INSTRUCTIONS: &str = "A real browser with no window. browser_open a page: its answer lists what can be clicked, each with a ref (ref_12). Act with browser_act and that ref; read again with browser_read after the page changes. Everything else (uploads, downloads, network rules, traces, video, PDF, sign-ins) is a command: browser_help lists them, browser_command runs one.";

fn tools() -> Value {
    let tab = json!({ "type": "integer", "description": "tab id; the tab showing if left out" });
    json!([
        {
            "name": "browser_open", "description": "Open an address in a new tab (or in `tab`), wait for it, and list what can be clicked or filled.",
            "inputSchema": { "type": "object", "properties": { "url": { "type": "string" }, "tab": tab }, "required": ["url"] }
        },
        {
            "name": "browser_read", "description": "Read the page. what=interactive: links, buttons and fields with refs; tree: everything with roles and refs; text: the visible text.",
            "inputSchema": { "type": "object", "properties": { "what": { "type": "string", "enum": ["interactive", "tree", "text"] }, "ref": { "type": "string", "description": "only this part (tree)" }, "max": { "type": "integer", "description": "characters, 20000 if left out" }, "tab": tab } }
        },
        {
            "name": "browser_act", "description": "Act on an element by ref. fill sets any field (text, select, checkbox: true/false); press sends a key such as Enter or Control+a; wait waits for text to appear.",
            "inputSchema": { "type": "object", "properties": { "action": { "type": "string", "enum": ["click", "fill", "press", "hover", "scroll", "wait"] }, "ref": { "type": "string" }, "value": { "type": "string", "description": "what to fill, the key to press, the text to wait for, or up/down to scroll" }, "real": { "type": "boolean", "description": "real mouse or keyboard input, for sites that ignore script" }, "tab": tab }, "required": ["action"] }
        },
        {
            "name": "browser_screenshot", "description": "A picture of the page.",
            "inputSchema": { "type": "object", "properties": { "full": { "type": "boolean", "description": "the whole page, not only the visible part" }, "ref": { "type": "string", "description": "one element" }, "tab": tab } }
        },
        {
            "name": "browser_command", "description": "Run any browser command, e.g. command=route args={\"url\":\"/api\",\"status\":500}. browser_help says what there is.",
            "inputSchema": { "type": "object", "properties": { "command": { "type": "string" }, "args": { "type": "object" } }, "required": ["command"] }
        },
        {
            "name": "browser_help", "description": "The names of all commands by group, or how one is used.",
            "inputSchema": { "type": "object", "properties": { "command": { "type": "string" } } }
        }
    ])
}

/// A value as the command line would have it. Lists become a,b,c; nothing else is nested, except
/// headers, which route also takes as JSON.
fn word(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().map(word).collect::<Vec<_>>().join(","),
        other => other.to_string(),
    }
}

/// The command line a tool call stands for (without the session).
fn command_of(tool: &str, a: &Value) -> Result<Vec<String>, String> {
    let text = |k: &str| a[k].as_str().filter(|s| !s.is_empty());
    let mut out: Vec<String> = Vec::new();
    let mut put = |k: &str, v: &Value| {
        if !v.is_null() {
            out.push(format!("{k}={}", word(v)));
        }
    };
    match tool {
        "browser_open" => {
            put("url", &a["url"]);
            put("tab", &a["tab"]);
            put("wait", &json!(true));
            out.insert(0, if a["tab"].is_null() { "open" } else { "navigate" }.into());
        }
        "browser_read" => {
            let what = text("what").unwrap_or("interactive");
            put("tab", &a["tab"]);
            put("max", &json!(a["max"].as_u64().unwrap_or(20000)));
            if what != "text" {
                put("ref", &a["ref"]);
                if what == "interactive" {
                    put("filter", &json!("interactive"));
                }
            }
            out.insert(0, if what == "text" { "text" } else { "tree" }.into());
        }
        "browser_act" => {
            let action = text("action").ok_or("action is missing")?;
            put("tab", &a["tab"]);
            put("ref", &a["ref"]);
            let key = match action {
                "click" | "hover" => None,
                "fill" => Some("value"),
                "press" => Some("key"),
                "scroll" => Some("direction"),
                "wait" => Some("text"),
                other => return Err(format!("no action '{other}'")),
            };
            if let Some(k) = key {
                if a["value"].is_null() && !(action == "scroll" && !a["ref"].is_null()) {
                    return Err(format!("{action} needs value"));
                }
                put(k, &a["value"]);
            }
            if matches!(action, "click" | "press" | "scroll") {
                put("real", &a["real"]);
            }
            out.insert(0, action.into());
        }
        "browser_screenshot" => {
            put("tab", &a["tab"]);
            put("ref", &a["ref"]);
            put("full", &a["full"]);
            // Seen by a model: small enough to send, still easy to read.
            put("format", &json!("jpeg"));
            put("quality", &json!(70));
            out.insert(0, "screenshot".into());
        }
        "browser_command" => {
            let command = text("command").ok_or("command is missing")?;
            if command.contains(['=', ' ']) || command.starts_with('-') || command == "then" {
                return Err("command is one command's name; its arguments go in args".into());
            }
            for (k, v) in a["args"].as_object().into_iter().flatten() {
                put(k, v);
            }
            out.insert(0, command.into());
        }
        "browser_help" => out.push("help".into()),
        other => return Err(format!("no tool '{other}'")),
    }
    Ok(out)
}

/// `help`'s answer made short: names by group, or one command.
fn help_text(answer: &Value, command: Option<&str>) -> Result<String, String> {
    let ops = answer["ops"].as_object().ok_or("the browser gave no list")?;
    if let Some(c) = command {
        let op = ops.get(c).ok_or_else(|| format!("no command '{c}'"))?;
        return Ok(format!("{c} {}\n{}", op["args"].as_str().unwrap_or(""), op["about"].as_str().unwrap_or("")));
    }
    let mut groups: Vec<(String, Vec<&str>)> = Vec::new();
    for (name, op) in ops {
        let g = op["group"].as_str().unwrap_or("").to_owned();
        match groups.iter_mut().find(|(n, _)| *n == g) {
            Some((_, names)) => names.push(name),
            None => groups.push((g, vec![name])),
        }
    }
    Ok(groups.iter().map(|(g, n)| format!("{g}: {}", n.join(", "))).collect::<Vec<_>>().join("\n"))
}

/// One command in the session, through the same door as the terminal.
fn run(session: &str, line: &[String]) -> Result<Value, String> {
    let mut args = vec![session.to_owned()];
    args.extend_from_slice(line);
    sessions::cli_may(&args)?;
    sessions::command(&args)
}

fn call(session: &str, ready: &mut bool, tool: &str, a: &Value) -> Result<Vec<Value>, String> {
    let line = command_of(tool, a)?;
    if !*ready {
        // Only the default session is made: a name given by hand and not found is a mistake to hear of.
        if session == DEFAULT_SESSION && !sessions::exists(session) {
            sessions::command(&["create".into(), session.into()])?;
        }
        *ready = true;
    }
    let mut answer = run(session, &line)?;
    if answer["ok"] == false {
        return Err(serde_json::to_string(&answer).unwrap_or_default());
    }
    if tool == "browser_help" {
        return help_text(&answer, a["command"].as_str()).map(|t| vec![json!({ "type": "text", "text": t })]);
    }
    let mut content = Vec::new();
    let pictures: Vec<String> = answer["dataUrl"].as_str().map(str::to_owned).into_iter().chain(answer["parts"].as_array().into_iter().flatten().filter_map(|p| p.as_str().map(str::to_owned))).collect();
    for p in &pictures {
        if let Some((mime, data)) = p.strip_prefix("data:").and_then(|r| r.split_once(";base64,")).filter(|(m, _)| m.starts_with("image/")) {
            content.push(json!({ "type": "image", "mimeType": mime, "data": data }));
        }
    }
    if let Some(o) = answer.as_object_mut() {
        o.remove("dataUrl");
        o.remove("parts");
    }
    // A page is text: given as it is, not inside JSON where every line break costs two characters.
    let page = |v: &Value| v["tree"].as_str().or(v["text"].as_str()).map(str::to_owned);
    match tool {
        "browser_read" => content.push(json!({ "type": "text", "text": page(&answer).unwrap_or_else(|| answer.to_string()) })),
        "browser_open" => {
            let t = &answer["tab"];
            let mut said = format!("tab {}: {} ({})", t["id"], t["title"].as_str().unwrap_or(""), t["url"].as_str().unwrap_or(""));
            if let Some(h) = answer["hint"].as_str() {
                said += &format!("\n{h}");
            }
            let read = run(session, &["tree".into(), format!("tab={}", t["id"]), "filter=interactive".into(), "max=12000".into()]);
            match read.as_ref().ok().and_then(page) {
                Some(p) => said += &format!("\n{p}"),
                None => said += "\nThe page could not be read yet: browser_read tries again.",
            }
            content.push(json!({ "type": "text", "text": said }));
        }
        _ => content.push(json!({ "type": "text", "text": crate::host::brief(if line.iter().any(|a| a == "then") { "run" } else { line.first().map_or("", String::as_str) }, answer).to_string() })),
    }
    Ok(content)
}

fn answer(session: &str, ready: &mut bool, msg: &Value) -> Option<Value> {
    // A message without an id wants no answer.
    let id = msg.get("id").filter(|i| !i.is_null())?.clone();
    let ok = |result: Value| json!({ "jsonrpc": "2.0", "id": id, "result": result });
    Some(match msg["method"].as_str().unwrap_or("") {
        "initialize" => ok(json!({
            "protocolVersion": msg["params"]["protocolVersion"].as_str().unwrap_or(PROTOCOL),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "gamblium", "version": env!("CARGO_PKG_VERSION") },
            "instructions": INSTRUCTIONS,
        })),
        "ping" => ok(json!({})),
        "tools/list" => ok(json!({ "tools": tools() })),
        "tools/call" => {
            let p = &msg["params"];
            match call(session, ready, p["name"].as_str().unwrap_or(""), &p["arguments"]) {
                Ok(content) => ok(json!({ "content": content })),
                Err(e) => ok(json!({ "content": [{ "type": "text", "text": e }], "isError": true })),
            }
        }
        other => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": format!("no method '{other}'") } }),
    })
}

/// Serves until standard input ends. Nothing but answers is written to standard output.
pub fn serve(session: Option<&str>) -> i32 {
    crate::launch::keep_our_output_to_ourselves();
    let session = session.unwrap_or(DEFAULT_SESSION);
    let mut ready = false;
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => answer(session, &mut ready, &msg),
            Err(e) => Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": format!("not JSON: {e}") } })),
        };
        if let Some(r) = reply {
            let mut out = std::io::stdout().lock();
            if writeln!(out, "{r}").and_then(|()| out.flush()).is_err() {
                break; // nobody listens any more
            }
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tool_calls_become_command_lines() {
        let line = |t: &str, a: Value| command_of(t, &a).map(|v| v.join(" "));
        assert_eq!(line("browser_open", json!({ "url": "https://x.org" })).unwrap(), "open url=https://x.org wait=true");
        assert_eq!(line("browser_open", json!({ "url": "https://x.org", "tab": 4 })).unwrap(), "navigate url=https://x.org tab=4 wait=true");
        assert_eq!(line("browser_read", json!({})).unwrap(), "tree max=20000 filter=interactive");
        assert_eq!(line("browser_read", json!({ "what": "text", "max": 50 })).unwrap(), "text max=50");
        assert_eq!(line("browser_act", json!({ "action": "fill", "ref": "ref_3", "value": "a b=c" })).unwrap(), "fill ref=ref_3 value=a b=c");
        assert_eq!(line("browser_act", json!({ "action": "press", "value": "Enter" })).unwrap(), "press key=Enter");
        assert!(line("browser_act", json!({ "action": "fill", "ref": "ref_3" })).is_err());
        assert_eq!(line("browser_command", json!({ "command": "route", "args": { "url": "/a", "status": 500 } })).unwrap().split(' ').count(), 3);
        assert_eq!(line("browser_command", json!({ "command": "close", "args": { "tabs": [1, 2] } })).unwrap(), "close tabs=1,2");
        assert!(line("browser_command", json!({ "command": "tabs then run" })).is_err());
        assert!(line("nothing", json!({})).is_err());
    }

    #[test]
    fn the_protocol_is_answered_without_a_browser() {
        let mut ready = false;
        let mut ask = |m: Value| answer("mcp", &mut ready, &m);
        let hello = ask(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26" } })).unwrap();
        assert_eq!(hello["result"]["protocolVersion"], "2025-03-26");
        assert!(ask(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).is_none());
        let list = ask(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).unwrap();
        assert_eq!(list["result"]["tools"].as_array().unwrap().len(), 6);
        // Read by the model on every turn: kept under about 1,000 tokens.
        assert!(list["result"]["tools"].to_string().len() < 4000, "{}", list["result"]["tools"].to_string().len());
        assert_eq!(ask(json!({ "jsonrpc": "2.0", "id": 3, "method": "nope" })).unwrap()["error"]["code"], -32601);
        let bad = ask(json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": { "name": "nope" } })).unwrap();
        assert_eq!(bad["result"]["isError"], true);
    }
}
