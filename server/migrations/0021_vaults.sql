-- Vaults live outside the document tree. Only clients handle the plaintext.
create table vaults (
    id uuid primary key,
    owner_id uuid not null references users(id) on delete cascade,
    revision integer not null default 1,
    salt text not null,
    ciphertext text not null,
    updated_at timestamptz not null default now()
);
create index vault_owner on vaults(owner_id);

create table vault_members (
    vault_id uuid not null references vaults(id) on delete cascade,
    user_id uuid not null references users(id) on delete cascade,
    primary key (vault_id, user_id)
);
create index vault_member_user on vault_members(user_id);
