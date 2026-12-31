-- Vaults become encrypted page trees (issue #159). The snapshot vaults from
-- 0021 are kept under a _v1 name, read once by the client-side import.
alter table vault_members rename to vault_members_v1;
alter table vaults rename to vaults_v1;
alter index vault_owner rename to vault_v1_owner;
alter index vault_member_user rename to vault_v1_member_user;

-- One key pair per person. The private key never arrives in the clear: it is
-- wrapped under a key derived from the vault passphrase and, a second time,
-- under the recovery key. All values are base64 text.
create table user_keys (
    user_id uuid primary key references users(id) on delete cascade,
    public_key text not null,
    salt text not null,
    wrapped_private text not null,
    recovery_wrapped text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table vaults (
    id uuid primary key,
    owner_id uuid not null references users(id) on delete cascade,
    -- The key epoch new writes use. A member removal starts the next one.
    epoch integer not null default 1,
    -- Sealed name and icon. The server never sees either.
    meta text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index vaults_owner on vaults(owner_id);

create table vault_members (
    vault_id uuid not null references vaults(id) on delete cascade,
    user_id uuid not null references users(id) on delete cascade,
    role text not null check (role in ('owner', 'editor', 'viewer')),
    -- Every epoch key of the vault, sealed to this member's public key.
    sealed_key text not null,
    epoch integer not null,
    added_at timestamptz not null default now(),
    primary key (vault_id, user_id)
);
create index vault_members_user on vault_members(user_id);

-- The append-only log of sealed CRDT updates. A document exists once it has a
-- row here or in vault_snapshots; the tree itself is the document whose id is
-- the vault id.
create table vault_updates (
    seq bigserial primary key,
    vault_id uuid not null references vaults(id) on delete cascade,
    doc_id uuid not null,
    author uuid references users(id) on delete set null,
    data bytea not null,
    created_at timestamptz not null default now()
);
create index vault_updates_doc on vault_updates(vault_id, doc_id, seq);

-- A client folds the log into one sealed state covering every update with
-- seq <= upto; the folded rows are then deleted.
create table vault_snapshots (
    vault_id uuid not null references vaults(id) on delete cascade,
    doc_id uuid not null,
    upto bigint not null,
    data bytea not null,
    updated_at timestamptz not null default now(),
    primary key (vault_id, doc_id)
);
