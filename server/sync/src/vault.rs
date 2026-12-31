//! Vault rooms: documents sealed on the client.
//!
//! The server cannot merge what it cannot read, so these rooms do not speak
//! the Yjs sync protocol. A room is an ordered log: a client says the last
//! sequence it has, gets the rest, and from then on appends sealed updates
//! that the server numbers, stores and relays. Clients fold the log into a
//! sealed snapshot now and then, and the server prunes what it covers.
//!
//! Wire format, lib0 varints throughout (see `protocol`):
//!
//!   client to server
//!     0 hello      [since]
//!     1 update     [tag] [bytes]
//!     2 awareness  [bytes]
//!     3 snapshot   [upto] [bytes]
//!   server to client
//!     0 snapshot   [upto] [bytes]
//!     1 update     [seq] [bytes]
//!     2 awareness  [bytes]
//!     3 ack        [tag] [seq]
//!     4 ready      [last]
//!     5 denied
//!
//! One lock per room orders "store, then relay", so every connection sees
//! sequences rising, and a client that names `upto` in a snapshot really has
//! every update up to it.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use dashmap::DashMap;
use futures::{SinkExt, StreamExt};
use selfnote_common::VaultRoomClaims;
use sqlx::PgPool;
use tokio::sync::mpsc::{self, UnboundedSender};
use uuid::Uuid;

use crate::protocol::{read_var_u8_array, read_var_uint, write_var_u8_array, write_var_uint};

pub const C_HELLO: u64 = 0;
pub const C_UPDATE: u64 = 1;
pub const C_AWARENESS: u64 = 2;
pub const C_SNAPSHOT: u64 = 3;

pub const S_SNAPSHOT: u64 = 0;
pub const S_UPDATE: u64 = 1;
pub const S_AWARENESS: u64 = 2;
pub const S_ACK: u64 = 3;
pub const S_READY: u64 = 4;
pub const S_DENIED: u64 = 5;

/// One sealed update. A page's whole first save arrives as one, so this is
/// generous; the socket itself caps a message a little above the snapshot.
const MAX_UPDATE: usize = 8 * 1024 * 1024;
const MAX_SNAPSHOT: usize = 32 * 1024 * 1024;
const MAX_AWARENESS: usize = 64 * 1024;
/// How often a live socket's membership is checked again.
const RECHECK: Duration = Duration::from_secs(15);

static NEXT_CONN_ID: AtomicU64 = AtomicU64::new(1);

fn frame(kind: u64, number: Option<u64>, bytes: Option<&[u8]>) -> Vec<u8> {
    let mut m = Vec::with_capacity(bytes.map_or(0, |b| b.len()) + 12);
    write_var_uint(&mut m, kind);
    if let Some(n) = number {
        write_var_uint(&mut m, n);
    }
    if let Some(b) = bytes {
        write_var_u8_array(&mut m, b);
    }
    m
}

fn ack(tag: u64, seq: u64) -> Vec<u8> {
    let mut m = frame(S_ACK, Some(tag), None);
    write_var_uint(&mut m, seq);
    m
}

/// What a client may send.
#[derive(Debug, PartialEq)]
pub enum Incoming<'a> {
    Hello { since: u64 },
    Update { tag: u64, data: &'a [u8] },
    Awareness { data: &'a [u8] },
    Snapshot { upto: u64, data: &'a [u8] },
}

pub fn parse(buf: &[u8]) -> Option<Incoming<'_>> {
    let mut pos = 0;
    let msg = match read_var_uint(buf, &mut pos)? {
        C_HELLO => Incoming::Hello { since: read_var_uint(buf, &mut pos)? },
        C_UPDATE => Incoming::Update {
            tag: read_var_uint(buf, &mut pos)?,
            data: read_var_u8_array(buf, &mut pos)?,
        },
        C_AWARENESS => Incoming::Awareness { data: read_var_u8_array(buf, &mut pos)? },
        C_SNAPSHOT => Incoming::Snapshot {
            upto: read_var_uint(buf, &mut pos)?,
            data: read_var_u8_array(buf, &mut pos)?,
        },
        _ => return None,
    };
    // Trailing bytes mean a client and server that disagree on the format.
    (pos == buf.len()).then_some(msg)
}

pub struct VaultRoom {
    conns: Mutex<HashMap<u64, UnboundedSender<Vec<u8>>>>,
    /// Last sealed awareness frame from each connection, replayed to joiners.
    awareness: Mutex<HashMap<u64, Vec<u8>>>,
    /// Orders "store, then relay" and the backlog a joiner is sent.
    order: tokio::sync::Mutex<()>,
}

impl VaultRoom {
    fn new() -> Self {
        Self {
            conns: Mutex::new(HashMap::new()),
            awareness: Mutex::new(HashMap::new()),
            order: tokio::sync::Mutex::new(()),
        }
    }

    fn relay(&self, from: u64, msg: &[u8]) {
        for (id, tx) in self.conns.lock().unwrap().iter() {
            if *id != from {
                let _ = tx.send(msg.to_vec());
            }
        }
    }

    /// Remove a connection; true when the room is now empty.
    fn leave(&self, id: u64) -> bool {
        self.awareness.lock().unwrap().remove(&id);
        let mut conns = self.conns.lock().unwrap();
        conns.remove(&id);
        conns.is_empty()
    }
}

#[derive(Default)]
pub struct VaultRooms {
    map: DashMap<(Uuid, Uuid), Arc<VaultRoom>>,
}

impl VaultRooms {
    fn get_or_create(&self, key: (Uuid, Uuid)) -> Arc<VaultRoom> {
        self.map.entry(key).or_insert_with(|| Arc::new(VaultRoom::new())).clone()
    }

    fn remove_if_empty(&self, key: (Uuid, Uuid)) {
        self.map.remove_if(&key, |_, room| room.conns.lock().unwrap().is_empty());
    }
}

async fn role(pool: &PgPool, vault: Uuid, user: Uuid) -> Option<String> {
    sqlx::query_scalar("select role from vault_members where vault_id = $1 and user_id = $2")
        .bind(vault)
        .bind(user)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    Path((vault, doc)): Path<(Uuid, Uuid)>,
    Query(params): Query<HashMap<String, String>>,
    State(server): State<crate::Shared>,
) -> Response {
    let Some(pool) = server.cfg.pool.clone() else {
        return (StatusCode::SERVICE_UNAVAILABLE, "vaults need a database").into_response();
    };
    // A vault room always needs a token, even where anonymous document rooms
    // are allowed: the user id in it is what membership is checked against.
    let claims = params
        .get("token")
        .and_then(|t| selfnote_common::verify::<VaultRoomClaims>(t, &server.cfg.room_secret).ok());
    let Some(user) = claims
        .filter(|c| c.vault == vault.to_string())
        .and_then(|c| Uuid::parse_str(&c.sub).ok())
    else {
        return (StatusCode::UNAUTHORIZED, "invalid room token").into_response();
    };
    if role(&pool, vault, user).await.is_none() {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_message_size(MAX_SNAPSHOT + 1024)
        .max_frame_size(MAX_SNAPSHOT + 1024)
        .on_upgrade(move |socket| handle_socket(socket, server, pool, vault, doc, user))
}

async fn handle_socket(
    socket: WebSocket,
    server: crate::Shared,
    pool: PgPool,
    vault: Uuid,
    doc: Uuid,
    user: Uuid,
) {
    let key = (vault, doc);
    let room = server.vault_rooms.get_or_create(key);
    let conn_id = NEXT_CONN_ID.fetch_add(1, Ordering::Relaxed);
    let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();
    let (mut sink, mut stream) = socket.split();
    let writer = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if sink.send(Message::Binary(msg)).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    let mut joined = false;
    let mut recheck = tokio::time::interval(RECHECK);
    recheck.tick().await; // the first tick is immediate, and we just checked
    loop {
        let msg = tokio::select! {
            _ = recheck.tick() => {
                if role(&pool, vault, user).await.is_none() {
                    let _ = tx.send(frame(S_DENIED, None, None));
                    break;
                }
                continue;
            }
            next = stream.next() => match next {
                Some(Ok(Message::Binary(data))) => data,
                Some(Ok(Message::Close(_))) | Some(Err(_)) | None => break,
                Some(Ok(_)) => continue,
            },
        };
        let Some(incoming) = parse(&msg) else {
            tracing::debug!(conn_id, "malformed vault frame");
            break;
        };
        let keep = match incoming {
            Incoming::Hello { since } if !joined => {
                joined = true;
                hello(&room, &pool, key, conn_id, &tx, since).await
            }
            Incoming::Hello { .. } => true,
            _ if !joined => false,
            Incoming::Update { tag, data } => {
                update(&room, &pool, key, user, conn_id, &tx, tag, data).await
            }
            Incoming::Awareness { data } => {
                if data.len() <= MAX_AWARENESS {
                    let msg = frame(S_AWARENESS, None, Some(data));
                    room.awareness.lock().unwrap().insert(conn_id, msg.clone());
                    room.relay(conn_id, &msg);
                }
                true
            }
            Incoming::Snapshot { upto, data } => {
                snapshot(&room, &pool, key, user, &tx, upto, data).await
            }
        };
        if !keep {
            break;
        }
    }

    let empty = room.leave(conn_id);
    drop(tx);
    // Let the writer flush a last "denied" before the socket closes.
    let _ = tokio::time::timeout(Duration::from_secs(2), writer).await;
    if empty {
        server.vault_rooms.remove_if_empty(key);
    }
}

/// Send the joiner what it is missing, then add it to the room. Both happen
/// under the room lock, so nothing can be stored between the backlog it gets
/// and the first update relayed to it.
async fn hello(
    room: &VaultRoom,
    pool: &PgPool,
    (vault, doc): (Uuid, Uuid),
    conn_id: u64,
    tx: &UnboundedSender<Vec<u8>>,
    since: u64,
) -> bool {
    let _order = room.order.lock().await;
    let since = i64::try_from(since).unwrap_or(i64::MAX);
    let loaded = async {
        let snap: Option<(i64, Vec<u8>)> = sqlx::query_as(
            "select upto, data from vault_snapshots where vault_id = $1 and doc_id = $2 and upto > $3",
        )
        .bind(vault)
        .bind(doc)
        .bind(since)
        .fetch_optional(pool)
        .await?;
        let from = snap.as_ref().map_or(since, |(upto, _)| *upto);
        let updates: Vec<(i64, Vec<u8>)> = sqlx::query_as(
            "select seq, data from vault_updates where vault_id = $1 and doc_id = $2 and seq > $3 order by seq",
        )
        .bind(vault)
        .bind(doc)
        .bind(from)
        .fetch_all(pool)
        .await?;
        Ok::<_, sqlx::Error>((snap, updates))
    }
    .await;
    let (snap, updates) = match loaded {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!(%vault, %doc, "vault backlog failed: {e}");
            return false;
        }
    };
    let mut last = since;
    if let Some((upto, data)) = snap {
        last = last.max(upto);
        let _ = tx.send(frame(S_SNAPSHOT, Some(upto as u64), Some(&data)));
    }
    for (seq, data) in updates {
        last = last.max(seq);
        let _ = tx.send(frame(S_UPDATE, Some(seq as u64), Some(&data)));
    }
    let _ = tx.send(frame(S_READY, Some(last as u64), None));
    for a in room.awareness.lock().unwrap().values() {
        let _ = tx.send(a.clone());
    }
    room.conns.lock().unwrap().insert(conn_id, tx.clone());
    true
}

#[allow(clippy::too_many_arguments)]
async fn update(
    room: &VaultRoom,
    pool: &PgPool,
    (vault, doc): (Uuid, Uuid),
    user: Uuid,
    conn_id: u64,
    tx: &UnboundedSender<Vec<u8>>,
    tag: u64,
    data: &[u8],
) -> bool {
    if data.is_empty() || data.len() > MAX_UPDATE {
        return false;
    }
    let _order = room.order.lock().await;
    // Membership is part of the insert: a viewer, or a member removed since
    // this socket opened, appends nothing however fresh the token is.
    let stored: Result<Option<i64>, sqlx::Error> = sqlx::query_scalar(
        "insert into vault_updates (vault_id, doc_id, author, data)
         select $1, $2, $3, $4 where exists (select 1 from vault_members
           where vault_id = $1 and user_id = $3 and role in ('owner', 'editor'))
         returning seq",
    )
    .bind(vault)
    .bind(doc)
    .bind(user)
    .bind(data)
    .fetch_optional(pool)
    .await;
    match stored {
        Ok(Some(seq)) => {
            let _ = tx.send(ack(tag, seq as u64));
            room.relay(conn_id, &frame(S_UPDATE, Some(seq as u64), Some(data)));
            true
        }
        Ok(None) => {
            let _ = tx.send(frame(S_DENIED, None, None));
            false
        }
        Err(e) => {
            // Not acknowledged, so the client keeps the update and sends it
            // again on its next connection.
            tracing::warn!(%vault, %doc, "vault update not stored: {e}");
            false
        }
    }
}

/// Replace the log up to `upto` with one sealed state.
async fn snapshot(
    room: &VaultRoom,
    pool: &PgPool,
    (vault, doc): (Uuid, Uuid),
    user: Uuid,
    tx: &UnboundedSender<Vec<u8>>,
    upto: u64,
    data: &[u8],
) -> bool {
    if data.is_empty() || data.len() > MAX_SNAPSHOT {
        return false;
    }
    let Ok(upto) = i64::try_from(upto) else {
        return false;
    };
    let _order = room.order.lock().await;
    let done = async {
        let mut t = pool.begin().await?;
        let writer: bool = sqlx::query_scalar(
            "select exists (select 1 from vault_members
               where vault_id = $1 and user_id = $2 and role in ('owner', 'editor'))",
        )
        .bind(vault)
        .bind(user)
        .fetch_one(&mut *t)
        .await?;
        if !writer {
            return Ok(None);
        }
        // `upto` must be a sequence this document really has. Sequences are
        // global, so an invented high one would make the snapshot claim
        // updates that do not exist yet, and later joiners would skip them.
        let real: bool = sqlx::query_scalar(
            "select exists (select 1 from vault_updates
               where vault_id = $1 and doc_id = $2 and seq = $3)",
        )
        .bind(vault)
        .bind(doc)
        .bind(upto)
        .fetch_one(&mut *t)
        .await?;
        if !real {
            return Ok(Some(false));
        }
        sqlx::query(
            "insert into vault_snapshots (vault_id, doc_id, upto, data) values ($1, $2, $3, $4)
             on conflict (vault_id, doc_id) do update
               set upto = excluded.upto, data = excluded.data, updated_at = now()",
        )
        .bind(vault)
        .bind(doc)
        .bind(upto)
        .bind(data)
        .execute(&mut *t)
        .await?;
        sqlx::query("delete from vault_updates where vault_id = $1 and doc_id = $2 and seq <= $3")
            .bind(vault)
            .bind(doc)
            .bind(upto)
            .execute(&mut *t)
            .await?;
        t.commit().await?;
        Ok::<_, sqlx::Error>(Some(true))
    }
    .await;
    match done {
        // A stale snapshot (someone else compacted first) is simply dropped.
        Ok(Some(_)) => true,
        Ok(None) => {
            let _ = tx.send(frame(S_DENIED, None, None));
            false
        }
        Err(e) => {
            tracing::warn!(%vault, %doc, "vault snapshot not stored: {e}");
            true
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn client(kind: u64, number: Option<u64>, bytes: Option<&[u8]>) -> Vec<u8> {
        frame(kind, number, bytes)
    }

    #[test]
    fn parses_every_client_frame() {
        assert_eq!(parse(&client(C_HELLO, Some(0), None)), Some(Incoming::Hello { since: 0 }));
        assert_eq!(
            parse(&client(C_HELLO, Some(1 << 40), None)),
            Some(Incoming::Hello { since: 1 << 40 })
        );
        assert_eq!(
            parse(&client(C_UPDATE, Some(7), Some(b"sealed"))),
            Some(Incoming::Update { tag: 7, data: b"sealed" })
        );
        assert_eq!(
            parse(&client(C_AWARENESS, None, Some(b"a"))),
            Some(Incoming::Awareness { data: b"a" })
        );
        assert_eq!(
            parse(&client(C_SNAPSHOT, Some(300), Some(b"state"))),
            Some(Incoming::Snapshot { upto: 300, data: b"state" })
        );
    }

    #[test]
    fn rejects_unknown_truncated_and_padded_frames() {
        assert_eq!(parse(&[]), None);
        assert_eq!(parse(&client(9, Some(1), None)), None);
        let mut cut = client(C_UPDATE, Some(1), Some(b"sealed"));
        cut.pop();
        assert_eq!(parse(&cut), None);
        let mut padded = client(C_HELLO, Some(1), None);
        padded.push(0);
        assert_eq!(parse(&padded), None);
        // A length that runs past the buffer.
        assert_eq!(parse(&[C_AWARENESS as u8, 0x7f, 1, 2]), None);
    }

    #[test]
    fn ack_carries_tag_then_sequence() {
        let m = ack(5, 1_000_000);
        let mut pos = 0;
        assert_eq!(read_var_uint(&m, &mut pos), Some(S_ACK));
        assert_eq!(read_var_uint(&m, &mut pos), Some(5));
        assert_eq!(read_var_uint(&m, &mut pos), Some(1_000_000));
        assert_eq!(pos, m.len());
    }

    #[test]
    fn relay_skips_the_sender_and_leave_reports_empty() {
        let room = VaultRoom::new();
        let (a, mut a_rx) = mpsc::unbounded_channel();
        let (b, mut b_rx) = mpsc::unbounded_channel();
        room.conns.lock().unwrap().insert(1, a);
        room.conns.lock().unwrap().insert(2, b);
        room.relay(1, b"x");
        assert!(a_rx.try_recv().is_err());
        assert_eq!(b_rx.try_recv().unwrap(), b"x");
        assert!(!room.leave(1));
        assert!(room.leave(2));
    }
}
