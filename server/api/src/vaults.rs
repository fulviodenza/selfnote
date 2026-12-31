//! Opaque, revisioned snapshots. Integration tokens have no vault access.
use crate::auth::{AuthKind, AuthUser};
use crate::error::{ApiResult, AppError};
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

fn interactive(user: AuthUser) -> ApiResult<Uuid> {
    if user.kind != AuthKind::Jwt {
        return Err(AppError::Forbidden);
    }
    Ok(user.id)
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Summary {
    id: Uuid,
    owner: String,
    owned: bool,
    revision: i32,
}

pub async fn list(State(state): State<AppState>, user: AuthUser) -> ApiResult<Json<Vec<Summary>>> {
    let rows = sqlx::query_as(
        "select v.id, u.email as owner, v.owner_id = $1 as owned, v.revision
         from vaults v join users u on v.owner_id = u.id
         where v.owner_id = $1 or exists
         (select 1 from vault_members where vault_id = v.id and user_id = $1)
         order by v.updated_at desc",
    )
    .bind(interactive(user)?)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Snapshot {
    revision: i32,
    salt: String,
    ciphertext: String,
    members: Vec<String>,
}

pub async fn get(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Snapshot>> {
    let row = sqlx::query_as(
        "select revision, salt, ciphertext,
         array(select u.email from vault_members m join users u on m.user_id = u.id
               where m.vault_id = v.id and v.owner_id = $2 order by u.email) as members
         from vaults v where id = $1 and (owner_id = $2 or exists
         (select 1 from vault_members where vault_id = $1 and user_id = $2))",
    )
    .bind(id)
    .bind(interactive(user)?)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Write {
    id: Uuid,
    revision: i32,
    salt: String,
    ciphertext: String,
    remove: Option<String>,
}

impl Write {
    fn validate(&self) -> ApiResult<()> {
        if self.revision < 1
            || self.ciphertext.len() > 1_500_000
            || !STANDARD.decode(&self.salt).is_ok_and(|s| s.len() == 16)
            || !STANDARD
                .decode(&self.ciphertext)
                .is_ok_and(|s| s.len() > 24 + 16)
        {
            return Err(AppError::BadRequest("invalid vault envelope".into()));
        }
        Ok(())
    }
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<Write>,
) -> ApiResult<StatusCode> {
    let owner = interactive(user)?;
    body.validate()?;
    if body.revision != 1 || body.remove.is_some() {
        return Err(AppError::BadRequest("invalid initial revision".into()));
    }
    sqlx::query("insert into vaults(id, owner_id, salt, ciphertext) values ($1,$2,$3,$4)")
        .bind(body.id)
        .bind(owner)
        .bind(body.salt)
        .bind(body.ciphertext)
        .execute(&state.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn save(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<Write>,
) -> ApiResult<StatusCode> {
    let actor = interactive(user)?;
    body.validate()?;
    if body.id != id {
        return Err(AppError::BadRequest("vault ID mismatch".into()));
    }
    let mut tx = state.pool.begin().await?;
    // Serialize writes and membership changes. A stale writer must never restore
    // an old key or overwrite a concurrent edit.
    let (owner, revision, salt): (Uuid, i32, String) =
        sqlx::query_as("select owner_id, revision, salt from vaults where id = $1 for update")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(AppError::NotFound)?;
    if actor != owner {
        let member: bool = sqlx::query_scalar(
            "select exists(select 1 from vault_members where vault_id=$1 and user_id=$2)",
        )
        .bind(id)
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
        if !member || body.remove.is_some() || body.salt != salt {
            return Err(AppError::Forbidden);
        }
    }
    if body.revision - 1 != revision {
        return Err(AppError::Conflict("vault changed on another device".into()));
    }
    if let Some(email) = body.remove {
        if body.salt == salt {
            return Err(AppError::BadRequest(
                "rotate the vault key when removing a member".into(),
            ));
        }
        let removed = sqlx::query("delete from vault_members where vault_id=$1 and user_id=(select id from users where email=$2)")
            .bind(id).bind(email).execute(&mut *tx).await?;
        if removed.rows_affected() != 1 {
            return Err(AppError::NotFound);
        }
    }
    sqlx::query(
        "update vaults set revision=$2, salt=$3, ciphertext=$4, updated_at=now() where id=$1",
    )
    .bind(id)
    .bind(body.revision)
    .bind(body.salt)
    .bind(body.ciphertext)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Invite {
    email: String,
}

pub async fn invite(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<Invite>,
) -> ApiResult<StatusCode> {
    let owner = interactive(user)?;
    let result = sqlx::query(
        "insert into vault_members(vault_id,user_id)
         select v.id,u.id from vaults v cross join users u
         where v.id=$1 and v.owner_id=$2 and u.email=$3 and u.id<>v.owner_id
         on conflict do nothing",
    )
    .bind(id)
    .bind(owner)
    .bind(body.email.trim())
    .execute(&state.pool)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
