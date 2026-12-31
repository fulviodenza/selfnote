use super::*;

pub async fn expire(pool: sqlx::PgPool) {
    loop {
        if let Err(e) = sqlx::query("delete from vault_objects where kind='history' and created_at <= now() - interval '30 days'")
            .execute(&pool).await {
            tracing::warn!("vault history cleanup failed: {e}");
        }
        tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Upload {
    id: Uuid,
    kind: String,
    data: String,
}

pub async fn put(
    State(state): State<AppState>,
    user: AuthUser,
    Path((vault, doc)): Path<(Uuid, Uuid)>,
    Json(body): Json<Upload>,
) -> ApiResult<StatusCode> {
    let actor = interactive(&user)?;
    if vault == doc || !matches!(body.kind.as_str(), "file" | "history") {
        return Err(bad("invalid vault object"));
    }
    let bytes = STANDARD
        .decode(body.data)
        .map_err(|_| bad("invalid ciphertext"))?;
    if !(45..=16 * 1024 * 1024).contains(&bytes.len()) {
        return Err(bad("invalid ciphertext size"));
    }
    let epoch = i32::from_be_bytes(bytes[..4].try_into().unwrap());
    // Test membership and epoch in the same statement as the append.
    let inserted = sqlx::query(
        "insert into vault_objects(vault_id,doc_id,id,kind,data)
         select v.id,$2,$3,$4,$5 from vaults v join vault_members m on m.vault_id=v.id
         where v.id=$1 and m.user_id=$6 and m.role in ('owner','editor') and v.epoch=$7
         on conflict do nothing",
    )
    .bind(vault)
    .bind(doc)
    .bind(body.id)
    .bind(body.kind)
    .bind(bytes)
    .bind(actor)
    .bind(epoch)
    .execute(&state.pool)
    .await?;
    if inserted.rows_affected() == 0 {
        writer(&state, vault, actor).await?;
        return Err(AppError::Conflict(
            "vault key changed or object already exists".into(),
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Checkpoint {
    id: Uuid,
    created_at: DateTime<Utc>,
}

pub async fn history(
    State(state): State<AppState>,
    user: AuthUser,
    Path((vault, doc)): Path<(Uuid, Uuid)>,
) -> ApiResult<Json<Vec<Checkpoint>>> {
    role_of(&state, vault, interactive(&user)?).await?;
    Ok(Json(sqlx::query_as("select id,created_at from vault_objects where vault_id=$1 and doc_id=$2 and kind='history' and created_at > now() - interval '30 days' order by created_at desc")
        .bind(vault).bind(doc).fetch_all(&state.pool).await?))
}

pub async fn get(
    State(state): State<AppState>,
    user: AuthUser,
    Path((vault, doc, id)): Path<(Uuid, Uuid, Uuid)>,
) -> ApiResult<Json<String>> {
    let data: Vec<u8> = sqlx::query_scalar(
        "select data from vault_objects o join vault_members m using(vault_id)
         where o.vault_id=$1 and o.doc_id=$2 and o.id=$3 and m.user_id=$4
           and (kind='file' or created_at > now() - interval '30 days')",
    )
    .bind(vault)
    .bind(doc)
    .bind(id)
    .bind(interactive(&user)?)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(STANDARD.encode(data)))
}
