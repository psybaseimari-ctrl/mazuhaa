-- 物件データの表（最初に一度だけ実行）
CREATE TABLE IF NOT EXISTS properties (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  area               TEXT    NOT NULL,            -- 所在地（地名まで。番地なし）
  land_type          TEXT    NOT NULL,            -- 土地の種類（宅地・田・畑など）
  price_man          INTEGER,                     -- 価格（万円）。空なら「お問い合わせください」
  land_area          REAL,                        -- 土地の広さ（㎡）
  has_building       INTEGER NOT NULL DEFAULT 0,  -- 建物 0=なし 1=あり
  building_year      INTEGER,                     -- 建てた年（西暦）
  building_structure TEXT,                        -- 構造
  building_layout    TEXT,                        -- 間取り
  building_area      REAL,                        -- 建物の広さ（㎡）
  comment            TEXT,                        -- ひとこと
  photos             TEXT    NOT NULL DEFAULT '[]', -- 写真（最大6枚）
  published          INTEGER NOT NULL DEFAULT 1,  -- 1=公開中 0=停止中
  created_at         TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_properties_pub ON properties (published, created_at);
