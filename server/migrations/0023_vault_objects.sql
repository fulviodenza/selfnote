-- Immutable ciphertext. File names, types and checkpoint contents stay on clients.
create table vault_objects (
    vault_id uuid not null references vaults(id) on delete cascade,
    doc_id uuid not null,
    id uuid not null,
    kind text not null check (kind in ('file','history')),
    data bytea not null,
    created_at timestamptz not null default now(),
    primary key (vault_id, id)
);
create index vault_objects_page on vault_objects(vault_id, doc_id, kind, created_at desc);
create index vault_objects_expiry on vault_objects(created_at) where kind='history';
