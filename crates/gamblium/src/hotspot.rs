//! This computer's own Wi-Fi for the phone drop (owner, Dec 23 2026): where phone and computer
//! share no network, Windows' mobile hotspot makes one. No admin rights are needed.
//!
//! - Its name and password are the ones already in Windows' settings; nothing there is changed.
//! - `on` says whether it was ours to start: one the person had on already is never switched off.
//! - The phone reaches this computer at Windows' fixed address on that network, `ADDRESS`.

use serde_json::{json, Value};
use std::net::{Ipv4Addr, UdpSocket};
use std::time::{Duration, Instant};
use windows::Networking::Connectivity::NetworkInformation;
use windows::Networking::NetworkOperators::{
    NetworkOperatorTetheringManager as Manager, TetheringCapability, TetheringOperationStatus, TetheringOperationalState,
};

const ADDRESS: Ipv4Addr = Ipv4Addr::new(192, 168, 137, 1);

/// The network whose connection the hotspot passes on: the one in use, else any Windows allows.
fn manager() -> Result<Manager, String> {
    let mut why = TetheringCapability::Enabled;
    let mut profiles: Vec<_> = NetworkInformation::GetInternetConnectionProfile().into_iter().collect();
    if let Ok(all) = NetworkInformation::GetConnectionProfiles() {
        profiles.extend(all);
    }
    for p in &profiles {
        match Manager::GetTetheringCapabilityFromConnectionProfile(p) {
            Ok(TetheringCapability::Enabled) => {
                if let Ok(m) = Manager::CreateFromConnectionProfile(p) {
                    return Ok(m);
                }
            }
            Ok(c) => why = c,
            Err(_) => {}
        }
    }
    Err(match why {
        TetheringCapability::DisabledByGroupPolicy => "This computer's administrator has switched the hotspot off.",
        TetheringCapability::DisabledByHardwareLimitation => "This computer's Wi-Fi can't make a hotspot.",
        _ if profiles.is_empty() => "Windows needs a network connection to share before it can make a hotspot. Use your phone's hotspot instead: join it from this laptop.",
        _ => "Windows can't make a hotspot from this connection. Use your phone's hotspot instead: join it from this laptop.",
    }
    .into())
}

/// The text a phone's camera reads as "join this Wi-Fi".
pub fn wifi_code(ssid: &str, password: &str) -> String {
    let esc = |s: &str| s.chars().fold(String::new(), |mut o, c| {
        if matches!(c, '\\' | ';' | ',' | ':' | '"') {
            o.push('\\');
        }
        o.push(c);
        o
    });
    format!("WIFI:T:WPA;S:{};P:{};;", esc(ssid), esc(password))
}

/// Whether this computer holds the hotspot's address (it does once the hotspot is up).
fn has_address() -> bool {
    UdpSocket::bind((ADDRESS, 0)).is_ok()
}

fn view(m: &Manager) -> Result<Value, String> {
    let e = |e: windows::core::Error| e.message().to_string();
    let c = m.GetCurrentAccessPointConfiguration().map_err(e)?;
    let (ssid, password) = (c.Ssid().map_err(e)?.to_string(), c.Passphrase().map_err(e)?.to_string());
    Ok(json!({
        "ssid": ssid, "password": password, "address": ADDRESS.to_string(),
        "phones": m.ClientCount().unwrap_or(0), "wifi": wifi_code(&ssid, &password),
    }))
}

fn is_on(m: &Manager) -> bool {
    m.TetheringOperationalState().is_ok_and(|s| s == TetheringOperationalState::On)
}

/// Switches the hotspot on. -> (what the page shows, whether we started it).
pub fn on() -> Result<(Value, bool), String> {
    let m = manager()?;
    let ours = !is_on(&m);
    if ours {
        let r = m.StartTetheringAsync().and_then(|op| op.join()).map_err(|e| format!("Windows could not start the hotspot: {}", e.message()))?;
        match r.Status() {
            Ok(TetheringOperationStatus::Success) => {}
            Ok(TetheringOperationStatus::WiFiDeviceOff) => return Err("Wi-Fi is switched off on this laptop. Switch it on and try again.".into()),
            _ => {
                let more = r.AdditionalErrorMessage().map(|s| s.to_string()).unwrap_or_default();
                return Err(format!("Windows could not start the hotspot. {more}").trim().to_owned());
            }
        }
    }
    let until = Instant::now() + Duration::from_secs(10);
    while !has_address() {
        if Instant::now() > until {
            if ours {
                off();
            }
            return Err("The hotspot started, but this laptop got no address on it. Try again.".into());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    Ok((view(&m)?, ours))
}

/// The hotspot as it is now, or None when it is off.
pub fn now() -> Option<Value> {
    let m = manager().ok()?;
    is_on(&m).then(|| view(&m).ok()).flatten()
}

pub fn off() {
    if let Ok(m) = manager() {
        if is_on(&m) {
            let _ = m.StopTetheringAsync().and_then(|op| op.join());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wifi_code_escapes_what_the_format_uses() {
        assert_eq!(wifi_code("Laptop 5", "ab12cd34"), "WIFI:T:WPA;S:Laptop 5;P:ab12cd34;;");
        assert_eq!(wifi_code(r"a;b\c", r#"p:q,"r"#), r#"WIFI:T:WPA;S:a\;b\\c;P:p\:q\,\"r;;"#);
    }
}
