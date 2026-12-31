//! Public share links. An editor creates a link for a document; anyone with the
//! link can resolve it (no account) to receive a scoped room token and open the
//! document read-only or read-write via the sync server.

use axum::extract::{Path, State};
use axum::Json;
use chrono::{DateTime, Duration, Utc};
use selfnote_common::{RoomClaims, RoomMode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::{ApiResult, AppError};
use crate::state::AppState;
use crate::workspaces::member_role;

fn default_mode() -> String {
    "ro".to_string()
}

#[derive(Debug, Deserialize)]
pub struct CreateShare {
    #[serde(default = "default_mode")]
    pub mode: String,
    pub expires_in_days: Option<i64>,
}

/// The link a recipient opens. Absolute when the instance has a public address
/// (`SHARE_BASE_URL`); otherwise relative, and the client joins it to the
/// server it is connected to.
fn share_url(base: Option<&str>, id: Uuid) -> String {
    match base {
        Some(base) => format!("{base}/shared/{id}"),
        None => format!("/shared/{id}"),
    }
}

#[derive(Debug, Serialize)]
pub struct ShareInfo {
    pub id: Uuid,
    pub doc_id: Uuid,
    pub mode: String,
    pub url: String,
    // Always present so the analytics fields don't have to be optional on the
    // clients — a freshly created share is simply 0 / never-viewed.
    pub view_count: i64,
    pub last_viewed_at: Option<DateTime<Utc>>,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Path(doc_id): Path<Uuid>,
    Json(body): Json<CreateShare>,
) -> ApiResult<Json<ShareInfo>> {
    let mode = match body.mode.as_str() {
        "ro" | "rw" => body.mode.as_str(),
        _ => return Err(AppError::BadRequest("mode must be 'ro' or 'rw'".into())),
    };

    require_editor(&state, doc_id, user.id).await?;

    let expires: Option<DateTime<Utc>> = body.expires_in_days.map(|d| Utc::now() + Duration::days(d));

    let row: (Uuid,) =
        sqlx::query_as("insert into shares (doc_id, mode, expires_at) values ($1, $2, $3) returning id")
            .bind(doc_id)
            .bind(mode)
            .bind(expires)
            .fetch_one(&state.pool)
            .await?;

    Ok(Json(ShareInfo {
        id: row.0,
        doc_id,
        mode: mode.to_string(),
        url: share_url(state.share_base_url.as_deref(), row.0),
        view_count: 0,
        last_viewed_at: None,
    }))
}

#[derive(Debug, Serialize)]
pub struct ResolvedShare {
    pub doc_id: Uuid,
    pub mode: String,
    /// Room token the visitor uses to open the document via the sync server.
    pub token: String,
    pub expires_in: usize,
}

/// Resolve a share link (no authentication) into a scoped room token.
pub async fn resolve(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<ResolvedShare>> {
    let mut tx = state.pool.begin().await?;
    let row: Option<(Uuid, String, Option<DateTime<Utc>>)> =
        sqlx::query_as("select doc_id, mode, expires_at from shares where id = $1 for update")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    let (doc_id, mode, expires) = row.ok_or(AppError::NotFound)?;
    if let Some(exp) = expires {
        if exp < Utc::now() {
            return Err(AppError::NotFound);
        }
    }

    // Record exactly one view for this successful resolve.
    sqlx::query("insert into share_views (share_id) values ($1)")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("update shares set view_count = view_count + 1, last_viewed_at = now() where id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let room_mode = if mode == "rw" {
        RoomMode::ReadWrite
    } else {
        RoomMode::ReadOnly
    };
    let now = Utc::now().timestamp() as usize;
    let claims = RoomClaims {
        doc: doc_id.to_string(),
        sub: format!("share:{id}"),
        mode: room_mode,
        exp: now + state.room_ttl,
    };
    let token = selfnote_common::sign(&claims, &state.room_secret)
        .map_err(|e| AppError::Other(anyhow::anyhow!("share token sign: {e}")))?;

    Ok(Json(ResolvedShare {
        doc_id,
        mode,
        token,
        expires_in: state.room_ttl,
    }))
}

#[derive(Debug, Serialize)]
pub struct ShareAnalytics {
    pub id: Uuid,
    pub doc_id: Uuid,
    pub mode: String,
    pub url: String,
    pub view_count: i64,
    pub last_viewed_at: Option<DateTime<Utc>>,
    pub expires_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

type ShareRow = (
    Uuid,
    Uuid,
    String,
    i64,
    Option<DateTime<Utc>>,
    Option<DateTime<Utc>>,
    DateTime<Utc>,
);

fn share_analytics(row: ShareRow, base: Option<&str>) -> ShareAnalytics {
    let (id, doc_id, mode, view_count, last_viewed_at, expires_at, created_at) = row;
    ShareAnalytics {
        id,
        doc_id,
        mode,
        url: share_url(base, id),
        view_count,
        last_viewed_at,
        expires_at,
        created_at,
    }
}

#[derive(Debug, Serialize)]
pub struct ShareListResponse {
    pub shares: Vec<ShareAnalytics>,
}

async fn require_editor(state: &AppState, doc_id: Uuid, user_id: Uuid) -> ApiResult<()> {
    let ws: Option<(Uuid,)> = sqlx::query_as("select workspace_id from documents where id = $1")
        .bind(doc_id)
        .fetch_optional(&state.pool)
        .await?;
    let workspace_id = ws.ok_or(AppError::NotFound)?.0;
    match member_role(state, workspace_id, user_id).await? {
        Some(r) if r != "viewer" => {}
        _ => return Err(AppError::Forbidden),
    }
    Ok(())
}

pub async fn revoke(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<axum::http::StatusCode> {
    let doc_id: Uuid = sqlx::query_scalar("select doc_id from shares where id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or(AppError::NotFound)?;
    require_editor(&state, doc_id, user.id).await?;
    sqlx::query("delete from shares where id = $1")
        .bind(id)
        .execute(&state.pool)
        .await?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}

pub async fn revoke_all(
    State(state): State<AppState>,
    user: AuthUser,
    Path(doc_id): Path<Uuid>,
) -> ApiResult<axum::http::StatusCode> {
    require_editor(&state, doc_id, user.id).await?;
    sqlx::query("delete from shares where doc_id = $1")
        .bind(doc_id)
        .execute(&state.pool)
        .await?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}

/// List every share link for a document with its analytics. Owner/editor only.
pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    Path(doc_id): Path<Uuid>,
) -> ApiResult<Json<ShareListResponse>> {
    require_editor(&state, doc_id, user.id).await?;

    let rows: Vec<ShareRow> = sqlx::query_as(
        "select id, doc_id, mode, view_count, last_viewed_at, expires_at, created_at \
         from shares where doc_id = $1 order by created_at desc",
    )
    .bind(doc_id)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(ShareListResponse {
        shares: rows
            .into_iter()
            .map(|row| share_analytics(row, state.share_base_url.as_deref()))
            .collect(),
    }))
}

/// Analytics for a single share. Owner/editor of the share's workspace only.
pub async fn analytics(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<ShareAnalytics>> {
    let row: Option<ShareRow> = sqlx::query_as(
        "select id, doc_id, mode, view_count, last_viewed_at, expires_at, created_at \
         from shares where id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await?;
    let row = row.ok_or(AppError::NotFound)?;

    require_editor(&state, row.1, user.id).await?;

    Ok(Json(share_analytics(row, state.share_base_url.as_deref())))
}

#[cfg(test)]
mod tests {
    use super::share_url;
    use uuid::Uuid;

    #[test]
    fn share_url_is_relative_without_a_public_address() {
        let id = Uuid::nil();
        assert_eq!(share_url(None, id), format!("/shared/{id}"));
    }

    #[test]
    fn share_url_is_absolute_on_the_public_address() {
        let id = Uuid::nil();
        assert_eq!(
            share_url(Some("https://notes.example.com"), id),
            format!("https://notes.example.com/shared/{id}"),
        );
    }
}
