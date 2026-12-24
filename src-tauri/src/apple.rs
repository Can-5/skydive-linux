//! Apple Calendar (CalDAV) ve Apple Contacts (CardDAV) entegrasyonu — iCloud üzerinden.
//! Linux'ta iCloud takvim ve rehberi CalDAV/CardDAV protokolüyle erişilebilir.
//! Gerekli: Apple ID + uygulama özel şifresi (app-specific password).

use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE};
use reqwest::header::HeaderName;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Apple Calendar etkinliği.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppleCalendarEvent {
    pub id: String,
    pub title: String,
    pub start: String,
    pub end: String,
    pub location: Option<String>,
    pub calendar: String,
}

/// Apple Kişi (Contact).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppleContact {
    pub id: String,
    pub first_name: String,
    pub last_name: String,
    pub emails: Vec<String>,
    pub phones: Vec<String>,
}

/// Apple servis yapılandırması.
#[derive(Debug, Clone, Deserialize)]
pub struct AppleConfig {
    pub apple_id: String,
    pub app_password: String,
    /// "calendar" veya "contacts"
    pub service: String,
}

impl AppleConfig {
    fn auth_header(&self) -> String {
        let creds = format!("{}:{}", self.apple_id, self.app_password);
        format!("Basic {}", STANDARD.encode(creds))
    }
}

/// Basit CalDAV istemcisi: takvim etiketlerini döndürür.
pub async fn caldav_list_calendars(config: &AppleConfig) -> Result<Vec<String>, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP istemcisi: {e}"))?;

    let principal_url = format!("https://caldav.icloud.com/principal/{}", config.apple_id);

    // PROPFIND principal -> calendar-home-set
    let propfind = r#"<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:current-user-principal/>
    <C:calendar-home-set/>
  </D:prop>
</D:propfind>"#;

    let resp = client
        .request(reqwest::Method::from_bytes(b"PROPFIND").unwrap(), &principal_url)
        .header(AUTHORIZATION, config.auth_header())
        .header(HeaderName::from_static("depth"), "0")
        .header(CONTENT_TYPE, "application/xml")
        .body(propfind.to_string())
        .send()
        .await
        .map_err(|e| format!("CalDAV PROPFIND: {e}"))?;

    let text = resp.text().await.map_err(|e| format!("CalDAV yanıt: {e}"))?;

    // calendar-home-set href'ini çıkar (basit string parse)
    let home_set = extract_href(&text, "calendar-home-set")
        .ok_or_else(|| "Takvim ana klasörü bulunamadı".to_string())?;

    // calendar-home-set altında takvimleri listele
    let propfind2 = r#"<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:displayname/>
    <C:calendar-data/>
  </D:prop>
</D:propfind>"#;

    let resp2 = client
        .request(reqwest::Method::from_bytes(b"PROPFIND").unwrap(), &home_set)
        .header(AUTHORIZATION, config.auth_header())
        .header(HeaderName::from_static("depth"), "1")
        .header(CONTENT_TYPE, "application/xml")
        .body(propfind2.to_string())
        .send()
        .await
        .map_err(|e| format!("CalDAV PROPFIND2: {e}"))?;

    let text2 = resp2.text().await.map_err(|e| format!("CalDAV yanıt2: {e}"))?;

    let mut calendars = Vec::new();
    for m in text2.match_indices("<D:href>") {
        let start = m.0 + "<D:href>".len();
        let end = text2[start..].find("</D:href>").unwrap_or(0);
        let href = text2[start..start + end].to_string();
        if href != home_set {
            calendars.push(href);
        }
    }

    Ok(calendars)
}

/// CalDAV'den yaklaşan etkinlikleri çeker (son 7 gün).
pub async fn caldav_fetch_events(config: &AppleConfig) -> Result<Vec<AppleCalendarEvent>, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP istemcisi: {e}"))?;

    let principal_url = format!("https://caldav.icloud.com/principal/{}", config.apple_id);

    let propfind = r#"<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <C:calendar-home-set/>
  </D:prop>
</D:propfind>"#;

    let resp = client
        .request(reqwest::Method::from_bytes(b"PROPFIND").unwrap(), &principal_url)
        .header(AUTHORIZATION, config.auth_header())
        .header(HeaderName::from_static("depth"), "0")
        .header(CONTENT_TYPE, "application/xml")
        .body(propfind.to_string())
        .send()
        .await
        .map_err(|e| format!("CaldaV PROPFIND: {e}"))?;

    let text = resp.text().await.map_err(|e| format!("CalDAV yanıt: {e}"))?;
    let home_set = extract_href(&text, "calendar-home-set")
        .ok_or_else(|| "Takvim ana klasörü bulunamadı".to_string())?;

    // Şu anki zaman aralığı (son 2 gün + sonraki 7 gün)
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let start = now - 2 * 86400;
    let end = now + 7 * 86400;

    let report = format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:time-range start="{start}" end="{end}"/>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>"#
    );

    let resp2 = client
        .request(reqwest::Method::from_bytes(b"REPORT").unwrap(), &home_set)
        .header(AUTHORIZATION, config.auth_header())
        .header(HeaderName::from_static("depth"), "1")
        .header(CONTENT_TYPE, "application/xml")
        .body(report)
        .send()
        .await
        .map_err(|e| format!("CalDAV REPORT: {e}"))?;

    let text2 = resp2.text().await.map_err(|e| format!("CalDAV REPORT yanıt: {e}"))?;

    let mut events = Vec::new();

    // Her <C:calendar-data> bloğu ayrıştırılır (iCalendar formatı).
    for block in text2.split("<C:calendar-data>") {
        let Some(ical) = block.split("</C:calendar-data>").next() else {
            continue;
        };
        if let Some(event) = parse_ical_event(ical) {
            events.push(event);
        }
    }

    events.sort_by(|a, b| a.start.cmp(&b.start));
    Ok(events)
}

/// iCalendar VEVENT bloğundan etkinlik çıkarır (basit parse).
fn parse_ical_event(ical: &str) -> Option<AppleCalendarEvent> {
    if !ical.contains("BEGIN:VEVENT") {
        return None;
    }

    let mut id = String::new();
    let mut title = String::new();
    let mut start = String::new();
    let mut end = String::new();
    let mut location = None;
    let mut calendar = String::new();

    for line in ical.lines() {
        let line = line.trim();
        if line.starts_with("UID:") {
            id = line[4..].trim().to_string();
        } else if line.starts_with("SUMMARY:") {
            title = line[8..].trim().to_string();
        } else if line.starts_with("DTSTART") {
            start = extract_ical_value(line);
        } else if line.starts_with("DTEND") {
            end = extract_ical_value(line);
        } else if line.starts_with("LOCATION:") {
            location = Some(line[9..].trim().to_string());
        }
    }

    if title.is_empty() && id.is_empty() {
        return None;
    }

    if title.is_empty() {
        title = "(başlıksız)".to_string();
    }

    Some(AppleCalendarEvent {
        id: if id.is_empty() { title.clone() } else { id },
        title,
        start,
        end,
        location,
        calendar,
    })
}

/// iCalendar DTSTART/DTEND satırından tarih değerini çıkarır.
fn extract_ical_value(line: &str) -> String {
    // DTSTART;VALUE=DATE:20240101  veya  DTSTART:20240101T120000Z
    if let Some(rest) = line.splitn(2, ':').nth(1) {
        rest.trim().to_string()
    } else {
        String::new()
    }
}

/// XML'den belirli bir etiketin ilk href'ini çıkarır (basit).
fn extract_href(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{}>", tag);
    let close = format!("</{}>", tag);
    if let Some(start) = xml.find(&open) {
        let after = &xml[start + open.len()..];
        if let Some(end) = after.find(&close) {
            let inner = &after[..end];
            // İçinde <D:href> ara
            if let Some(hs) = inner.find("<D:href>") {
                let he = &inner[hs + "<D:href>".len()..];
                if let Some(he2) = he.find("</D:href>") {
                    return Some(he[..he2].to_string());
                }
            }
        }
    }
    None
}

/// CardDAV'den kişileri çeker.
pub async fn carddav_fetch_contacts(config: &AppleConfig) -> Result<Vec<AppleContact>, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP istemcisi: {e}"))?;

    let principal_url = format!("https://contacts.icloud.com/principal/{}", config.apple_id);

    let propfind = r#"<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:prop>
    <C:addressbook-home-set/>
  </D:prop>
</D:propfind>"#;

    let resp = client
        .request(reqwest::Method::from_bytes(b"PROPFIND").unwrap(), &principal_url)
        .header(AUTHORIZATION, config.auth_header())
        .header(HeaderName::from_static("depth"), "0")
        .header(CONTENT_TYPE, "application/xml")
        .body(propfind.to_string())
        .send()
        .await
        .map_err(|e| format!("CardDAV PROPFIND: {e}"))?;

    let text = resp.text().await.map_err(|e| format!("CardDAV yanıt: {e}"))?;
    let home_set = extract_href(&text, "addressbook-home-set")
        .ok_or_else(|| "Rehber ana klasörü bulunamadı".to_string())?;

    // Address book'ları listele
    let propfind2 = r#"<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:prop>
    <D:displayname/>
  </D:prop>
</D:propfind>"#;

    let resp2 = client
        .request(reqwest::Method::from_bytes(b"PROPFIND").unwrap(), &home_set)
        .header(AUTHORIZATION, config.auth_header())
        .header(HeaderName::from_static("depth"), "1")
        .header(CONTENT_TYPE, "application/xml")
        .body(propfind2.to_string())
        .send()
        .await
        .map_err(|e| format!("CardDAV PROPFIND2: {e}"))?;

    let text2 = resp2.text().await.map_err(|e| format!("CardDAV yanıt2: {e}"))?;

    let mut address_books = Vec::new();
    for m in text2.match_indices("<D:href>") {
        let start = m.0 + "<D:href>".len();
        let end = text2[start..].find("</D:href>").unwrap_or(0);
        let href = text2[start..start + end].to_string();
        if href != home_set {
            address_books.push(href);
        }
    }

    if address_books.is_empty() {
        return Ok(Vec::new());
    }

    // İlk address book'tan vCard'ları çek (addressbook-query)
    let report = r#"<?xml version="1.0" encoding="utf-8"?>
<C:addressbook-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:prop>
    <D:getcontenttype/>
    <C:address-data/>
  </D:prop>
</C:addressbook-query>"#;

    let mut contacts = Vec::new();
    for ab in address_books {
        let resp3 = client
            .request(reqwest::Method::from_bytes(b"REPORT").unwrap(), &ab)
            .header(AUTHORIZATION, config.auth_header())
            .header(HeaderName::from_static("depth"), "1")
            .header(CONTENT_TYPE, "application/xml")
            .body(report.to_string())
            .send()
            .await
            .map_err(|e| format!("CardDAV REPORT: {e}"))?;

        let text3 = resp3.text().await.map_err(|e| format!("CardDAV REPORT yanıt: {e}"))?;

        for block in text3.split("<C:address-data>") {
            let Some(vcard) = block.split("</C:address-data>").next() else {
                continue;
            };
            if let Some(contact) = parse_vcard(vcard) {
                contacts.push(contact);
            }
        }
    }

    contacts.sort_by(|a, b| a.last_name.cmp(&b.last_name));
    Ok(contacts)
}

/// vCard bloğundan kişi çıkarır.
fn parse_vcard(vcard: &str) -> Option<AppleContact> {
    if !vcard.contains("BEGIN:VCARD") {
        return None;
    }

    let mut id = String::new();
    let mut first_name = String::new();
    let mut last_name = String::new();
    let mut emails = Vec::new();
    let mut phones = Vec::new();

    for line in vcard.lines() {
        let line = line.trim();
        if line.starts_with("UID:") {
            id = line[4..].trim().to_string();
        } else if line.starts_with("FN:") {
            let fn_ = line[3..].trim();
            let parts: Vec<&str> = fn_.split_whitespace().collect();
            if parts.len() >= 2 {
                first_name = parts[0].to_string();
                last_name = parts[1..].join(" ");
            } else if !parts.is_empty() {
                first_name = parts[0].to_string();
            }
        } else if line.starts_with("N:") {
            // N:Last;First;;;
            let n_parts: Vec<&str> = line[2..].split(';').collect();
            if n_parts.len() >= 2 {
                last_name = n_parts[0].trim().to_string();
                first_name = n_parts[1].trim().to_string();
            }
        } else if line.starts_with("EMAIL") {
            if let Some(val) = line.splitn(2, ':').nth(1) {
                let v = val.trim().to_string();
                if !v.is_empty() && !emails.contains(&v) {
                    emails.push(v);
                }
            }
        } else if line.starts_with("TEL") {
            if let Some(val) = line.splitn(2, ':').nth(1) {
                let v = val.trim().to_string();
                if !v.is_empty() && !phones.contains(&v) {
                    phones.push(v);
                }
            }
        }
    }

    if first_name.is_empty() && last_name.is_empty() && emails.is_empty() {
        return None;
    }

    if id.is_empty() {
        id = format!("{}{}", first_name, last_name);
    }

    Some(AppleContact {
        id,
        first_name,
        last_name,
        emails,
        phones,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_simple_vcard() {
        let vcard = "BEGIN:VCARD\nUID:123\nFN:Ali Veli\nN:Veli;Ali;;;\nEMAIL:ali@example.com\nTEL:+905551234\nEND:VCARD";
        let c = parse_vcard(vcard).unwrap();
        assert_eq!(c.first_name, "Ali");
        assert_eq!(c.last_name, "Veli");
        assert_eq!(c.emails, vec!["ali@example.com"]);
        assert_eq!(c.phones, vec!["+905551234"]);
    }

    #[test]
    fn parse_ical_event_basic() {
        let ical = "BEGIN:VEVENT\nUID:evt-1\nSUMMARY:Toplantı\nDTSTART:20240115T100000Z\nDTEND:20240115T110000Z\nLOCATION:Ofis\nEND:VEVENT";
        let e = parse_ical_event(ical).unwrap();
        assert_eq!(e.title, "Toplantı");
        assert_eq!(e.id, "evt-1");
        assert_eq!(e.location, Some("Ofis".to_string()));
    }
}
