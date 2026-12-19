-- ============================================================
--  Daily Paint (เพ้นท์รวมรายวัน) for Aseprite
--  ใส่เลข DAY → โหลดจานสีของวันนั้น + แคนวาส 256x256
--  วาดเสร็จ → Export code → วางโค้ดในเว็บ (ปุ่ม "วางโค้ดจาก Aseprite")
--
--  ติดตั้ง: Aseprite > File > Scripts > Open Scripts Folder
--          วางไฟล์นี้ลงไป แล้วกด File > Scripts > Rescan Scripts Folder
--  ใช้งาน: File > Scripts > daily-paint
--  ต้องมี curl ในเครื่อง (Windows 10+, macOS, Linux มีให้แล้ว)
--  Aseprite จะถามสิทธิ์ให้สคริปต์รันคำสั่ง (curl) ให้กดอนุญาต
-- ============================================================

local SERVER = "{{PUBLIC_URL}}"
local REF_LAYER = "Canvas (reference)"
local CANVAS = 256

-- ---------- โค้ดส่วนกลาง (ไม่ใช้ Aseprite API: ทดสอบแยกได้) ----------
local DP = {}

-- grid: ตาราง [y*256 + x] = ลำดับสี 0-7 (nil = ว่าง)
-- คืนค่าโค้ด "DP1;วันที่;x;y;w;h;ข้อมูล" และจำนวนพิกเซล
-- ข้อมูล = run-length: [จำนวนซ้ำ]ตัวอักษร โดย a-h = สี 0-7, . = ว่าง (เช่น 12a.3c)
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
      local ch = v and string.char(97 + v) or "."   -- a-h = สี 0-7, . = ว่าง
      if ch == prev then run = run + 1 else flush(); prev, run = ch, 1 end
    end
  end
  flush()
  return string.format("DP1;%s;%d;%d;%d;%d;%s", date, x0, y0, x1 - x0 + 1, y1 - y0 + 1, table.concat(out)), n
end

-- แปลงสี RGB เป็นสีที่ใกล้ที่สุดในจานสี (palette = {{r,g,b},...} 8 สี) คืนค่า 0-7
function DP.nearest(palette, r, g, b)
  local best, bd = 0, math.huge
  for i, c in ipairs(palette) do
    local d = 2 * (r - c[1]) ^ 2 + 4 * (g - c[2]) ^ 2 + 3 * (b - c[3]) ^ 2
    if d < bd then best, bd = i - 1, d end
  end
  return best
end

-- อ่านข้อความจากเซิร์ฟเวอร์: บรรทัด date, number, theme, แล้วสี 8 บรรทัด
function DP.parseDay(text)
  local lines = {}
  for line in (text or ""):gmatch("[^\r\n]+") do lines[#lines + 1] = line end
  if #lines < 11 or not lines[1]:match("^%d%d%d%d%-%d%d%-%d%d$") then return nil end
  local info = { date = lines[1], number = tonumber(lines[2]), theme = lines[3], hex = {}, palette = {} }
  for i = 4, 11 do
    local h = lines[i]:match("^#?(%x%x%x%x%x%x)$")
    if not h then return nil end
    info.hex[#info.hex + 1] = "#" .. h
    info.palette[#info.palette + 1] = { tonumber(h:sub(1, 2), 16), tonumber(h:sub(3, 4), 16), tonumber(h:sub(5, 6), 16) }
  end
  return info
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

local function q(s) return '"' .. s .. '"' end

local function fetchText(server, path)
  return sh("curl -fsSL " .. q(server .. path))
end

local function fetchFile(server, path, dest)
  sh("curl -fsSL -o " .. q(dest) .. " " .. q(server .. path))
  return app.fs.isFile(dest)
end

local function tempFile(name)
  local dir = app.fs.tempPath or "."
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
  local pal = Palette(9)
  pal:setColor(0, Color { r = 0, g = 0, b = 0, a = 0 })
  for i, c in ipairs(info.palette) do pal:setColor(i, Color { r = c[1], g = c[2], b = c[3], a = 255 }) end
  spr:setPalette(pal)
end

local function findRef(spr)
  for _, l in ipairs(spr.layers) do if l.name == REF_LAYER then return l end end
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
  return #info.palette == 8 and info or nil
end

-- รวมทุกเลเยอร์ที่มองเห็น (ยกเว้นเลเยอร์อ้างอิง) จากบนลงล่าง แล้วแปลงเป็นลำดับสี
local function collectGrid(spr, frame, info)
  local grid, pc = {}, app.pixelColor
  local indexed = spr.colorMode == ColorMode.INDEXED
  local spal = spr.palettes[1]
  local function visit(layers)
    for li = #layers, 1, -1 do
      local layer = layers[li]
      if layer.isVisible and layer.name ~= REF_LAYER then
        if layer.isGroup then
          visit(layer.layers)
        elseif layer.isImage then
          local cel = layer:cel(frame)
          if cel then
            local img, pos = cel.image, cel.position
            for it in img:pixels() do
              local x, y = it.x + pos.x, it.y + pos.y
              if x >= 0 and y >= 0 and x < CANVAS and y < CANVAS then
                local i = y * CANVAS + x
                if grid[i] == nil then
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
                  if a and a >= 128 then grid[i] = DP.nearest(info.palette, r, g, b) end
                end
              end
            end
          end
        end
      end
    end
  end
  visit(spr.layers)
  return grid
end

-- ---------- หน้าต่างหลัก ----------
local dlg = Dialog { title = "Daily Paint" }

local function serverUrl() return (dlg.data.server or SERVER):gsub("/+$", "") end

local function getDay()
  local n = tonumber(dlg.data.day or "")
  if n and n < 1 then n = nil end  -- ช่องว่าง (0) = วันนี้
  local path = "/api/aseprite/day" .. (n and ("?n=" .. math.floor(n)) or "")
  local info = DP.parseDay(fetchText(serverUrl(), path))
  if not info then
    app.alert { title = "Daily Paint", text = { "โหลดจานสีไม่สำเร็จ / Couldn't load the palette.", "ตรวจที่อยู่เซิร์ฟเวอร์และเลข DAY / Check the server and DAY number." } }
  end
  return info
end

dlg:entry { id = "server", label = "Server", text = SERVER }
dlg:number { id = "day", label = "DAY (ว่าง = วันนี้)", text = "", decimals = 0 }
dlg:separator()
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
    app.alert { title = "Daily Paint", text = { "DAY " .. tostring(info.number) .. " · " .. (info.theme or ""), "วาดในเลเยอร์ Drawing ด้วย 8 สีนี้ แล้วกด 3) Export code" } }
  end
}
dlg:newrow()
dlg:button {
  text = "2) Palette → current sprite",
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
dlg:separator()
dlg:button {
  text = "3) Export code",
  focus = true,
  onclick = function()
    local spr = app.sprite or app.activeSprite
    if not spr then return app.alert("เปิดไฟล์ก่อน / Open a sprite first") end
    local info = recall(spr) or getDay()
    if not info then return end
    local frame = app.frame or app.activeFrame or 1
    local grid = collectGrid(spr, frame, info)
    local code, n = DP.encode(info.date, grid)
    if not code then return app.alert("ยังไม่มีพิกเซล / Nothing drawn yet") end
    local copied = copyToClipboard(code)
    local file = tempFile("dailypaint-code-" .. info.date .. ".txt")
    pcall(function() local f = io.open(file, "w"); f:write(code); f:close() end)
    local out = Dialog { title = "Daily Paint code" }
    out:label { text = string.format("%s · %d px%s", info.date, n, copied and " · copied!" or "") }
    out:entry { id = "code", text = code }
    out:label { text = "วางโค้ดนี้ในเว็บ: ปุ่ม 'วางโค้ดจาก Aseprite'" }
    out:label { text = "Saved: " .. file }
    out:button { text = "OK" }
    out:show()
  end
}
dlg:show { wait = false }
