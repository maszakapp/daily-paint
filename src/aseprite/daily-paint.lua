-- ============================================================
--  Daily Paint for Aseprite
--  ใส่เลข DAY → โหลดจานสีของวันนั้น + แคนวาสปัจจุบัน (256x256)
--  เลือกเลเยอร์ → นับพิกเซล → ส่งขึ้นเว็บได้ทันที
--  (ต้องใส่ "รหัสเชื่อม Aseprite" จากหน้า ตั้งค่า บนเว็บ ครั้งเดียว)
--  หรือ Copy code / Export JSON file แล้ววางหรือเลือกไฟล์ในเว็บที่ปุ่ม "วางโค้ดจาก Aseprite"
--
--  ติดตั้ง: Aseprite > File > Scripts > Open Scripts Folder
--          วางไฟล์นี้ลงไป แล้วกด File > Scripts > Rescan Scripts Folder
--  ใช้งาน: File > Scripts > daily-paint
--  ต้องมี curl ในเครื่อง (Windows 10+, macOS, Linux มีให้แล้ว)
--  Aseprite จะถามสิทธิ์ให้สคริปต์รันคำสั่ง (curl) ให้กดอนุญาต
-- ============================================================

local SERVER = "{{PUBLIC_URL}}"
local REF_LAYER = "Canvas (reference)"
local BG_LAYER = "Background (reference)"
local CANVAS = 256

-- ---------- โค้ดส่วนกลาง (ไม่ใช้ Aseprite API: ทดสอบแยกได้) ----------
local DP = {}

-- grid: ตาราง [y*256 + x] = ลำดับสี 0-7 (nil = ว่าง)
-- คืนค่าโค้ด "DP1;วันที่;x;y;w;h;ข้อมูล" และจำนวนพิกเซล
-- ข้อมูล = run-length: [จำนวนซ้ำ]ตัวอักษร โดย a-p = สี 0-15, . = ว่าง (เช่น 12a.3c)
function DP.encode(date, grid)
  local x0, y0, x1, y1, n = CANVAS, CANVAS, -1, -1, 0
  for i, _ in pairs(grid) do
    local x, y = i % CANVAS, i // CANVAS
    if x < x0 then x0 = x end
    if y < y0 then y0 = y end
    if x > x1 then x1 = x end
    if y > y1 then y1 = y end
    n = n + 1
  end
  if n == 0 then return nil, 0 end
  local out, prev, run = {}, nil, 0
  local function flush()
    if prev then out[#out + 1] = (run > 1 and tostring(run) or "") .. prev end
  end
  for y = y0, y1 do
    for x = x0, x1 do
      local v = grid[y * CANVAS + x]
      local ch = v and string.char(97 + v) or "."   -- a-p = สี 0-15, . = ว่าง
      if ch == prev then run = run + 1 else flush(); prev, run = ch, 1 end
    end
  end
  flush()
  return string.format("DP1;%s;%d;%d;%d;%d;%s", date, x0, y0, x1 - x0 + 1, y1 - y0 + 1, table.concat(out)), n
end

-- แปลงสี RGB เป็นสีที่ใกล้ที่สุดในจานสี (palette = {{r,g,b},...} 4–16 สี) คืนค่าเลขสีเริ่มที่ 0
function DP.nearest(palette, r, g, b)
  local best, bd = 0, math.huge
  for i, c in ipairs(palette) do
    local d = 2 * (r - c[1]) ^ 2 + 4 * (g - c[2]) ^ 2 + 3 * (b - c[3]) ^ 2
    if d < bd then best, bd = i - 1, d end
  end
  return best
end

-- รูปแบบ JSON แบบ BasePaint (บรรทัดละจุด): [{"point":{"x":5,"y":67},"color":1}, ...]
-- เรียงจากบนลงล่าง ซ้ายไปขวา
function DP.encodePoints(grid)
  local keys = {}
  for i, _ in pairs(grid) do keys[#keys + 1] = i end
  table.sort(keys)
  local out = {}
  for k, i in ipairs(keys) do
    out[k] = string.format('{"point":{"x":%d,"y":%d},"color":%d}', i % CANVAS, i // CANVAS, grid[i])
  end
  return "[\n" .. table.concat(out, ",\n") .. "\n]", #keys
end

-- สีพื้นหลังของแคนวาส = สีที่สว่างที่สุดในจานสี (สูตรเดียวกับเว็บ) คืนลำดับเริ่มที่ 1
function DP.bgIndex(palette)
  local best, bl = 1, -1
  for i, c in ipairs(palette) do
    local l = 299 * c[1] + 587 * c[2] + 114 * c[3]
    if l > bl then bl = l; best = i end
  end
  return best
end

-- ไฟล์ส่งออก: จำวันที่ไว้ด้วย เพราะเลขสี 0-7 ใช้ได้กับจานสีของวันนั้นวันเดียว
-- {"day":"YYYY-MM-DD","pixels":[ บรรทัดละจุด ]} เว็บไม่รับไฟล์ของวันอื่น
function DP.encodeExport(date, grid)
  local pts, n = DP.encodePoints(grid)
  return '{"day":"' .. tostring(date or ""):gsub("[^%d%-]", "") .. '","pixels":' .. pts .. "}", n
end

-- โฟลเดอร์ชั่วคราวที่คำสั่ง curl ใช้ได้: บน Windows ถ้าที่อยู่มีตัวอักษรนอก ASCII (เช่น ชื่อผู้ใช้ภาษาไทย)
-- cmd.exe อ่านที่อยู่เพี้ยน curl จึงหาไฟล์ไม่เจอ ให้ใช้โฟลเดอร์ Public ของเครื่องแทน (ไฟล์ถูกลบหลังส่ง)
function DP.safeTempDir(tempPath, isWindows, publicDir)
  if not isWindows or not tostring(tempPath or ""):find("[\128-\255]") then return tempPath end
  if publicDir and publicDir ~= "" and not publicDir:find("[\128-\255]") then return publicDir end
  return "C:\\Users\\Public"
end

-- อ่านข้อความจากเซิร์ฟเวอร์: บรรทัด date, number, theme, แล้วสีบรรทัดละสี (4–16 สี)
function DP.parseDay(text)
  local lines = {}
  for line in (text or ""):gmatch("[^\r\n]+") do lines[#lines + 1] = line end
  if #lines < 5 or not lines[1]:match("^%d%d%d%d%-%d%d%-%d%d$") then return nil end
  local info = { date = lines[1], number = tonumber(lines[2]), theme = lines[3], hex = {}, palette = {} }
  for i = 4, #lines do
    local h = lines[i]:match("^#?(%x%x%x%x%x%x)$")
    if not h then return nil end
    info.hex[#info.hex + 1] = "#" .. h
    info.palette[#info.palette + 1] = { tonumber(h:sub(1, 2), 16), tonumber(h:sub(3, 4), 16), tonumber(h:sub(5, 6), 16) }
  end
  return info
end

-- ---------- คำสั่ง curl (ต้องใช้ได้ทั้ง Windows cmd.exe และ sh บน macOS/Linux) ----------
-- io.popen บน Windows รันผ่าน cmd.exe ซึ่งตัดคำสั่งที่ตัวขึ้นบรรทัดใหม่ จึงห้ามมีตัวขึ้นบรรทัดจริงในคำสั่ง
-- และห้ามมีเครื่องหมายคำพูด (") ในค่าที่ใส่ในเครื่องหมายคำพูด เพราะไม่มีวิธี escape ที่ใช้ได้ทั้งสองระบบ
function DP.q(s)
  s = tostring(s or ""):gsub('[%c"]', "")
  return '"' .. s .. '"'
end

-- เรียก API: ให้ curl พิมพ์รหัส HTTP ต่อท้ายบรรทัดใหม่ (\n ในรูปแบบ -w ให้ curl แปลงเอง ไม่ใช่ตัวขึ้นบรรทัดจริง)
-- 2>&1 รวมข้อความ error ของ curl มาด้วย จะได้แสดงสาเหตุจริงแทน HTTP 0
function DP.apiCommand(method, url, token, bodyFile)
  local cmd = "curl -sS -X " .. method .. " -H " .. DP.q("Authorization: Bearer " .. token)
  if bodyFile then cmd = cmd .. " -H " .. DP.q("Content-Type: application/json") .. " --data-binary @" .. DP.q(bodyFile) end
  return cmd .. " -w " .. DP.q("\\n%{http_code}") .. " " .. DP.q(url) .. " 2>&1"
end

-- แยกผลลัพธ์เป็น (รหัส HTTP, เนื้อหา) ถ้าต่อไม่ได้ curl พิมพ์ 000 ได้รหัส 0 และเนื้อหาคือข้อความ error
function DP.parseApi(out)
  out = (out or ""):gsub("\r\n", "\n")
  local body, code = out:match("^(.*)\n(%d%d%d)%s*$")
  if not code then
    code = out:match("^(%d%d%d)%s*$")
    if code then body = "" end
  end
  return tonumber(code) or 0, body or out
end

-- ข้อความ error ที่อ่านรู้เรื่อง
function DP.apiError(code, body)
  if code == 0 then
    local msg = (body or ""):gsub("%s+$", ""):gsub("^%s+", "")
    if msg == "" then msg = "curl ไม่ตอบกลับ / curl gave no output" end
    return "ต่อเซิร์ฟเวอร์ไม่ได้ / Couldn't reach the server: " .. msg
  end
  return (body or ""):match('"error"%s*:%s*"(.-)"') or ("HTTP " .. code)
end

-- ถ้าโหลดจากเทสต์ (ไม่มี Aseprite) ให้คืนแค่ส่วนกลาง
if not app then return DP end

-- ---------- ส่วนที่ทำงานใน Aseprite ----------
local function sh(cmd)
  local h = io.popen(cmd)
  if not h then return nil end
  local out = h:read("*a")
  h:close()
  return out
end

local q = DP.q

local function fetchText(server, path)
  return sh("curl -fsSL " .. q(server .. path))
end

local function fetchFile(server, path, dest)
  sh("curl -fsSL -o " .. q(dest) .. " " .. q(server .. path))
  return app.fs.isFile(dest)
end

local function tempFile(name)
  -- ไฟล์ที่ส่งให้ curl ต้องอยู่ในที่อยู่ ASCII บน Windows (ดู DP.safeTempDir)
  local dir = DP.safeTempDir(app.fs.tempPath or ".", app.os and app.os.windows, os.getenv("PUBLIC"))
  return app.fs.joinPath(dir, name)
end

local function copyToClipboard(text)
  local cmd
  if app.os and app.os.windows then cmd = "clip"
  elseif app.os and app.os.macos then cmd = "pbcopy"
  else cmd = "xclip -selection clipboard 2>/dev/null || xsel -b 2>/dev/null || wl-copy 2>/dev/null" end
  local ok = pcall(function()
    local h = io.popen(cmd, "w")
    h:write(text)
    h:close()
  end)
  return ok
end

local function setPalette(spr, info)
  local pal = Palette(1 + #info.palette)
  pal:setColor(0, Color { r = 0, g = 0, b = 0, a = 0 })
  for i, c in ipairs(info.palette) do pal:setColor(i, Color { r = c[1], g = c[2], b = c[3], a = 255 }) end
  spr:setPalette(pal)
end

local function findRef(spr)
  for _, l in ipairs(spr.layers) do if l.name == REF_LAYER then return l end end
end

-- เลเยอร์พื้นหลังล่างสุด สีเดียวกับพื้นหลังแคนวาสบนเว็บ (ไม่ถูกส่งขึ้นเว็บ)
local function ensureBackground(spr, info)
  local bgl
  for _, l in ipairs(spr.layers) do if l.name == BG_LAYER then bgl = l end end
  if not bgl then
    bgl = spr:newLayer()
    bgl.name = BG_LAYER
  end
  bgl.stackIndex = 1
  local c = info.palette[DP.bgIndex(info.palette)]
  local img = Image(CANVAS, CANVAS, ColorMode.RGB)
  img:clear(app.pixelColor.rgba(c[1], c[2], c[3], 255))
  bgl.isEditable = true
  local cel = bgl:cel(1)
  if cel then spr:deleteCel(cel) end
  spr:newCel(bgl, 1, img, Point(0, 0))
  bgl.isEditable = false
end

local function loadReference(spr, server, info)
  local file = tempFile("dailypaint-" .. info.date .. ".png")
  if not fetchFile(server, "/api/canvases/" .. info.date .. "/live.png", file) then return false end
  local img = Image { fromFile = file }
  if not img then return false end
  local ref = findRef(spr)
  if not ref then
    ref = spr:newLayer()
    ref.name = REF_LAYER
    ref.stackIndex = 1
    ref.opacity = 140
  end
  pcall(ensureBackground, spr, info)
  ref.isEditable = true
  local cel = ref:cel(1)
  if cel then spr:deleteCel(cel) end
  spr:newCel(ref, 1, img, Point(0, 0))
  ref.isEditable = false
  return true
end

local function remember(spr, info)
  pcall(function() spr.data = "dailypaint;" .. info.date .. ";" .. table.concat(info.hex, ",") end)
end

local function recall(spr)
  local ok, data = pcall(function() return spr.data end)
  if not ok or type(data) ~= "string" then return nil end
  local date, hexes = data:match("^dailypaint;([%d%-]+);(.+)$")
  if not date then return nil end
  local info = { date = date, hex = {}, palette = {} }
  for h in hexes:gmatch("#(%x%x%x%x%x%x)") do
    info.hex[#info.hex + 1] = "#" .. h
    info.palette[#info.palette + 1] = { tonumber(h:sub(1, 2), 16), tonumber(h:sub(3, 4), 16), tonumber(h:sub(5, 6), 16) }
  end
  return #info.palette >= 2 and info or nil
end

-- อ่านพิกเซลจากเลเยอร์ที่กำหนด (กลุ่มเลเยอร์ = รวมเลเยอร์ลูกที่มองเห็น) แล้วแปลงเป็นลำดับสี 0-7
-- คืนค่า grid และสถิติ: total, approx (สีไม่ตรงจานสีเป๊ะ), outside (อยู่นอกแคนวาส)
local function collectGrid(spr, frame, info, layers)
  local grid, pc = {}, app.pixelColor
  local st = { total = 0, approx = 0, outside = 0 }
  local indexed = spr.colorMode == ColorMode.INDEXED
  local spal = spr.palettes[1]
  local exact = {}
  for _, c in ipairs(info.palette) do exact[c[1] * 65536 + c[2] * 256 + c[3]] = true end
  local function visit(list, onlyVisible)
    for li = #list, 1, -1 do
      local layer = list[li]
      if layer.name ~= REF_LAYER and layer.name ~= BG_LAYER and (layer.isVisible or not onlyVisible) then
        if layer.isGroup then
          visit(layer.layers, true)
        elseif layer.isImage then
          local cel = layer:cel(frame)
          if cel then
            local img, pos = cel.image, cel.position
            for it in img:pixels() do
              local v = it()
              local r, g, b, a
              if indexed then
                if v ~= spr.transparentColor then
                  local c = spal:getColor(v); r, g, b, a = c.red, c.green, c.blue, c.alpha
                end
              elseif spr.colorMode == ColorMode.GRAY then
                r = pc.grayaV(v); g, b, a = r, r, pc.grayaA(v)
              else
                r, g, b, a = pc.rgbaR(v), pc.rgbaG(v), pc.rgbaB(v), pc.rgbaA(v)
              end
              if a and a >= 128 then
                local x, y = it.x + pos.x, it.y + pos.y
                if x >= 0 and y >= 0 and x < CANVAS and y < CANVAS then
                  local i = y * CANVAS + x
                  if grid[i] == nil then
                    grid[i] = DP.nearest(info.palette, r, g, b)
                    st.total = st.total + 1
                    if not exact[r * 65536 + g * 256 + b] then st.approx = st.approx + 1 end
                  end
                else
                  st.outside = st.outside + 1
                end
              end
            end
          end
        end
      end
    end
  end
  visit(layers, false)
  return grid, st
end

-- นับว่าพิกเซลที่จะส่ง ไปทับพิกเซลที่มีอยู่แล้วบนเว็บกี่จุด (ดูจากเลเยอร์อ้างอิง)
local function countOverlap(spr, grid)
  local ref = findRef(spr)
  local cel = ref and ref:cel(1)
  if not cel then return nil end
  local img, pos, pc, n = cel.image, cel.position, app.pixelColor, 0
  for it in img:pixels() do
    if pc.rgbaA(it()) > 0 then
      local x, y = it.x + pos.x, it.y + pos.y
      if grid[y * CANVAS + x] ~= nil then n = n + 1 end
    end
  end
  return n
end

-- ---------- รหัสเชื่อมบัญชี (เก็บในเครื่องนี้เท่านั้น) ----------
local function tokenFile()
  local dir = app.fs.userConfigPath or app.fs.tempPath or "."
  return app.fs.joinPath(dir, "daily-paint-token.txt")
end
local function loadToken()
  local f = io.open(tokenFile(), "r")
  if not f then return nil end
  local t = (f:read("*a") or ""):match("(dp_[%w%-_]+)")
  f:close()
  return t
end
local function saveToken(t)
  local f = io.open(tokenFile(), "w")
  if f then f:write(t or ""); f:close() end
end

-- ---------- หน้าต่างหลัก ----------
local dlg = Dialog { title = "Daily Paint" }

local function serverUrl() return (dlg.data.server or SERVER):gsub("/+$", "") end

-- เรียก API พร้อมรหัสเชื่อม คืนค่า (รหัส HTTP, เนื้อหา)
local function api(method, path, token, bodyFile)
  return DP.parseApi(sh(DP.apiCommand(method, serverUrl() .. path, token, bodyFile)))
end

-- ข้อมูลบัญชี + จำนวนพิกเซลของฉันบนแคนวาสที่กำลังวาด (ไม่มีโควตาแล้ว)
local function fetchMe(token)
  local code, body = api("GET", "/api/aseprite/me", token)
  if code ~= 200 then return nil, DP.apiError(code, body) end
  local l = {}
  for line in body:gmatch("[^\r\n]+") do l[#l + 1] = line end
  return { date = l[1], name = l[2], role = l[3], used = tonumber(l[4]) or 0 }
end

local function getDay()
  local n = tonumber(dlg.data.day or "")
  if n and n < 1 then n = nil end  -- ช่องว่าง (0) = แคนวาสที่กำลังวาด
  local path = "/api/aseprite/day" .. (n and ("?n=" .. math.floor(n)) or "")
  local info = DP.parseDay(fetchText(serverUrl(), path))
  if not info then
    app.alert { title = "Daily Paint", text = { "โหลดจานสีไม่สำเร็จ / Couldn't load the palette.", "ตรวจที่อยู่เซิร์ฟเวอร์และเลข DAY / Check the server and DAY number." } }
  end
  return info
end

local function fmt(n) local s = tostring(math.floor(n)); return s:reverse():gsub("(%d%d%d)", "%1,"):reverse():gsub("^,", "") end

local function accountLabel()
  local t = loadToken()
  if not t then return "ยังไม่ได้เชื่อมบัญชี / Not connected" end
  local me = fetchMe(t)
  if not me then return "รหัสเชื่อมใช้ไม่ได้ / Token not valid" end
  return string.format("%s · %s px บนแคนวาสนี้ / on this canvas", me.name, fmt(me.used))
end

dlg:entry { id = "server", label = "Server", text = SERVER }
dlg:number { id = "day", label = "DAY (ว่าง = แผ่นปัจจุบัน)", text = "", decimals = 0 }
dlg:separator { text = "แคนวาส / Canvas" }
dlg:button {
  text = "1) New canvas + palette",
  onclick = function()
    local info = getDay()
    if not info then return end
    local spr = Sprite(CANVAS, CANVAS, ColorMode.RGB)
    spr.filename = "dailypaint-day" .. tostring(info.number) .. ".aseprite"
    setPalette(spr, info)
    spr.layers[1].name = "Drawing"
    remember(spr, info)
    loadReference(spr, serverUrl(), info)
    app.layer = spr.layers[#spr.layers]
    app.refresh()
    app.alert { title = "Daily Paint", text = { "DAY " .. tostring(info.number) .. " · " .. (info.theme or ""), "วาดในเลเยอร์ Drawing ด้วย " .. #info.palette .. " สีของแคนวาสนี้ แล้วเลือกเลเยอร์ กด Upload selected layer" } }
  end
}
dlg:newrow()
dlg:button {
  text = "Palette → current sprite",
  onclick = function()
    local spr = app.sprite or app.activeSprite
    if not spr then return app.alert("เปิดไฟล์ก่อน / Open a sprite first") end
    local info = getDay()
    if not info then return end
    setPalette(spr, info)
    remember(spr, info)
    app.refresh()
  end
}
dlg:newrow()
dlg:button {
  text = "Refresh canvas layer",
  onclick = function()
    local spr = app.sprite or app.activeSprite
    local info = spr and recall(spr)
    if not info then return app.alert("ใช้กับไฟล์ที่สร้างจากปุ่ม 1) / Use a sprite made with button 1)") end
    loadReference(spr, serverUrl(), info)
    app.refresh()
  end
}

dlg:separator { text = "บัญชี / Account" }
dlg:label { id = "acct", text = "…" }
dlg:newrow()
dlg:button {
  text = "Connect account",
  onclick = function()
    local d = Dialog { title = "Connect Daily Paint" }
    d:label { text = "เว็บ › ตั้งค่า › สร้างรหัสเชื่อม Aseprite แล้วคัดลอกมาวาง" }
    d:entry { id = "tok", label = "Token", text = "" }
    d:button { id = "ok", text = "Save", focus = true }
    d:button { id = "cancel", text = "Cancel" }
    d:show()
    if not d.data.ok then return end
    local t = (d.data.tok or ""):match("(dp_[%w%-_]+)")
    if not t then return app.alert("รหัสต้องขึ้นต้นด้วย dp_ / Token must start with dp_") end
    local me, err = fetchMe(t)
    if not me then return app.alert { title = "Daily Paint", text = { "เชื่อมไม่สำเร็จ / Couldn't connect", err or "" } } end
    saveToken(t)
    dlg:modify { id = "acct", text = accountLabel() }
    app.alert { title = "Daily Paint", text = { "เชื่อมบัญชีแล้ว: " .. me.name } }
  end
}
dlg:button {
  text = "Disconnect",
  onclick = function()
    saveToken("")
    dlg:modify { id = "acct", text = accountLabel() }
  end
}

dlg:separator { text = "ส่งเลเยอร์ / Export layer" }
dlg:button {
  text = "Upload selected layer",
  focus = true,
  onclick = function()
    local spr = app.sprite or app.activeSprite
    local layer = app.layer or app.activeLayer
    if not spr or not layer then return app.alert("เลือกเลเยอร์ก่อน / Select a layer first") end
    if layer.name == REF_LAYER or layer.name == BG_LAYER then return app.alert("เลเยอร์อ้างอิงส่งไม่ได้ เลือกเลเยอร์ที่คุณวาด / Pick your own layer, not the reference") end
    local token = loadToken()
    if not token then return app.alert("กด Connect account ก่อน / Press Connect account first") end
    local info = recall(spr) or getDay()
    if not info then return end
    local me, err = fetchMe(token)
    if not me then return app.alert { title = "Daily Paint", text = { "เชื่อมบัญชีไม่ได้ / Account error", err or "" } } end
    if me.role ~= "painter" and me.role ~= "admin" then return app.alert("บัญชีนี้ยังไม่ใช่นักวาด / This account is not a painter yet") end
    if info.date ~= me.date then
      return app.alert { title = "Daily Paint", text = { "ไฟล์นี้ใช้จานสีของแคนวาสอื่น (" .. info.date .. ") แต่แคนวาสที่กำลังวาดคือ " .. me.date, "กด Palette → current sprite (DAY ว่าง) แล้วลองใหม่" } }
    end
    local frame = app.frame or app.activeFrame or 1
    local grid, st = collectGrid(spr, frame, info, { layer })
    if st.total == 0 then return app.alert("เลเยอร์นี้ยังไม่มีพิกเซล / This layer is empty") end
    local overlap = countOverlap(spr, grid)

    local d = Dialog { title = "Upload: " .. layer.name }
    d:label { text = "เลเยอร์ / Layer: " .. layer.name }
    d:newrow(); d:label { text = "พิกเซลในเลเยอร์ / Pixels: " .. fmt(st.total) }
    if st.approx > 0 then d:newrow(); d:label { text = "⚠ สีไม่ตรงจานสี (ปรับเป็นสีใกล้สุด) / Off-palette: " .. fmt(st.approx) } end
    if st.outside > 0 then d:newrow(); d:label { text = "⚠ อยู่นอกแคนวาส (ไม่ส่ง) / Outside canvas: " .. fmt(st.outside) } end
    if overlap and overlap > 0 then d:newrow(); d:label { text = "ทับพิกเซลที่มีอยู่แล้ว / Over existing pixels: " .. fmt(overlap) } end
    d:newrow(); d:label { text = string.format("พิกเซลของคุณบนแคนวาสนี้ / Your pixels on this canvas: %s", fmt(me.used)) }
    d:button { id = "ok", text = "Upload", focus = true }
    d:button { id = "copy", text = "Copy code instead" }
    d:button { id = "cancel", text = "Cancel" }
    d:show()

    if d.data.copy then
      local code = DP.encodeExport(info.date, grid)
      local copied = copyToClipboard(code)
      pcall(function() local f = io.open(tempFile("dailypaint-" .. layer.name:gsub("[^%w%-_]", "_") .. ".txt"), "w"); f:write(code); f:close() end)
      return app.alert { title = "Daily Paint", text = { copied and "คัดลอกโค้ดแล้ว วางในเว็บที่ปุ่ม 'วางโค้ดจาก Aseprite'" or "คัดลอกไม่สำเร็จ ลองใช้ Upload แทน" } }
    end
    if not d.data.ok then return end

    -- ส่งเป็นชุดละไม่เกิน 15,000 จุด
    local cells = {}
    for i, c in pairs(grid) do cells[#cells + 1] = { i % CANVAS, i // CANVAS, c } end
    local sent, used = 0, me.used
    for start = 1, #cells, 15000 do
      local parts = {}
      for k = start, math.min(start + 14999, #cells) do
        local c = cells[k]
        parts[#parts + 1] = "[" .. c[1] .. "," .. c[2] .. "," .. c[3] .. "]"
      end
      local file = tempFile("dailypaint-upload.json")
      local f = io.open(file, "w")
      f:write('{"day":"' .. info.date .. '","set":[' .. table.concat(parts, ",") .. "]}")
      f:close()
      local code, body = api("POST", "/api/canvas/today/pixels", token, file)
      os.remove(file)
      if code ~= 200 then
        return app.alert { title = "Daily Paint", text = { "ส่งไม่สำเร็จ / Upload failed (" .. code .. ")", DP.apiError(code, body), "ส่งไปแล้ว / Sent: " .. fmt(sent) } }
      end
      sent = sent + #parts
      used = tonumber(body:match('"used"%s*:%s*(%d+)')) or used
    end
    loadReference(spr, serverUrl(), info)
    app.refresh()
    dlg:modify { id = "acct", text = accountLabel() }
    app.alert { title = "Daily Paint", text = { "ส่งขึ้นเว็บแล้ว " .. fmt(sent) .. " พิกเซล ✓", string.format("พิกเซลของคุณบนแคนวาสนี้ / Your pixels on this canvas: %s", fmt(used)) } }
  end
}
dlg:newrow()
dlg:button {
  text = "Count pixels only",
  onclick = function()
    local spr = app.sprite or app.activeSprite
    local layer = app.layer or app.activeLayer
    if not spr or not layer then return app.alert("เลือกเลเยอร์ก่อน / Select a layer first") end
    local info = recall(spr) or getDay()
    if not info then return end
    local grid, st = collectGrid(spr, app.frame or app.activeFrame or 1, info, { layer })
    local overlap = countOverlap(spr, grid)
    app.alert { title = "Daily Paint · " .. layer.name, text = {
      "พิกเซล / Pixels: " .. fmt(st.total),
      "สีไม่ตรงจานสี / Off-palette: " .. fmt(st.approx),
      "นอกแคนวาส / Outside: " .. fmt(st.outside),
      "ทับของเดิม / Over existing: " .. (overlap and fmt(overlap) or "-"),
    } }
  end
}
dlg:newrow()
-- บันทึกเลเยอร์เป็นไฟล์ JSON (บรรทัดละจุด) แล้วไปเลือกไฟล์บนเว็บ ไม่ต้องเชื่อมบัญชี
dlg:button {
  text = "Export JSON file",
  onclick = function()
    local spr = app.sprite or app.activeSprite
    local layer = app.layer or app.activeLayer
    if not spr or not layer then return app.alert("เลือกเลเยอร์ก่อน / Select a layer first") end
    if layer.name == REF_LAYER or layer.name == BG_LAYER then return app.alert("เลเยอร์อ้างอิงส่งไม่ได้ เลือกเลเยอร์ที่คุณวาด / Pick your own layer, not the reference") end
    local info = recall(spr) or getDay()
    if not info then return end
    local grid, st = collectGrid(spr, app.frame or app.activeFrame or 1, info, { layer })
    if st.total == 0 then return app.alert("เลเยอร์นี้ยังไม่มีพิกเซล / This layer is empty") end
    local dir = app.fs.userDocsPath or app.fs.tempPath or "."
    local d = Dialog { title = "Export JSON file" }
    d:label { text = "พิกเซล / Pixels: " .. fmt(st.total) .. " · " .. (info.date or "") }
    d:newrow()
    d:file { id = "path", label = "File", save = true, filetypes = { "json", "txt" },
             filename = app.fs.joinPath(dir, "daily-paint-" .. (info.date or "layer") .. ".json") }
    d:button { id = "ok", text = "Save", focus = true }
    d:button { id = "cancel", text = "Cancel" }
    d:show()
    if not d.data.ok or not d.data.path or d.data.path == "" then return end
    local f = io.open(d.data.path, "wb")
    if not f then return app.alert("บันทึกไฟล์ไม่ได้ / Couldn't save the file") end
    f:write((DP.encodeExport(info.date, grid))); f:close()
    app.alert { title = "Daily Paint", text = {
      "บันทึกแล้ว " .. fmt(st.total) .. " พิกเซล / Saved " .. fmt(st.total) .. " pixels",
      d.data.path,
      "บนเว็บ: ปุ่มวางโค้ดจาก Aseprite › เลือกไฟล์ แล้วกดบันทึกลงแคนวาส",
      "On the website: Paste code from Aseprite › Choose file, then Save to canvas",
    } }
  end
}
dlg:show { wait = false }
dlg:modify { id = "acct", text = accountLabel() }
