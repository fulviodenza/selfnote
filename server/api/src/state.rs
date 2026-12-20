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
    /// Public address that serves `/shared/<id>` (`SHARE_BASE_URL`), for an
    /// instance whose share links must not carry the address the app is opened
    /// on. None: share links stay relative and each client joins them to the
    /// server it is connected to.
    pub share_base_url: Option<String>,
}

/// Read `SHARE_BASE_URL`. Unset or blank means not configured. Anything else
/// must be an absolute http(s) URL with a host, so a typo stops the rollout
/// here and does not surface later as links nobody can open. Trailing slashes
/// are dropped; the result is joined with `/shared/<id>`.
pub fn parse_share_base_url(raw: Option<&str>) -> anyhow::Result<Option<String>> {
    let Some(raw) = raw.map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    let url = reqwest::Url::parse(raw)
        .map_err(|e| anyhow::anyhow!("SHARE_BASE_URL is not a valid URL ({e}): {raw}"))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        anyhow::bail!("SHARE_BASE_URL must be an http(s) URL with a host: {raw}");
    }
    if url.query().is_some() || url.fragment().is_some() {
        anyhow::bail!("SHARE_BASE_URL must not carry a query or fragment: {raw}");
    }
    Ok(Some(raw.trim_end_matches('/').to_string()))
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
    fn share_base_url_drops_trailing_slashes_and_whitespace() {
        assert_eq!(
            parse_share_base_url(Some(" https://notes.example.com/ ")).unwrap().as_deref(),
            Some("https://notes.example.com"),
        );
        assert_eq!(
            parse_share_base_url(Some("http://10.0.0.5:8080")).unwrap().as_deref(),
            Some("http://10.0.0.5:8080"),
        );
        // A path prefix is kept: the reverse proxy in front decides what it maps to.
        assert_eq!(
            parse_share_base_url(Some("https://example.com/notes//")).unwrap().as_deref(),
            Some("https://example.com/notes"),
        );
    }

    #[test]
    fn share_base_url_rejects_what_cannot_be_a_link() {
        for bad in [
            "notes.example.com",
            "/shared",
            "ftp://notes.example.com",
            "javascript:alert(1)",
            "https://",
            "https://notes.example.com/?x=1",
            "https://notes.example.com/#top",
        ] {
            assert!(parse_share_base_url(Some(bad)).is_err(), "accepted {bad}");
        }
    }
}
