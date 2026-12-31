//! Vaults: encrypted page trees. This server stores who may open a vault and
//! the sealed bytes of its documents. It never sees a passphrase, a key, a
//! name, a title or any content, so everything here is bookkeeping around
//! opaque base64 and bytea. Integration tokens have no vault access.
pub mod objects;
use crate::auth::{AuthKind, AuthUser};
use crate::error::{ApiResult, AppError};
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::{DateTime, Utc};
use selfnote_common::{RoomMode, VaultRoomClaims};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

fn interactive(user: &AuthUser) -> ApiResult<Uuid> {
    if user.kind != AuthKind::Jwt {
        return Err(AppError::Forbidden);
    }
    Ok(user.id)
}

fn bad(msg: &str) -> AppError {
    AppError::BadRequest(msg.into())
}

/// Base64 of between `min` and `max` bytes.
fn blob(value: &str, min: usize, max: usize) -> bool {
    value.len() <= max * 4 / 3 + 4
        && STANDARD
            .decode(value)
            .is_ok_and(|b| b.len() >= min && b.len() <= max)
}

/// A sealed box: ephemeral key (32), nonce (24), ciphertext and tag (16+).
fn sealed(value: &str) -> bool {
    blob(value, 32 + 24 + 16 + 1, 16_384)
}

async fn role_of(state: &AppState, vault: Uuid, user: Uuid) -> ApiResult<String> {
    sqlx::query_scalar("select role from vault_members where vault_id = $1 and user_id = $2")
        .bind(vault)
        .bind(user)
        .fetch_optional(&state.pool)
        .await?
        .ok_or(AppError::NotFound)
}

async fn writer(state: &AppState, vault: Uuid, user: Uuid) -> ApiResult<()> {
    match role_of(state, vault, user).await?.as_str() {
        "viewer" => Err(AppError::Forbidden),
        _ => Ok(()),
    }
}

/* ------------------------------------------------------------- keyring --- */

#[derive(Serialize, Deserialize, sqlx::FromRow)]
#[serde(deny_unknown_fields)]
pub struct Keyring {
    public_key: String,
    salt: String,
    wrapped_private: String,
    recovery_wrapped: String,
}

pub async fn get_keys(State(state): State<AppState>, user: AuthUser) -> ApiResult<Json<Keyring>> {
    let row = sqlx::query_as(
        "select public_key, salt, wrapped_private, recovery_wrapped from user_keys where user_id = $1",
    )
    .bind(interactive(&user)?)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

/// Create the keyring, or replace its wraps (a new passphrase, a new recovery
/// key). The public key is fixed once set: every vault key is sealed to it.
pub async fn put_keys(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<Keyring>,
) -> ApiResult<StatusCode> {
    let id = interactive(&user)?;
    if !blob(&body.public_key, 32, 32)
        || !blob(&body.salt, 16, 16)
        || !blob(&body.wrapped_private, 24 + 32 + 16, 256)
        || !blob(&body.recovery_wrapped, 24 + 32 + 16, 256)
    {
        return Err(bad("invalid keyring"));
    }
    let done = sqlx::query(
        "insert into user_keys (user_id, public_key, salt, wrapped_private, recovery_wrapped)
         values ($1, $2, $3, $4, $5)
         on conflict (user_id) do update set salt = excluded.salt,
           wrapped_private = excluded.wrapped_private,
           recovery_wrapped = excluded.recovery_wrapped, updated_at = now()
         where user_keys.public_key = excluded.public_key",
    )
    .bind(id)
    .bind(&body.public_key)
    .bind(&body.salt)
    .bind(&body.wrapped_private)
    .bind(&body.recovery_wrapped)
    .execute(&state.pool)
    .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::Conflict("the key pair cannot be replaced".into()));
    }
    Ok(StatusCode::NO_CONTENT)
}

/// The way out when both the passphrase and the recovery key are lost: drop
/// the key pair, every vault this account owns and every membership.
pub async fn reset_keys(State(state): State<AppState>, user: AuthUser) -> ApiResult<StatusCode> {
    let id = interactive(&user)?;
    let mut tx = state.pool.begin().await?;
    sqlx::query("delete from vaults where owner_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from vault_members where user_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from user_keys where user_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct Lookup {
    email: String,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Recipient {
    user_id: Uuid,
    email: String,
    public_key: String,
}

/// The public key to seal a vault key to, by account email.
pub async fn lookup_key(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<Lookup>,
) -> ApiResult<Json<Recipient>> {
    interactive(&user)?;
    let row = sqlx::query_as(
        "select u.id as user_id, u.email, k.public_key from users u
         join user_keys k on k.user_id = u.id where lower(u.email) = lower($1)",
    )
    .bind(q.email.trim())
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

/* -------------------------------------------------------------- vaults --- */

#[derive(Serialize, sqlx::FromRow)]
pub struct Summary {
    id: Uuid,
    owner_email: String,
    role: String,
    /// The vault's current epoch and the one this member's bundle was sealed at.
    epoch: i32,
    key_epoch: i32,
    meta: String,
    sealed_key: String,
    members: i64,
    updated_at: DateTime<Utc>,
}

pub async fn list(State(state): State<AppState>, user: AuthUser) -> ApiResult<Json<Vec<Summary>>> {
    let rows = sqlx::query_as(
        "select v.id, u.email as owner_email, m.role, v.epoch, m.epoch as key_epoch, v.meta,
                m.sealed_key, v.updated_at,
                (select count(*) from vault_members x where x.vault_id = v.id) as members
         from vault_members m
         join vaults v on v.id = m.vault_id
         join users u on u.id = v.owner_id
         where m.user_id = $1 order by v.created_at",
    )
    .bind(interactive(&user)?)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Create {
    id: Uuid,
    meta: String,
    sealed_key: String,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<Create>,
) -> ApiResult<StatusCode> {
    let owner = interactive(&user)?;
    if !blob(&body.meta, 24 + 16 + 1, 4096) || !sealed(&body.sealed_key) {
        return Err(bad("invalid vault"));
    }
    let mut tx = state.pool.begin().await?;
    let has_keys: bool =
        sqlx::query_scalar("select exists(select 1 from user_keys where user_id = $1)")
            .bind(owner)
            .fetch_one(&mut *tx)
            .await?;
    if !has_keys {
        return Err(bad("set up a vault passphrase first"));
    }
    sqlx::query("insert into vaults (id, owner_id, meta) values ($1, $2, $3)")
        .bind(body.id)
        .bind(owner)
        .bind(&body.meta)
        .execute(&mut *tx)
        .await
        .map_err(|e| match e {
            sqlx::Error::Database(d) if d.is_unique_violation() => {
                AppError::Conflict("vault exists".into())
            }
            e => e.into(),
        })?;
    sqlx::query(
        "insert into vault_members (vault_id, user_id, role, sealed_key, epoch)
         values ($1, $2, 'owner', $3, 1)",
    )
    .bind(body.id)
    .bind(owner)
    .bind(&body.sealed_key)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Member {
    user_id: Uuid,
    email: String,
    display_name: String,
    role: String,
    public_key: String,
    epoch: i32,
}

#[derive(Serialize)]
pub struct Detail {
    id: Uuid,
    role: String,
    epoch: i32,
    meta: String,
    members: Vec<Member>,
    /// Sealed bytes held for this vault: documents only.
    bytes: i64,
    docs: i64,
}

pub async fn get(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Detail>> {
    let me = interactive(&user)?;
    let role = role_of(&state, id, me).await?;
    let (epoch, meta): (i32, String) =
        sqlx::query_as("select epoch, meta from vaults where id = $1")
            .bind(id)
            .fetch_one(&state.pool)
            .await?;
    let members = sqlx::query_as(
        "select m.user_id, u.email, u.display_name, m.role, k.public_key, m.epoch
         from vault_members m join users u on u.id = m.user_id
         join user_keys k on k.user_id = m.user_id
         where m.vault_id = $1 order by (m.role = 'owner') desc, u.email",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await?;
    let (bytes, docs): (i64, i64) = sqlx::query_as(
        "select coalesce(sum(n), 0)::bigint, count(distinct doc_id) from (
           select doc_id, octet_length(data) as n from vault_updates where vault_id = $1
           union all
           select doc_id, octet_length(data) from vault_snapshots where vault_id = $1
           union all select doc_id, octet_length(data) from vault_objects where vault_id = $1) t",
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(Detail { id, role, epoch, meta, members, bytes, docs }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Patch {
    meta: String,
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<Patch>,
) -> ApiResult<StatusCode> {
    writer(&state, id, interactive(&user)?).await?;
    if !blob(&body.meta, 24 + 16 + 1, 4096) {
        return Err(bad("invalid vault"));
    }
    sqlx::query("update vaults set meta = $2, updated_at = now() where id = $1")
        .bind(id)
        .bind(&body.meta)
        .execute(&state.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let done = sqlx::query("delete from vaults where id = $1 and owner_id = $2")
        .bind(id)
        .bind(interactive(&user)?)
        .execute(&state.pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

/* ------------------------------------------------------------- members --- */

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Invite {
    user_id: Uuid,
    role: String,
    sealed_key: String,
    /// The epoch the bundle was sealed at. Must be the vault's current one.
    epoch: i32,
}

fn member_role(role: &str) -> ApiResult<()> {
    if role == "editor" || role == "viewer" {
        Ok(())
    } else {
        Err(bad("role must be editor or viewer"))
    }
}

/// The vault row, locked, for the owner. Membership and key changes all take
/// this lock, so an invite cannot slip a stale bundle past a rotation.
async fn owned_for_update(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    vault: Uuid,
    owner: Uuid,
) -> ApiResult<i32> {
    let row: Option<(Uuid, i32)> =
        sqlx::query_as("select owner_id, epoch from vaults where id = $1 for update")
            .bind(vault)
            .fetch_optional(&mut **tx)
            .await?;
    match row {
        Some((o, epoch)) if o == owner => Ok(epoch),
        Some(_) => Err(AppError::Forbidden),
        None => Err(AppError::NotFound),
    }
}

pub async fn invite(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<Invite>,
) -> ApiResult<StatusCode> {
    let owner = interactive(&user)?;
    member_role(&body.role)?;
    if !sealed(&body.sealed_key) {
        return Err(bad("invalid sealed key"));
    }
    let mut tx = state.pool.begin().await?;
    let epoch = owned_for_update(&mut tx, id, owner).await?;
    if body.epoch != epoch {
        return Err(AppError::Conflict("the vault key changed, try again".into()));
    }
    let added = sqlx::query(
        "insert into vault_members (vault_id, user_id, role, sealed_key, epoch)
         select $1, k.user_id, $3, $4, $5 from user_keys k where k.user_id = $2
         on conflict do nothing",
    )
    .bind(id)
    .bind(body.user_id)
    .bind(&body.role)
    .bind(&body.sealed_key)
    .bind(epoch)
    .execute(&mut *tx)
    .await?;
    if added.rows_affected() == 0 {
        return Err(AppError::Conflict("already a member, or no vault keys yet".into()));
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RolePatch {
    role: String,
}

pub async fn set_role(
    State(state): State<AppState>,
    user: AuthUser,
    Path((id, member)): Path<(Uuid, Uuid)>,
    Json(body): Json<RolePatch>,
) -> ApiResult<StatusCode> {
    let owner = interactive(&user)?;
    member_role(&body.role)?;
    let mut tx = state.pool.begin().await?;
    owned_for_update(&mut tx, id, owner).await?;
    let done = sqlx::query(
        "update vault_members set role = $3 where vault_id = $1 and user_id = $2 and role <> 'owner'",
    )
    .bind(id)
    .bind(member)
    .bind(&body.role)
    .execute(&mut *tx)
    .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// A member walks away. The owner cannot: they delete the vault instead.
pub async fn leave(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let done = sqlx::query(
        "delete from vault_members where vault_id = $1 and user_id = $2 and role <> 'owner'",
    )
    .bind(id)
    .bind(interactive(&user)?)
    .execute(&state.pool)
    .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SealedFor {
    user_id: Uuid,
    sealed_key: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rotate {
    /// The new epoch: exactly one past the current one.
    epoch: i32,
    #[serde(default)]
    remove: Vec<Uuid>,
    /// A fresh bundle for every member who stays, the owner included.
    keys: Vec<SealedFor>,
    /// The name, sealed again under the new key.
    meta: String,
}

/// Start a new key epoch, optionally removing members in the same step. The
/// removal and the new bundles land together or not at all, so there is no
/// moment where a removed member still holds the current key.
pub async fn rotate(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<Rotate>,
) -> ApiResult<StatusCode> {
    let owner = interactive(&user)?;
    if !blob(&body.meta, 24 + 16 + 1, 4096) || body.keys.iter().any(|k| !sealed(&k.sealed_key)) {
        return Err(bad("invalid rotation"));
    }
    if body.remove.contains(&owner) {
        return Err(bad("the owner cannot be removed"));
    }
    let mut tx = state.pool.begin().await?;
    let epoch = owned_for_update(&mut tx, id, owner).await?;
    if body.epoch != epoch + 1 {
        return Err(AppError::Conflict("the vault key changed, try again".into()));
    }
    let removed = sqlx::query("delete from vault_members where vault_id = $1 and user_id = any($2)")
        .bind(id)
        .bind(&body.remove)
        .execute(&mut *tx)
        .await?;
    if removed.rows_affected() != body.remove.len() as u64 {
        return Err(AppError::NotFound);
    }
    let staying: Vec<Uuid> =
        sqlx::query_scalar("select user_id from vault_members where vault_id = $1")
            .bind(id)
            .fetch_all(&mut *tx)
            .await?;
    let staying: HashSet<Uuid> = staying.into_iter().collect();
    let given: HashSet<Uuid> = body.keys.iter().map(|k| k.user_id).collect();
    if staying != given || given.len() != body.keys.len() {
        return Err(AppError::Conflict("the member list changed, try again".into()));
    }
    for k in &body.keys {
        sqlx::query(
            "update vault_members set sealed_key = $3, epoch = $4 where vault_id = $1 and user_id = $2",
        )
        .bind(id)
        .bind(k.user_id)
        .bind(&k.sealed_key)
        .bind(body.epoch)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query("update vaults set epoch = $2, meta = $3, updated_at = now() where id = $1")
        .bind(id)
        .bind(body.epoch)
        .bind(&body.meta)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ----------------------------------------------------------- documents --- */

#[derive(Deserialize)]
pub struct Since {
    #[serde(default)]
    since: i64,
}

#[derive(Serialize, Default)]
pub struct DocContent {
    /// `[upto, base64]` when a snapshot newer than `since` exists.
    #[serde(skip_serializing_if = "Option::is_none")]
    snapshot: Option<(i64, String)>,
    /// `[seq, base64]`, in order.
    updates: Vec<(i64, String)>,
}

#[derive(Serialize)]
pub struct Content {
    docs: BTreeMap<Uuid, DocContent>,
    /// Pass back as `since` next time.
    last: i64,
}

/// Everything sealed in a vault that changed after `since`, for the device to
/// search and export. Live editing goes through the sync server instead.
pub async fn content(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(q): Query<Since>,
) -> ApiResult<Json<Content>> {
    role_of(&state, id, interactive(&user)?).await?;
    // One snapshot of the tables, so a compaction between the two reads cannot
    // hide updates that the snapshot we already read does not cover.
    let mut tx = state.pool.begin().await?;
    sqlx::query("set transaction isolation level repeatable read, read only")
        .execute(&mut *tx)
        .await?;
    let snaps: Vec<(Uuid, i64, Vec<u8>)> = sqlx::query_as(
        "select doc_id, upto, data from vault_snapshots where vault_id = $1 and upto > $2",
    )
    .bind(id)
    .bind(q.since)
    .fetch_all(&mut *tx)
    .await?;
    let updates: Vec<(Uuid, i64, Vec<u8>)> = sqlx::query_as(
        "select doc_id, seq, data from vault_updates where vault_id = $1 and seq > $2 order by seq",
    )
    .bind(id)
    .bind(q.since)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    let mut docs: BTreeMap<Uuid, DocContent> = BTreeMap::new();
    let mut last = q.since;
    for (doc, upto, data) in snaps {
        last = last.max(upto);
        docs.entry(doc).or_default().snapshot = Some((upto, STANDARD.encode(data)));
    }
    for (doc, seq, data) in updates {
        last = last.max(seq);
        docs.entry(doc).or_default().updates.push((seq, STANDARD.encode(data)));
    }
    Ok(Json(Content { docs, last }))
}

/// Delete a page for good (emptying the vault's trash).
pub async fn delete_doc(
    State(state): State<AppState>,
    user: AuthUser,
    Path((id, doc)): Path<(Uuid, Uuid)>,
) -> ApiResult<StatusCode> {
    writer(&state, id, interactive(&user)?).await?;
    if doc == id {
        return Err(bad("the tree cannot be deleted"));
    }
    let mut tx = state.pool.begin().await?;
    sqlx::query("delete from vault_objects where vault_id = $1 and doc_id = $2")
        .bind(id).bind(doc).execute(&mut *tx).await?;
    sqlx::query("delete from vault_updates where vault_id = $1 and doc_id = $2")
        .bind(id)
        .bind(doc)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from vault_snapshots where vault_id = $1 and doc_id = $2")
        .bind(id)
        .bind(doc)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
pub struct RoomToken {
    token: String,
    mode: &'static str,
    expires_in: usize,
}

/// One token admits the caller to every document room of the vault. The sync
/// server checks membership again on connect and on each write.
pub async fn room_token(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<RoomToken>> {
    let me = interactive(&user)?;
    let mode = match role_of(&state, id, me).await?.as_str() {
        "viewer" => RoomMode::ReadOnly,
        _ => RoomMode::ReadWrite,
    };
    let claims = VaultRoomClaims {
        vault: id.to_string(),
        sub: me.to_string(),
        mode,
        exp: Utc::now().timestamp() as usize + state.room_ttl,
    };
    let token = selfnote_common::sign(&claims, &state.room_secret)
        .map_err(|e| AppError::Other(anyhow::anyhow!("room token sign: {e}")))?;
    Ok(Json(RoomToken {
        token,
        mode: if mode == RoomMode::ReadOnly { "ro" } else { "rw" },
        expires_in: state.room_ttl,
    }))
}

/* ------------------------------------------------------- v1 (import) --- */

#[derive(Serialize, sqlx::FromRow)]
pub struct V1Summary {
    id: Uuid,
    owned: bool,
}

pub async fn v1_list(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<Vec<V1Summary>>> {
    let rows = sqlx::query_as(
        "select v.id, v.owner_id = $1 as owned from vaults_v1 v
         where v.owner_id = $1 or exists
         (select 1 from vault_members_v1 where vault_id = v.id and user_id = $1)
         order by v.updated_at desc",
    )
    .bind(interactive(&user)?)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Serialize, sqlx::FromRow)]
pub struct V1Snapshot {
    revision: i32,
    salt: String,
    ciphertext: String,
}

pub async fn v1_get(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<V1Snapshot>> {
    let row = sqlx::query_as(
        "select revision, salt, ciphertext from vaults_v1 v where id = $1 and (owner_id = $2
         or exists (select 1 from vault_members_v1 where vault_id = $1 and user_id = $2))",
    )
    .bind(id)
    .bind(interactive(&user)?)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

/// Drop a v1 vault once it has been imported: the whole vault for its owner,
/// only their own membership for anyone else.
pub async fn v1_delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let me = interactive(&user)?;
    let owned = sqlx::query("delete from vaults_v1 where id = $1 and owner_id = $2")
        .bind(id)
        .bind(me)
        .execute(&state.pool)
        .await?;
    if owned.rows_affected() == 0 {
        let left = sqlx::query("delete from vault_members_v1 where vault_id = $1 and user_id = $2")
            .bind(id)
            .bind(me)
            .execute(&state.pool)
            .await?;
        if left.rows_affected() == 0 {
            return Err(AppError::NotFound);
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blob_bounds() {
        let key = STANDARD.encode([7u8; 32]);
        assert!(blob(&key, 32, 32));
        assert!(!blob(&key, 33, 64));
        assert!(!blob(&STANDARD.encode([7u8; 33]), 32, 32));
        assert!(!blob("not base64!", 1, 64));
        // An oversized value is refused before it is decoded.
        assert!(!blob(&"A".repeat(1_000_000), 1, 64));
    }

    #[test]
    fn sealed_box_needs_key_nonce_and_tag() {
        assert!(!sealed(&STANDARD.encode([0u8; 72])));
        assert!(sealed(&STANDARD.encode([0u8; 120])));
    }
}
