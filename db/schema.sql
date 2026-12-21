-- โครงสร้างฐานข้อมูล: เว็บเพ้นท์รวมรายวัน
-- เงินทุกช่องเก็บเป็น "สตางค์" (จำนวนเต็ม) เพื่อเลี่ยงปัญหาทศนิยม

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ผู้ใช้: นักวาด (painter), ผู้ซื้อ (buyer), ผู้ดูแล (admin)
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'buyer' CHECK (role IN ('buyer','painter','admin')),
  promptpay_id  TEXT,                 -- เบอร์/เลขบัตรสำหรับรับเงินถอน (เฉพาะนักวาด)
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- แคนวาสรายวัน
-- open -> (เที่ยงคืน) on_sale -> (หมดเวลาขาย) closed
CREATE TABLE IF NOT EXISTS canvases (
  day           DATE PRIMARY KEY,
  theme         TEXT NOT NULL,          -- ธีมภาษาไทย
  theme_en      TEXT,                   -- ธีมภาษาอังกฤษ
  palette       TEXT[] NOT NULL,       -- จานสีของวันนั้น (4–16 สี สุ่มรายวัน)
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','on_sale','closed')),
  price_satang  INTEGER NOT NULL,
  locked_at     TIMESTAMPTZ,
  sale_ends_at  TIMESTAMPTZ,
  image_key     TEXT,                  -- ไฟล์ภาพเต็ม 2048x2048
  preview_key   TEXT,                  -- ไฟล์ตัวอย่าง 512x512
  pixel_count   INTEGER NOT NULL DEFAULT 0
);

-- พิกเซลบนแคนวาส: หนึ่งช่องมีได้สีเดียว เจ้าของคือคนที่วาดล่าสุด
CREATE TABLE IF NOT EXISTS pixels (
  day        DATE NOT NULL REFERENCES canvases(day),
  x          SMALLINT NOT NULL CHECK (x BETWEEN 0 AND 255),
  y          SMALLINT NOT NULL CHECK (y BETWEEN 0 AND 255),
  color      SMALLINT NOT NULL CHECK (color BETWEEN 0 AND 15),
  painter_id INTEGER NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, x, y)
);
CREATE INDEX IF NOT EXISTS pixels_painter_day ON pixels(day, painter_id);

-- ผลงานของแต่ละคน (คำนวณตอนถ่ายภาพเที่ยงคืน แล้วไม่เปลี่ยนอีก) ใช้แบ่งรายได้
CREATE TABLE IF NOT EXISTS contributions (
  day         DATE NOT NULL REFERENCES canvases(day),
  painter_id  INTEGER NOT NULL REFERENCES users(id),
  pixel_count INTEGER NOT NULL CHECK (pixel_count > 0),
  PRIMARY KEY (day, painter_id)
);

-- คำสั่งซื้อภาพ
CREATE TABLE IF NOT EXISTS orders (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  day             DATE NOT NULL REFERENCES canvases(day),
  buyer_id        INTEGER NOT NULL REFERENCES users(id),
  amount_satang   INTEGER NOT NULL,
  net_satang      INTEGER,             -- ยอดสุทธิหลัง Omise หักค่าธรรมเนียม
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','expired')),
  omise_charge_id TEXT UNIQUE,
  edition_no      INTEGER,             -- ฉบับที่ (1, 2, 3, ...) ของภาพวันนั้น
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at         TIMESTAMPTZ,
  UNIQUE (day, edition_no)
);
CREATE INDEX IF NOT EXISTS orders_buyer ON orders(buyer_id);

-- กันประมวลผล webhook ซ้ำ
CREATE TABLE IF NOT EXISTS webhook_events (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- บัญชีเงินของนักวาด: + รายได้, - ถอน; ยอดคงเหลือ = SUM(amount_satang)
CREATE TABLE IF NOT EXISTS ledger (
  id            BIGSERIAL PRIMARY KEY,
  painter_id    INTEGER NOT NULL REFERENCES users(id),
  amount_satang INTEGER NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('earning','payout','payout_reversal')),
  order_id      UUID REFERENCES orders(id),
  payout_id     INTEGER,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- ออเดอร์หนึ่งจ่ายรายได้ให้นักวาดคนหนึ่งได้ครั้งเดียว
CREATE UNIQUE INDEX IF NOT EXISTS ledger_once_per_order ON ledger(order_id, painter_id) WHERE kind = 'earning';

-- รายได้ของแพลตฟอร์ม (10% + เศษสตางค์)
CREATE TABLE IF NOT EXISTS platform_revenue (
  order_id      UUID PRIMARY KEY REFERENCES orders(id),
  amount_satang INTEGER NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- คำขอถอนเงิน (ผู้ดูแลโอนให้ผ่าน PromptPay แล้วกดยืนยัน)
CREATE TABLE IF NOT EXISTS payouts (
  id            SERIAL PRIMARY KEY,
  painter_id    INTEGER NOT NULL REFERENCES users(id),
  amount_satang INTEGER NOT NULL CHECK (amount_satang > 0),
  promptpay_id  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','paid','rejected')),
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at    TIMESTAMPTZ
);

-- อัปเกรดฐานข้อมูลเดิม (รันซ้ำได้)
ALTER TABLE canvases ADD COLUMN IF NOT EXISTS theme_en TEXT;

-- ค่าตั้งค่าที่ระบบสร้างเอง (เช่น รหัสลับสำหรับล็อกอิน ถ้าไม่ได้ตั้ง JWT_SECRET)
CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- รูปโปรไฟล์ (เก็บในฐานข้อมูล ขนาดเล็ก 128x128 เพื่อไม่หายตอน deploy ใหม่)
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar BYTEA;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_ver INTEGER NOT NULL DEFAULT 0;

-- เปลี่ยนชื่อที่แสดงได้ 30 วันครั้ง
ALTER TABLE users ADD COLUMN IF NOT EXISTS name_changed_at TIMESTAMPTZ;

-- รหัสเชื่อม Aseprite (เก็บเฉพาะค่า hash) ใช้ได้แค่วาดพิกเซลและดูโควตา
CREATE TABLE IF NOT EXISTS ase_tokens (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used  TIMESTAMPTZ
);

-- จานสีรายวันมี 4–16 สี: ขยายช่วงเลขสีของตารางเดิม
-- (ทำเฉพาะครั้งแรก ไม่ล็อกและไล่ตรวจตาราง pixels ทุกครั้งที่เปิดเซิร์ฟเวอร์)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pixels_color_check'
                  AND pg_get_constraintdef(oid) LIKE '%15%') THEN
    ALTER TABLE pixels DROP CONSTRAINT IF EXISTS pixels_color_check;
    ALTER TABLE pixels ADD CONSTRAINT pixels_color_check CHECK (color BETWEEN 0 AND 15);
  END IF;
END $$;

-- เข้าสู่ระบบด้วย Google: google_sub = รหัสบัญชี Google ที่ผูกไว้
-- password_set = false สำหรับบัญชีที่ยังไม่มีรหัสผ่านที่ใช้ได้ (สมัครด้วย Google หรือรหัสเดิมถูกตัดตอนผูก)
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_set BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;

-- ช่องทางจ่าย: promptpay / card (ผ่าน Omise) / paypal และค่าธรรมเนียมที่ผู้ให้บริการหัก
ALTER TABLE orders ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'promptpay';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fee_satang INTEGER;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paypal_order_id TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paypal_capture_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS orders_paypal_order ON orders(paypal_order_id) WHERE paypal_order_id IS NOT NULL;

-- ผู้ให้บริการที่รับเงินจริง: omise / stripe / paypal (แถวเก่าที่ว่าง = omise)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gateway TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_session_id TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_payment_intent TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS orders_stripe_session ON orders(stripe_session_id) WHERE stripe_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_stripe_pi ON orders(stripe_payment_intent) WHERE stripe_payment_intent IS NOT NULL;

-- ประวัติการวาดสำหรับเล่นย้อน: หนึ่งแถวต่อการกดบันทึกหนึ่งครั้ง ops = (x, y, สี) 3 ไบต์ต่อพิกเซล, สี 255 = ลบ
-- kind = 'baseline' คือภาพที่วาดไว้ก่อนเริ่มบันทึกประวัติ (เก็บเป็นก้อนเดียว)
CREATE TABLE IF NOT EXISTS pixel_saves (
  id         BIGSERIAL PRIMARY KEY,
  day        DATE NOT NULL REFERENCES canvases(day),
  painter_id INTEGER REFERENCES users(id),
  kind       TEXT NOT NULL DEFAULT 'save',
  ops        BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pixel_saves_day ON pixel_saves(day, id);

-- รุ่นของโทเคนล็อกอิน: เพิ่มเลขเมื่อเปลี่ยนรหัสผ่าน โทเคนเก่าทุกอันจะใช้ไม่ได้ทันที
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_ver INTEGER NOT NULL DEFAULT 0;

-- เวลาที่เช็กสถานะกับ Omise ล่าสุด (กันยิง Omise ถี่) และยอดที่คืนเงินไปแล้ว
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refunded_satang INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS orders_pending ON orders(created_at) WHERE status = 'pending';
ALTER TABLE platform_revenue ADD COLUMN IF NOT EXISTS reversed_satang INTEGER NOT NULL DEFAULT 0;

-- เลขรุ่นของแคนวาส: เพิ่มทุกครั้งที่มีคนวาด ใช้บอกหน้าเว็บว่าไม่มีอะไรเปลี่ยน (ไม่ต้องโหลดทั้งแผ่น)
ALTER TABLE canvases ADD COLUMN IF NOT EXISTS rev INTEGER NOT NULL DEFAULT 0;

-- ประเภทรายการ 'refund' = หักรายได้คืนเมื่อลูกค้าได้เงินคืน
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ledger_kind_check'
                  AND pg_get_constraintdef(oid) LIKE '%refund''%') THEN
    ALTER TABLE ledger DROP CONSTRAINT IF EXISTS ledger_kind_check;
    ALTER TABLE ledger ADD CONSTRAINT ledger_kind_check CHECK (kind IN ('earning','payout','payout_reversal','refund'));
  END IF;
END $$;

-- ออเดอร์ที่สร้างตอนช่องทางจ่ายยังใช้คีย์ทดสอบ (ผู้ดูแลลองระบบ): ไม่นับเป็นยอดขาย ไม่แจกเลขฉบับ ไม่ใส่รายได้
ALTER TABLE orders ADD COLUMN IF NOT EXISTS test_mode BOOLEAN NOT NULL DEFAULT false;

-- เลเยอร์ของแขก: คนนอกทีมวาดเล่นบนเลเยอร์แยกทับแคนวาส (ซ่อนได้) ไม่อยู่ในภาพที่ขาย ไม่อยู่ในเล่นย้อน
CREATE TABLE IF NOT EXISTS guest_pixels (
  day        DATE NOT NULL REFERENCES canvases(day),
  x          SMALLINT NOT NULL CHECK (x BETWEEN 0 AND 255),
  y          SMALLINT NOT NULL CHECK (y BETWEEN 0 AND 255),
  color      SMALLINT NOT NULL CHECK (color BETWEEN 0 AND 15),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, x, y)
);

-- แคนวาสวาดได้หลายวัน: ผู้ดูแลกด "จบแคนวาส" เอง
-- started_at = เวลาเริ่มวาด (ว่าง = เที่ยงคืนของวันที่ของแคนวาส)
-- launch_price_satang = ราคาเปิดตัวใน LAUNCH_HOURS ชั่วโมงแรกหลังจบแคนวาส (ว่าง = ไม่มีราคาเปิดตัว)
ALTER TABLE canvases ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
-- ครั้งแรกที่เพิ่มคอลัมน์นี้: แคนวาสที่ยังเปิดอยู่ใช้ราคาใหม่ (เปิดตัว 99 บาท แล้ว 149 บาท) แทนราคาเดิม 49 บาท
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='canvases' AND column_name='launch_price_satang') THEN
    ALTER TABLE canvases ADD COLUMN launch_price_satang INTEGER;
    UPDATE canvases SET price_satang=14900, launch_price_satang=7900 WHERE status='open';
  END IF;
END $$;

-- ราคาเปิดตัวเปลี่ยนจาก 99 เป็น 79 บาท: แคนวาสที่ยังเปิดอยู่และยังใช้ 99 บาทเดิม เปลี่ยนเป็น 79 บาท (ทำครั้งเดียว)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_settings WHERE key='migration:launch_79') THEN
    UPDATE canvases SET launch_price_satang=7900 WHERE status='open' AND launch_price_satang=9900;
    INSERT INTO app_settings (key, value) VALUES ('migration:launch_79', now()::text);
  END IF;
END $$;

-- สิทธิ์การใช้ภาพ 2 แบบ: personal = ใช้ส่วนตัว, commercial = เชิงพาณิชย์ (ราคาแยก ผู้ดูแลตั้งได้ทีละแคนวาส ว่าง = ค่าเริ่มต้น)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS licence TEXT NOT NULL DEFAULT 'personal';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='orders_licence_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_licence_check CHECK (licence IN ('personal','commercial'));
  END IF;
END $$;
ALTER TABLE canvases ADD COLUMN IF NOT EXISTS commercial_price_satang INTEGER;
-- จานสีที่มาจาก Lospec (ไม่มี = ระบบสุ่มเอง): ชื่อจานสี ชื่อคนสร้าง และ slug ไว้ให้เครดิตและลิงก์กลับ
ALTER TABLE canvases ADD COLUMN IF NOT EXISTS palette_slug TEXT;
ALTER TABLE canvases ADD COLUMN IF NOT EXISTS palette_name TEXT;
ALTER TABLE canvases ADD COLUMN IF NOT EXISTS palette_author TEXT;

-- ราคาดอลลาร์ (เว็บภาษาอังกฤษ จ่ายผ่าน PayPal): สกุลที่เก็บจริง และยอดในหน่วยย่อยของสกุลนั้น (เซ็นต์)
-- amount_satang ยังเป็นราคาบาท ใช้คิดรายได้และสรุปยอดเหมือนเดิม
ALTER TABLE orders ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'THB';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amount_minor INTEGER;

-- แชทรวม: ข้อความ (ลบแบบซ่อนไว้ deleted_at), GIF = {src:'upload'|'giphy', id, url, w, h}
CREATE TABLE IF NOT EXISTS chat_messages (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL DEFAULT '',
  gif        JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  deleted_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS chat_messages_user ON chat_messages(user_id);
-- GIF ที่อัปโหลด (ย่อเป็น WebP เคลื่อนไหว ไม่เกิน 320px) เก็บในฐานข้อมูลเพื่อไม่หายตอน deploy ใหม่
CREATE TABLE IF NOT EXISTS chat_media (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  data       BYTEA NOT NULL,
  w          INTEGER NOT NULL,
  h          INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- ปิดการส่งข้อความในแชทถึงเวลานี้ (ว่าง = ส่งได้, 9999-12-31 = ถาวร)
ALTER TABLE users ADD COLUMN IF NOT EXISTS chat_muted_until TIMESTAMPTZ;
