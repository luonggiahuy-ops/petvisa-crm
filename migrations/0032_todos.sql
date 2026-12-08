-- PVCB-45: việc cần làm nội bộ (todo). Không sửa bảng tasks (case_id NOT NULL, D1 không rebuild được).
-- Chỉ THÊM bảng mới.

CREATE TABLE IF NOT EXISTS todos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  customer_id TEXT REFERENCES customers(id),
  case_id TEXT REFERENCES cases(id),
  ticket_id TEXT REFERENCES tickets(id),
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  completed_by TEXT REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_todos_ticket ON todos (ticket_id);
CREATE INDEX IF NOT EXISTS idx_todos_customer ON todos (customer_id);
CREATE INDEX IF NOT EXISTS idx_todos_due ON todos (due_date);
CREATE INDEX IF NOT EXISTS idx_todos_status ON todos (status);

CREATE TABLE IF NOT EXISTS todo_assignees (
  todo_id TEXT NOT NULL REFERENCES todos(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (todo_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_todo_assignees_user ON todo_assignees (user_id);
