-- Inkwell — optional cloud mirror on the Supabase free tier.
-- Local IndexedDB stays the source of truth; these tables are a backup and a
-- way to open the same notes on another device.
--
-- Run this in the Supabase SQL editor, then create a Storage bucket named
-- "inkwell" and set VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in web/.env.

create extension if not exists vector;

create table if not exists folders (
  id         uuid primary key,
  parent_id  uuid,
  name       text not null,
  owner      text not null,
  created_at timestamptz default now()
);

create table if not exists notebooks (
  id         uuid primary key,
  folder_id  uuid,
  name       text not null,
  color      text,
  owner      text not null,
  created_at timestamptz default now()
);

create table if not exists notes (
  id          uuid primary key,
  notebook_id uuid not null,
  title       text not null,
  transcript  text,
  summary     text,
  tags        text[],
  -- 768 covers Gemini text-embedding-004; local fallback vectors are padded
  -- client-side or simply left null.
  embedding   vector(768),
  owner       text not null,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

create table if not exists pages (
  id          uuid primary key,
  note_id     uuid not null,
  index       int  not null,
  width       int  not null,
  height      int  not null,
  background  text not null,
  bitmap_path text,
  owner       text not null,
  created_at  timestamptz default now()
);

create table if not exists strokes (
  id          uuid primary key,
  page_id     uuid not null,
  note_id     uuid not null,
  tool        text not null,
  color       text not null,
  size        real not null,
  points      jsonb not null,
  bbox        jsonb not null,
  audio_start bigint,
  audio_end   bigint,
  owner       text not null,
  created_at  timestamptz default now()
);

create table if not exists items (
  id          uuid primary key,
  page_id     uuid not null,
  note_id     uuid not null,
  kind        text not null,
  x real, y real, w real, h real,
  text        text,
  font_size   real,
  color       text,
  size        real,
  blob_path   text,
  audio_start bigint,
  owner       text not null,
  created_at  timestamptz default now()
);

create table if not exists recordings (
  id          uuid primary key,
  note_id     uuid not null,
  mime_type   text not null,
  duration_ms bigint not null,
  blob_path   text not null,
  owner       text not null,
  created_at  timestamptz default now()
);

create index if not exists strokes_page_idx on strokes (page_id);
create index if not exists items_page_idx   on items   (page_id);
create index if not exists pages_note_idx   on pages   (note_id, index);
create index if not exists notes_book_idx   on notes   (notebook_id, updated_at desc);

-- Semantic search server-side (mirrors the client-side cosine search).
create index if not exists notes_embedding_idx
  on notes using ivfflat (embedding vector_cosine_ops) with (lists = 100);

create or replace function match_notes(query_embedding vector(768), match_count int default 10)
returns table (id uuid, title text, similarity float)
language sql stable as $$
  select n.id, n.title, 1 - (n.embedding <=> query_embedding) as similarity
  from notes n
  where n.embedding is not null
  order by n.embedding <=> query_embedding
  limit match_count;
$$;

-- Row level security.
--
-- The anon key is necessarily public: it ships inside the client bundle. So a
-- policy of `using (true)` would let anyone who reads that bundle dump every
-- note in the project. Instead every policy is scoped to the vault id that the
-- client sends as an x-vault-id header, which PostgREST exposes through
-- request.headers. Holding the anon key is then not enough — you also have to
-- know the vault uuid, which never leaves the device except when the user
-- copies it to link another one.
--
-- This is still a single-user design. Swap `owner` for auth.uid() and add
-- Supabase Auth before anyone else uses the project.
alter table folders    enable row level security;
alter table notebooks  enable row level security;
alter table notes      enable row level security;
alter table pages      enable row level security;
alter table strokes    enable row level security;
alter table items      enable row level security;
alter table recordings enable row level security;

create or replace function current_vault() returns text
language sql stable as $$
  select nullif(current_setting('request.headers', true)::json->>'x-vault-id', '')
$$;

do $$
declare t text;
begin
  foreach t in array array['folders','notebooks','notes','pages','strokes','items','recordings'] loop
    execute format('drop policy if exists anon_all on %I', t);
    execute format('drop policy if exists vault_scoped on %I', t);
    execute format(
      'create policy vault_scoped on %I for all to anon
         using (owner is not distinct from current_vault())
         with check (owner is not distinct from current_vault())', t);
  end loop;
end $$;
