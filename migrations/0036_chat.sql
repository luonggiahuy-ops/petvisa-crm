-- v1.60: chat nội bộ + Buzz.
-- Phòng: dm (1-1), group (tự tạo nhóm), company (nhóm chung cả công ty), case (chat theo ca).
CREATE TABLE IF NOT EXISTS chat_rooms (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('dm', 'group', 'company', 'case')),
  name TEXT,
  case_id TEXT REFERENCES cases(id),
  dm_key TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  last_message_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_rooms_dm ON chat_rooms (dm_key) WHERE dm_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_rooms_case ON chat_rooms (case_id) WHERE case_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_rooms_last ON chat_rooms (last_message_at);

CREATE TABLE IF NOT EXISTS chat_members (
  room_id TEXT NOT NULL REFERENCES chat_rooms(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  last_read_at TEXT,
  last_push_at TEXT,
  muted INTEGER NOT NULL DEFAULT 0 CHECK (muted IN (0, 1)),
  joined_at TEXT NOT NULL,
  left_at TEXT,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members (user_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES chat_rooms(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'buzz', 'file', 'system')),
  body TEXT,
  file_r2_key TEXT,
  file_name TEXT,
  file_content_type TEXT,
  file_size_bytes INTEGER,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_room ON chat_messages (room_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_messages_created ON chat_messages (created_at);
