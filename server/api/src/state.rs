//! Shared application state and configuration.

use sqlx::PgPool;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    /// Secret for user access/refresh JWTs.
    pub jwt_secret: Vec<u8>,
    /// Secret for short-lived room tokens (verified by the sync server).
    pub room_secret: Vec<u8>,
    /// Access token lifetime in seconds.
    pub access_ttl: usize,
    /// Room token lifetime in seconds.
    pub room_ttl: usize,
    /// Public address of this instance (`SHARE_BASE_URL`), for one whose app is
    /// opened on an address recipients of a shared note cannot reach. Share
    /// links and the URLs of uploaded files are handed out on it. None: both
    /// stay relative and each client joins them to the server it talks to.
    pub share_base_url: Option<String>,
}

/// Read `SHARE_BASE_URL`. Unset or blank means not configured. Anything else
/// must be a plain http(s) address: scheme, host and optional port, nothing
/// more. A typo then stops the rollout here and does not surface later as
/// links nobody can open. The stored value is rebuilt from the parsed URL, so
/// what clients receive always starts with `http://` or `https://`.
pub fn parse_share_base_url(raw: Option<&str>) -> anyhow::Result<Option<String>> {
    let Some(raw) = raw.map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    // The URL parser forgives "https:/host" and "https:host"; clients tell an
    // absolute link from a relative one by this exact prefix, so require it.
    let lower = raw.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        anyhow::bail!("SHARE_BASE_URL must start with http:// or https://: {raw}");
    }
    let url = reqwest::Url::parse(raw)
        .map_err(|e| anyhow::anyhow!("SHARE_BASE_URL is not a valid URL ({e}): {raw}"))?;
    if url.host_str().is_none() {
        anyhow::bail!("SHARE_BASE_URL has no host: {raw}");
    }
    if !url.username().is_empty() || url.password().is_some() {
        anyhow::bail!("SHARE_BASE_URL must not carry credentials: {raw}");
    }
    // The web app is served from the root (/shared, /assets, /api), so an
    // address with a path prefix would produce links that open the wrong page.
    if url.path() != "/" || url.query().is_some() || url.fragment().is_some() {
        anyhow::bail!("SHARE_BASE_URL must be an address with no path, query or fragment: {raw}");
    }
    Ok(Some(url.origin().ascii_serialization()))
}

impl AppState {
    pub fn from_env(pool: PgPool) -> anyhow::Result<Self> {
        let jwt_secret = std::env::var("JWT_SECRET")
            .unwrap_or_else(|_| "dev-insecure-jwt-secret".to_string())
            .into_bytes();
        let room_secret = std::env::var("ROOM_SECRET")
            .unwrap_or_else(|_| "dev-insecure-room-secret".to_string())
            .into_bytes();
        // Room tokens are verified at WebSocket connect. The TTL must outlast a
        // normal editing session so automatic reconnects still authenticate.
        let room_ttl = std::env::var("ROOM_TTL")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(8 * 60 * 60); // 8 hours
        let share_base_url = parse_share_base_url(std::env::var("SHARE_BASE_URL").ok().as_deref())?;

        Ok(Self {
            pool,
            jwt_secret,
            room_secret,
            access_ttl: 60 * 60, // 1 hour
            room_ttl,
            share_base_url,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::parse_share_base_url;

    #[test]
    fn share_base_url_unset_or_blank_is_not_configured() {
        assert_eq!(parse_share_base_url(None).unwrap(), None);
        assert_eq!(parse_share_base_url(Some("")).unwrap(), None);
        assert_eq!(parse_share_base_url(Some("   ")).unwrap(), None);
    }

    #[test]
    fn share_base_url_is_normalised_to_scheme_host_and_port() {
        for (raw, want) in [
            ("https://notes.example.com", "https://notes.example.com"),
            (" https://notes.example.com/ ", "https://notes.example.com"),
            ("HTTPS://Notes.Example.com", "https://notes.example.com"),
            ("https://notes.example.com:443", "https://notes.example.com"),
            ("http://10.0.0.5:8080", "http://10.0.0.5:8080"),
        ] {
            assert_eq!(parse_share_base_url(Some(raw)).unwrap().as_deref(), Some(want), "{raw}");
        }
    }

    #[test]
    fn share_base_url_rejects_what_cannot_be_a_link() {
        for bad in [
            "notes.example.com",
            "/shared",
            "ftp://notes.example.com",
            "javascript:alert(1)",
            "https://",
            // Forgiven by the URL parser, but not an absolute link to a client.
            "https:/notes.example.com",
            "https:notes.example.com",
            "https://user:pw@notes.example.com",
            // The app is served from the root, so a prefix cannot work.
            "https://example.com/notes",
            "https://notes.example.com//",
            "https://notes.example.com/?x=1",
            "https://notes.example.com/#top",
        ] {
            assert!(parse_share_base_url(Some(bad)).is_err(), "accepted {bad}");
        }
    }
}
