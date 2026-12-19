// ภาษา: ไทย / English
(() => {
const D = {
  // เมนู
  'nav.paint': ['วาด', 'Paint'], 'nav.shop': ['ร้านภาพ', 'Shop'], 'nav.library': ['คลังภาพของฉัน', 'My library'],
  'nav.earnings': ['รายได้', 'Earnings'], 'nav.admin': ['ผู้ดูแล', 'Admin'],
  'auth.login': ['เข้าสู่ระบบ', 'Log in'], 'auth.logout': ['ออกจากระบบ', 'Log out'], 'auth.register': ['สมัครสมาชิก', 'Sign up'],
  'auth.regHint': ['สมัครฟรี ใช้แค่อีเมลกับรหัสผ่าน ระบบตั้งชื่อที่แสดงให้แบบสุ่ม เปลี่ยนเองได้ในหน้าตั้งค่า', 'Free — just an email and a password. You get a random display name that you can change in Settings.'], 'auth.passHint': ['อย่างน้อย 8 ตัว', 'At least 8 characters'], 'auth.show': ['แสดงรหัสผ่าน', 'Show password'],
  'auth.toReg': ['ยังไม่มีบัญชี? สมัครสมาชิก', 'No account yet? Sign up'], 'auth.toLogin': ['มีบัญชีแล้ว? เข้าสู่ระบบ', 'Have an account? Log in'],
  'auth.name': ['ชื่อที่แสดง (ไม่บังคับ)', 'Display name (optional)'], 'auth.namePh': ['เว้นว่าง = ใช้ชื่อจากอีเมล', 'Leave empty to use your email name'], 'auth.email': ['อีเมล', 'Email'], 'auth.pass': ['รหัสผ่าน', 'Password'],
  'auth.loggedOut': ['ออกจากระบบแล้ว', 'Logged out'], 'auth.or': ['หรือ', 'or'], 'legal.terms': ['ข้อกำหนดการใช้งาน', 'Terms of Use'], 'legal.privacy': ['นโยบายความเป็นส่วนตัว', 'Privacy Policy'], 'auth.google': ['ดำเนินการต่อด้วย Google', 'Continue with Google'],
  'auth.linked': ['ผูกบัญชีกับ Google แล้ว เพื่อความปลอดภัย รหัสผ่านเดิม รหัสเชื่อม Aseprite และเลข PromptPay ถูกล้าง ตั้งใหม่ได้ในหน้าตั้งค่าและหน้ารายได้', 'Your account is now linked to Google. For safety, the old password, Aseprite codes and PromptPay number were cleared. Set them again in Settings and Earnings.'],
  'autherr.expired': ['หมดเวลาเข้าสู่ระบบด้วย Google ลองกดใหม่อีกครั้ง', 'Google sign-in timed out. Please try again.'],
  'autherr.state': ['เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองกดใหม่อีกครั้ง', "Google sign-in didn't complete. Please try again."],
  'autherr.cancelled': ['ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว', 'Google sign-in was cancelled.'],
  'autherr.google': ['Google ตอบกลับไม่ถูกต้อง ลองใหม่อีกครั้ง', "Google's response wasn't valid. Please try again."],
  'autherr.unverified': ['อีเมลของบัญชี Google นี้ยังไม่ได้ยืนยัน', "This Google account's email isn't verified."],
  'autherr.conflict': ['อีเมลนี้ผูกกับบัญชี Google อื่นไว้แล้ว', 'This email is already linked to a different Google account.'], 'auth.welcome': ['ยินดีต้อนรับ {n}', 'Welcome, {n}'],
  'replay.btn': ['▶ เล่นย้อนการวาด', '▶ Replay the drawing'], 'replay.btnToday': ['▶ เล่นย้อนการวาดวันนี้', "▶ Replay today's drawing"],
  'replay.play': ['▶ เล่น', '▶ Play'], 'replay.pause': ['❚❚ หยุด', '❚❚ Pause'], 'replay.speed': ['ความเร็ว', 'Speed'], 'replay.pos': ['ตำแหน่ง', 'Position'],
  'replay.title': ['DAY {n} · เล่นย้อน', 'DAY {n} · Replay'],
  'replay.coarse': ['คุณยังไม่ได้ซื้อภาพนี้ จึงเล่นย้อนแบบหยาบ ซื้อภาพแล้วจะดูแบบละเอียดได้', "You haven't bought this picture, so the replay is coarse. Buy it to see the detailed replay."],
  'palx.title': ['ดาวน์โหลดจานสี:', 'Download palette:'],
  'close': ['ปิด', 'Close'], 'save': ['บันทึก', 'Save'], 'loading': ['กำลังโหลด…', 'Loading…'], 'err': ['เกิดข้อผิดพลาด', 'Something went wrong'],
  // หน้าวาด
  'paint.loading': ['กำลังโหลด…', 'Loading…'], 'paint.closesIn': ['แคนวาสปิดในอีก', 'Canvas closes in'],
  'paint.hoverHint': ['ชี้ที่แคนวาสเพื่อดูว่าใครวาด', 'Hover the canvas to see who painted'],
  'tool.brush': ['พู่กัน', 'Brush'], 'tool.erase': ['ยางลบ', 'Eraser'], 'tool.pick': ['ดูดสี', 'Pick color'], 'tool.move': ['เลื่อน', 'Pan'],
  'tool.brushT': ['พู่กัน (B)', 'Brush (B)'], 'tool.eraseT': ['ยางลบ ลบได้เฉพาะของตัวเอง (E)', 'Eraser — only your own pixels (E)'],
  'tool.pickT': ['ดูดสี (I หรือกด Alt ค้าง)', 'Pick color (I, or hold Alt)'], 'tool.moveT': ['เลื่อนดู (H หรือค้าง Space)', 'Pan (H or hold Space)'],
  'tool.size': ['ขนาดหัวแปรง', 'Brush size'], 'tool.undo': ['↶ ย้อน', '↶ Undo'], 'tool.redo': ['↷ ทำซ้ำ', '↷ Redo'], 'tool.clear': ['ล้าง', 'Clear'],
  'tool.undoT': ['ย้อนกลับ (Ctrl+Z)', 'Undo (Ctrl+Z)'], 'tool.redoT': ['ทำซ้ำ (Ctrl+Y)', 'Redo (Ctrl+Y)'], 'tool.clearT': ['ล้างที่ยังไม่บันทึก', 'Clear unsaved changes'],
  'tool.zOut': ['ซูมออก (-)', 'Zoom out (-)'], 'tool.zIn': ['ซูมเข้า (+)', 'Zoom in (+)'], 'tool.grid': ['ตาราง', 'Grid'], 'tool.gridT': ['เส้นตาราง (Ctrl+\')', 'Grid (Ctrl+\')'],
  'tool.line': ['เส้นตรง', 'Line'], 'tool.lineT': ['เส้นตรง (L) · Shift = 0/45/90°', 'Line (L) · Shift snaps 0/45/90°'],
  'tool.rect': ['สี่เหลี่ยม', 'Rectangle'], 'tool.rectT': ['สี่เหลี่ยม (U) · Shift = จัตุรัส', 'Rectangle (U) · Shift for square'],
  'tool.ellipse': ['วงรี', 'Ellipse'], 'tool.ellipseT': ['วงรี (Shift+U) · Shift = วงกลม', 'Ellipse (Shift+U) · Shift for circle'],
  'tool.fill': ['ถังเทสี', 'Paint bucket'], 'tool.fillT': ['ถังเทสี (G)', 'Paint bucket (G)'],
  'tool.select': ['เลือกพื้นที่', 'Marquee'], 'tool.selectT': ['เลือกพื้นที่แล้วลากย้ายพิกเซลของตัวเอง (M) · Delete ลบ · Esc ยกเลิก', 'Select, then drag to move your own pixels (M) · Delete erases · Esc deselects'],
  'opt.ppT': ['Pixel-perfect: ตัดพิกเซลมุมที่เกินในเส้นขนาด 1', 'Pixel-perfect: removes stray corner pixels on 1px strokes'],
  'opt.filled': ['เติมสีในรูปทรง', 'Filled shape'], 'opt.symX': ['วาดสมมาตร ซ้าย-ขวา', 'Mirror left–right'], 'opt.symY': ['วาดสมมาตร บน-ล่าง', 'Mirror top–bottom'],
  'ov.real': ['ขนาดจริง 1:1', 'Actual size 1:1'], 'ov.bad': ['เปิดไฟล์นี้ไม่ได้', "Couldn't open this file"],
  'stamp.btn': ['วางภาพลงแคนวาส', 'Place image on canvas'],
  'stamp.btnT': ['วางภาพลงแคนวาส (PNG หรือ .aseprite สีจะแปลงเป็นจานสีของแคนวาสนี้)', 'Place image on canvas (PNG or .aseprite, colors snap to this canvas\'s palette)'],
  'code.btnT': ['วางโค้ดจาก Aseprite', 'Paste code from Aseprite'],
  'stamp.ready': ['ชี้แล้วคลิกตรงที่จะวางภาพ (Esc ยกเลิก)', 'Point and click where to place it (Esc cancels)'],
  'stamp.big': ['ภาพใหญ่กว่า 256 พิกเซล ระบบย่อให้แล้ว', 'The image was larger than 256 px, so it was scaled down'],
  'stamp.placed': ['วางภาพแล้ว {n} พิกเซล อย่าลืมกดบันทึก', 'Placed {n} pixels. Remember to save.'],
  'code.btn': ['วางโค้ดจาก Aseprite', 'Paste code from Aseprite'], 'code.title': ['วางโค้ดจาก Aseprite', 'Paste code from Aseprite'],
  'code.desc': ['วางโค้ดจากสคริปต์ Aseprite (Copy code) รูปแบบ [{"point":{"x":..,"y":..},"color":..}] หรือแบบ DP1;', 'Paste the code from the Aseprite script (Copy code): [{"point":{"x":..,"y":..},"color":..}] or DP1;'],
  'code.skipped': ['ข้ามไป {n} จุด เพราะเลขสีเกินจานสีของแคนวาสนี้ (มีสี 0–{m})', 'Skipped {n} pixels whose color number is outside this canvas\'s palette (0–{m})'],
  'code.go': ['วางลงแคนวาส', 'Place on canvas'], 'code.bad': ['โค้ดไม่ถูกต้อง ลองคัดลอกใหม่ทั้งหมด', 'Invalid code. Copy the whole code again.'],
  'code.wrongDay': ['โค้ดนี้เป็นจานสีของ {a} แต่แคนวาสตอนนี้คือ {b} ใส่ DAY ให้ตรงแล้ว Export ใหม่', 'This code uses the palette for {a}, but the open canvas is {b}. Set the matching DAY and export again.'],
  'code.file': ['หรือเลือกไฟล์ .json / .txt ที่ Export จาก Aseprite', 'Or choose a .json / .txt file exported from Aseprite'],
  'code.badJson': ['ไฟล์หรือข้อความนี้ไม่ใช่ JSON ที่อ่านได้', "This file or text isn't readable JSON."],
  'code.empty': ['ไฟล์นี้ไม่มีพิกเซล', 'This file has no pixels.'],
  'code.tooMany': ['มีจุดมากเกินขนาดแคนวาส (65,536 จุด)', 'More points than the canvas holds (65,536).'],
  'code.tooBig': ['ไฟล์ใหญ่เกิน 8 MB', 'The file is larger than 8 MB.'],
  'code.badItem': ['จุดที่ {n} ไม่ถูกต้อง ต้องเป็นแบบ {"point":{"x":5,"y":67},"color":1}', 'Point {n} is invalid. Each point must look like {"point":{"x":5,"y":67},"color":1}.'],
  'code.outside': ['ข้ามไป {n} จุด เพราะอยู่นอกแคนวาส 256×256', 'Skipped {n} points outside the 256×256 canvas.'],
  'paint.savedPart': ['บันทึกได้ {a} จาก {b} จุด ที่เหลือยังไม่ได้บันทึก กดบันทึกอีกครั้ง', 'Saved {a} of {b}. The rest is still unsaved. Press Save again.'],
  'code.placed': ['วางจาก Aseprite แล้ว {n} พิกเซล อย่าลืมกดบันทึก', 'Placed {n} pixels from Aseprite. Remember to save.'],
  'ase.connTitle': ['เชื่อมกับ Aseprite', 'Connect Aseprite'],
  'ase.connDesc': ['สร้างรหัสแล้วใส่ในสคริปต์ Aseprite (ปุ่ม Connect account) เพื่อส่งเลเยอร์ขึ้นเว็บได้เลย รหัสนี้วาดพิกเซลได้อย่างเดียว ถอนเงินหรือเปลี่ยนรหัสผ่านไม่ได้', 'Create a code and paste it into the Aseprite script (Connect account) to upload layers directly. It can only paint pixels — no payouts, no password changes.'],
  'ase.connNew': ['สร้างรหัสเชื่อม Aseprite', 'Create Aseprite code'], 'ase.copy': ['คัดลอกรหัส', 'Copy code'], 'ase.copied': ['คัดลอกแล้ว', 'Copied'],
  'ase.once': ['รหัสนี้แสดงครั้งเดียว เก็บไว้ในสคริปต์ อย่าแชร์ให้คนอื่น', 'Shown only once. Keep it in the script and never share it.'],
  'ase.revoke': ['ยกเลิกรหัสทั้งหมด', 'Revoke all codes'], 'ase.revoked': ['ยกเลิกรหัสทั้งหมดแล้ว', 'All codes revoked'],
  'ase.statusNone': ['ยังไม่มีรหัสเชื่อม', 'No connection code yet'], 'ase.statusN': ['มีรหัสที่ใช้งานอยู่ {n} รหัส', '{n} active code(s)'],
  'ase.title': ['ใช้กับ Aseprite', 'Use with Aseprite'], 'ase.dl': ['ดาวน์โหลดสคริปต์ daily-paint.lua', 'Download script daily-paint.lua'],
  'ase.s1': ['Aseprite › File › Scripts › Open Scripts Folder แล้ววางไฟล์ลงไป กด Rescan Scripts Folder', 'Aseprite › File › Scripts › Open Scripts Folder, drop the file in, then Rescan Scripts Folder'],
  'ase.s2': ['File › Scripts › daily-paint ใส่เลข DAY (ว่าง = แคนวาสที่กำลังวาด) แล้วกด New canvas + palette', 'File › Scripts › daily-paint, enter the DAY (blank = the canvas being painted), press New canvas + palette'],
  'ase.s3': ['วาดด้วย 8 สีของวันนั้น แล้วกด Export code (คัดลอกให้อัตโนมัติ)', "Draw with that day's 8 colors, then press Export code (it's copied for you)"],
  'ase.s4': ['กลับมาที่นี่ วางโค้ดในช่องด้านบน กด “วางลงแคนวาส” แล้วกดบันทึก', 'Come back, paste the code in the box above, press “Place on canvas”, then Save'],
  'nav.settings': ['ตั้งค่า', 'Settings'], 'set.title': ['ตั้งค่า', 'Settings'], 'set.profile': ['โปรไฟล์', 'Profile'],
  'set.upload': ['อัปโหลดรูปโปรไฟล์', 'Upload profile picture'], 'set.remove': ['ใช้รูปพิกเซลอัตโนมัติแทน', 'Use the automatic pixel avatar'],
  'set.avHint': ['PNG / JPG / GIF ไม่เกิน 1.5 MB ระบบจะย่อเป็น 128×128', 'PNG / JPG / GIF up to 1.5 MB, resized to 128×128'],
  'set.name': ['ชื่อที่แสดง', 'Display name'], 'set.nameRule': ['เปลี่ยนชื่อได้ 30 วันครั้ง', 'You can change your name once every 30 days'], 'set.nameNext': ['เปลี่ยนชื่อได้อีกครั้งวันที่ {n}', 'You can change your name again on {n}'], 'set.password': ['เปลี่ยนรหัสผ่าน', 'Change password'],
  'set.pwCur': ['รหัสผ่านปัจจุบัน', 'Current password'], 'set.pwNew': ['รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)', 'New password (at least 8 characters)'],
  'set.pwGo': ['เปลี่ยนรหัสผ่าน', 'Change password'], 'set.saved': ['บันทึกแล้ว', 'Saved'], 'set.pwOk': ['เปลี่ยนรหัสผ่านแล้ว', 'Password changed'], 'set.pwNone': ['บัญชีนี้ยังไม่มีรหัสผ่าน ตั้งได้ภายใน 15 นาทีหลังเข้าสู่ระบบด้วย Google', 'This account has no password yet. You can set one within 15 minutes of signing in with Google.'],
  'set.avOk': ['อัปเดตรูปโปรไฟล์แล้ว', 'Profile picture updated'], 'set.avBig': ['รูปใหญ่เกินไป (สูงสุด 1.5 MB)', 'Image too large (max 1.5 MB)'],
  'ov.title': ['ภาพอ้างอิง (Overlay)', 'Reference image (Overlay)'],
  'ov.desc': ['วางภาพไว้บนแคนวาสเพื่อวาดตาม เห็นแค่คุณคนเดียว ไม่ถูกบันทึก', 'Lay an image over the canvas to trace. Only you see it; it is never saved.'],
  'ov.opacity': ['ความจาง', 'Opacity'], 'ov.show': ['แสดงภาพอ้างอิง', 'Show reference image'], 'ov.mine': ['แสดงเฉพาะพิกเซลของฉัน', 'Show only my pixels'],
  'paint.pxToday': ['พิกเซลของคุณบนแคนวาสนี้', 'your pixels on this canvas'], 'paint.share': ['≈ {n}% ของภาพ', '≈ {n}% of the picture'], 'paint.noChanges': ['ยังไม่มีการเปลี่ยนแปลง', 'No changes yet'],
  'paint.pending': ['มี {n} จุดที่ยังไม่บันทึก', '{n} unsaved changes'],
  'paint.save': ['บันทึกลงแคนวาส', 'Save to canvas'], 'paint.saving': ['กำลังบันทึก…', 'Saving…'],
  'paint.loginToPaint': ['เข้าสู่ระบบเพื่อวาด', 'Log in to paint'], 'paint.needPainter': ['ต้องเป็นนักวาดจึงจะบันทึกได้', 'Only painters can save'],
  'paint.tip': ['คีย์ลัดแบบ Aseprite: B ดินสอ · E ยางลบ · L เส้น · U สี่เหลี่ยม · Shift+U วงรี · G ถังสี · M เลือก · I ดูดสี · [ ] ขนาดแปรง · คลิกขวาลบ · ค้าง Space เลื่อน', 'Aseprite-style keys: B pencil · E eraser · L line · U rectangle · Shift+U ellipse · G bucket · M marquee · I eyedropper · [ ] brush size · right-click erases · hold Space to pan'],
  'paint.painters': ['นักวาดวันนี้', "Today's painters"], 'paint.nobody': ['ยังไม่มีใครวาดแคนวาสนี้', 'Nobody has painted this canvas yet'],
  'paint.you': ['คุณ', 'You'], 'paint.painter': ['นักวาด', 'Painter'], 'paint.by': ['วาดโดย', 'painted by'],
  'paint.color': ['สีที่ {n}', 'Color {n}'], 'paint.colorT': ['สีที่ {n}', 'Color {n}'], 'paint.palette': ['จานสีวันนี้', "Today's palette"],
  'paint.notPainter': ['บัญชีนี้ยังไม่ใช่นักวาด ให้ผู้ดูแลตั้งสิทธิ์ให้ก่อน', 'This account is not a painter yet. Ask the admin to set it.'],
  'paint.closed': ['แคนวาสนี้ปิดแล้ว', 'This canvas is closed'],
  'paint.saved': ['บันทึกแล้ว ทุกคนเห็นพิกเซลของคุณแล้ว', 'Saved — everyone can see your pixels now'],
  'paint.loadFail': ['โหลดแคนวาสไม่สำเร็จ: {n}', 'Could not load the canvas: {n}'],
  // ร้าน
  'shop.title': ['ร้านภาพ', 'Shop'],
  'shop.lead': ['ภาพของแต่ละวันเปิดขายหลังแคนวาสปิด ผู้ซื้อได้ไฟล์ PNG ขนาด 2048×2048 พร้อมเลขฉบับ เงิน 90% แบ่งให้นักวาดตามจำนวนพิกเซล', "Each day's picture goes on sale when its canvas closes. Buyers get a 2048×2048 PNG with an edition number. 90% of the money goes to the painters by pixel count."],
  'shop.leadNoShare': ['ภาพของแต่ละวันเปิดขายหลังแคนวาสปิด ผู้ซื้อได้ไฟล์ PNG ขนาด 2048×2048 พร้อมเลขฉบับ', "Each day's picture goes on sale when its canvas closes. Buyers get a 2048×2048 PNG with an edition number."],
  'lib.test': ['ออเดอร์ทดสอบ (ไม่นับเป็นยอดขาย ไม่มีเลขฉบับ) · PNG 2048×2048', 'Test order (not counted as a sale, no edition number) · PNG 2048×2048'],
  'pay.gotTest': ['ออเดอร์ทดสอบจ่ายสำเร็จ (ไม่นับเป็นยอดขาย) ภาพอยู่ในคลังภาพของฉัน', 'Test order paid (not counted as a sale). The picture is in My library.'],
  'shop.empty': ['ยังไม่มีภาพที่เสร็จแล้ว ภาพจะขึ้นที่นี่เมื่อแคนวาสวาดเสร็จ', 'No finished pictures yet. A picture appears here once its canvas is finished.'],
  'shop.px': ['{n} พิกเซล', '{n} pixels'], 'shop.sold': ['ขายแล้ว {n} ฉบับ', '{n} sold'], 'shop.by': ['โดย', 'By'],
  'shop.buy': ['ซื้อ {n}', 'Buy {n}'], 'shop.closed': ['ปิดการขายแล้ว', 'Sale ended'], 'shop.onSale': ['เปิดขายอยู่', 'On sale now'], 'shop.endsIn': ['ปิดขายในอีก {n}', 'Sale ends in {n}'],
  'shop.launch': ['ราคาเปิดตัวเหลืออีก {t} จากนั้น {n}', 'Launch price for {t} more, then {n}'],
  'shop.finished': ['จบเมื่อ {n}', 'Finished {n}'],
  'pay.scan': ['สแกนจ่าย {n} ด้วย PromptPay', 'Scan to pay {n} with PromptPay'], 'pay.qr': ['QR PromptPay', 'PromptPay QR code'],
  'pay.wait': ['รอการชำระเงิน… ระบบจะอัปเดตเองเมื่อจ่ายสำเร็จ', 'Waiting for payment… this updates by itself once you pay.'],
  'pay.ok': ['ชำระเงินสำเร็จ', 'Payment complete'], 'pay.got': ['คุณได้ภาพฉบับที่ {n} แล้ว ภาพอยู่ในคลังภาพของคุณตลอด', 'You own edition #{n}. It stays in your library.'],
  'pay.fail': ['รายการชำระเงินหมดอายุหรือไม่สำเร็จ ลองกดซื้อใหม่', 'The payment expired or failed. Please try buying again.'],
  'pay.download': ['ดาวน์โหลดภาพ', 'Download image'],
  'pay.choose': ['เลือกวิธีจ่าย', 'Choose how to pay'], 'pay.mPP': ['PromptPay', 'PromptPay'], 'pay.mPPd': ['สแกน QR ด้วยแอปธนาคาร', 'Scan a QR code with your banking app'],
  'pay.mCard': ['บัตรเครดิต / เดบิต', 'Credit / debit card'], 'pay.mCardd': ['Visa, Mastercard, JCB ผ่าน Omise', 'Visa, Mastercard, JCB via Omise'],
  'pay.mCarddS': ['บัตร, Apple Pay, Google Pay ผ่าน Stripe', 'Card, Apple Pay, Google Pay via Stripe'], 'pay.mPPdS': ['สแกน QR ด้วยแอปธนาคาร ผ่าน Stripe', 'Scan a QR code with your banking app, via Stripe'],
  'pay.test': ['โหมดทดสอบ (ผู้ดูแลเห็นคนเดียว)', 'Test mode (only admins see this)'],
  'pay.mPayPald': ['จ่ายด้วยบัญชี PayPal หรือบัตรผ่าน PayPal', 'Pay with your PayPal account or a card through PayPal'],
  'pay.card': ['กำลังตัดบัตร', 'Charging your card'], 'pay.cardGo': ['จ่ายเงิน', 'Pay'], 'pay.check': ['กำลังตรวจสอบการชำระเงิน', 'Checking your payment'],
  'pay.cardFail': ['เปิดฟอร์มบัตรไม่สำเร็จ ลองใหม่อีกครั้ง', "Couldn't open the card form. Please try again."], 'pay.none': ['ตอนนี้ยังไม่เปิดรับชำระเงิน', 'Payments are not open yet.'],
  // คลังภาพ
  'lib.title': ['คลังภาพของฉัน', 'My library'], 'lib.login': ['เข้าสู่ระบบเพื่อดูภาพที่คุณซื้อ', 'Log in to see the pictures you bought'],
  'lib.empty': ['ยังไม่มีภาพ ไปเลือกซื้อได้ที่', 'No pictures yet. Browse the'], 'lib.edition': ['ฉบับที่ {a} จาก {b} · PNG 2048×2048', 'Edition {a} of {b} · PNG 2048×2048'],
  // รายได้
  'earn.title': ['รายได้ของฉัน', 'My earnings'], 'earn.balance': ['ยอดถอนได้', 'Available balance'],
  'earn.pp': ['PromptPay สำหรับรับเงิน', 'PromptPay for payouts'], 'earn.ppPh': ['เบอร์โทรหรือเลขบัตรประชาชน', 'Phone or national ID number'],
  'earn.amount': ['จำนวนที่ถอน (บาท)', 'Amount to withdraw (THB)'], 'earn.withdraw': ['ขอถอนเงิน', 'Request payout'],
  'earn.min': ['ถอนขั้นต่ำ {n} · ผู้ดูแลจะโอนให้ทาง PromptPay', 'Minimum {n} · the admin transfers by PromptPay'],
  'earn.history': ['ประวัติ', 'History'], 'earn.none': ['ยังไม่มีรายการ', 'Nothing yet'], 'earn.req': ['คำขอถอน ({n})', 'Payout request ({n})'],
  'earn.ppSaved': ['บันทึก PromptPay แล้ว', 'PromptPay saved'], 'earn.ppPw': ['รหัสผ่าน (ใช้ยืนยันเมื่อเปลี่ยนเลข)', 'Password (needed to change the number)'],
  'paint.started': ['เริ่มวาด {n}', 'Started {n}'],
  'paint.dayChanged': ['แคนวาสนี้จบแล้วและเริ่มแผ่นใหม่ งานที่ยังไม่บันทึกส่งไม่ได้แล้ว', 'A new day started. Unsaved changes from yesterday can no longer be saved.'], 'earn.sent': ['ส่งคำขอถอนเงินแล้ว', 'Payout requested'],
  'k.earning': ['รายได้จากภาพ', 'Picture sale'], 'k.payout': ['ถอนเงิน', 'Payout'], 'k.payout_reversal': ['คืนยอดที่ถูกปฏิเสธ', 'Rejected payout returned'], 'k.refund': ['หักคืนเพราะผู้ซื้อได้เงินคืน', 'Deducted for a buyer refund'],
  's.requested': ['รอโอน', 'Waiting'], 's.paid': ['โอนแล้ว', 'Paid'], 's.rejected': ['ถูกปฏิเสธ', 'Rejected'],
  // ผู้ดูแล
  'adm.title': ['ผู้ดูแลระบบ', 'Admin'], 'adm.overview': ['ภาพรวม', 'Overview'], 'adm.theme': ['ธีมและราคา', 'Theme and price'],
  'adm.day': ['วัน', 'Day'], 'adm.themeL': ['ธีม', 'Theme'], 'adm.price': ['ราคา (บาท)', 'Price (THB)'],
  'adm.users': ['ผู้ใช้', 'Users'], 'adm.usersHint': ['ตั้งเพื่อนๆ เป็น “นักวาด” เพื่อให้วาดและรับส่วนแบ่งได้', 'Set your friends as “Painter” so they can paint and earn a share.'],
  'adm.payouts': ['คำขอถอนเงิน', 'Payout requests'], 'adm.payHint': ['โอนผ่าน PromptPay ให้เรียบร้อยก่อน แล้วค่อยกด “โอนแล้ว”', 'Send the PromptPay transfer first, then press “Paid”.'],
  'adm.sold': ['ภาพที่ขายได้', 'Pictures sold'], 'adm.gross': ['ยอดขาย', 'Gross sales'], 'adm.net': ['สุทธิหลังค่าธรรมเนียม', 'Net after fees'], 'adm.platform': ['ส่วนของแพลตฟอร์ม', 'Platform share'],
  'adm.paidBtn': ['โอนแล้ว', 'Paid'], 'adm.reject': ['ปฏิเสธ', 'Reject'], 'adm.noReq': ['ไม่มีคำขอ', 'No requests'],
  'adm.today': ['วันนี้ ({n})', 'Today ({n})'], 'adm.tomorrow': ['พรุ่งนี้ ({n})', 'Tomorrow ({n})'],
  'adm.roleOk': ['เปลี่ยนสิทธิ์แล้ว (ผู้ใช้ต้องรีเฟรชหน้า)', 'Role changed (the user needs to refresh)'], 'adm.updated': ['อัปเดตแล้ว', 'Updated'],
  'adm.themeOk': ['บันทึกธีมและราคาแล้ว', 'Theme and price saved'],
  'adm.launch': ['ราคาเปิดตัว (บาท, ว่าง = ไม่มี)', 'Launch price (THB, blank = none)'],
  'adm.launchHint': ['ราคาเปิดตัวใช้ {n} ชั่วโมงแรกหลังจบแคนวาส แล้วเป็นราคาปกติ', 'The launch price applies for the first {n} hours after the canvas is finished, then the regular price applies'],
  'adm.cur': ['กำลังวาด: DAY {n}', 'Painting now: DAY {n}'], 'adm.sale': ['ขายอยู่: DAY {n}', 'On sale: DAY {n}'],
  'adm.finish': ['จบแคนวาสนี้', 'Finish this canvas'],
  'adm.finishHint': ['ล็อก DAY {n} แล้วเปิดขาย และเริ่มแคนวาสถัดไปด้วยธีมนี้และจานสีสุ่มใหม่', 'Locks DAY {n}, puts it on sale, and starts the next canvas with this theme and a new random palette'],
  'adm.nextTheme': ['ธีมแคนวาสถัดไป (ไทย)', 'Next canvas theme (Thai)'], 'adm.nextThemeEn': ['ธีมแคนวาสถัดไป (อังกฤษ)', 'Next canvas theme (English)'],
  'adm.regular': ['ราคาปกติ (บาท)', 'Regular price (THB)'],
  'adm.finishConfirm': ['จบ DAY {n} ใช่ไหม หลังจากนี้จะวาดเพิ่มบนแผ่นนี้ไม่ได้ และภาพจะเปิดขายทันที', 'Finish DAY {n}? Nobody can paint on it after this, and the picture goes on sale right away.'],
  'adm.finishOk': ['จบ DAY {a} แล้ว เริ่ม DAY {b}', 'DAY {a} finished. DAY {b} started.'],
  'adm.themeTh': ['ธีม (ไทย)', 'Theme (Thai)'], 'adm.themeEn': ['ธีม (อังกฤษ)', 'Theme (English)'],
  'adm.reroll': ['สุ่มจานสีใหม่', 'New random palette'], 'adm.rerollOk': ['สุ่มจานสีใหม่แล้ว', 'New palette picked'],
  'r.buyer': ['ผู้ซื้อ', 'Buyer'], 'r.painter': ['นักวาด', 'Painter'], 'r.admin': ['ผู้ดูแล', 'Admin'],
};

// ข้อความผิดพลาดจากเซิร์ฟเวอร์ (ภาษาไทย) → อังกฤษ
const ERR = {
  'ข้อมูลพิกเซลไม่ถูกต้อง': 'Invalid pixel data', 'คำสั่งไม่ถูกต้อง': 'Invalid action', 'ตั้งค่าเบอร์ PromptPay ก่อนถอนเงิน': 'Set your PromptPay number before withdrawing',
  'ต้องเข้าสู่ระบบก่อน': 'Please log in first', 'ภาพนี้ไม่ได้เปิดขายแล้ว': 'This picture is no longer on sale', 'ยอดเงินไม่พอ': 'Not enough balance',
  'ยังไม่มีภาพ': 'No image yet', 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว': 'Password must be at least 8 characters', 'ราคาต่ำสุด 20 บาท': 'Minimum price is 20 THB',
  'รายการนี้ดำเนินการไปแล้ว': 'This request was already handled', 'ลิงก์หมดอายุ กลับไปที่คลังภาพแล้วกดดาวน์โหลดใหม่': 'Link expired. Go back to your library and download again.',
  'วันที่ไม่ถูกต้อง': 'Invalid date', 'สร้างรายการชำระเงินไม่สำเร็จ ลองใหม่อีกครั้ง': 'Could not create the payment. Please try again.', 'สิทธิ์ไม่ถูกต้อง': 'Invalid role',
  'ส่งพิกเซลมากเกินไปในครั้งเดียว': 'Too many pixels in one save', 'อีเมลนี้มีบัญชีแล้ว': 'This email already has an account',
  'อีเมลหรือรหัสผ่านไม่ถูกต้อง': 'Wrong email or password', 'อีเมลไม่ถูกต้อง': 'Invalid email', 'แก้ได้เฉพาะแคนวาสที่ยังไม่ปิด': 'Only open canvases can be changed', 'เปลี่ยนจานสีได้เฉพาะแคนวาสที่ยังไม่มีใครวาด': 'The palette can only change before anyone paints',
  'แคนวาสวันนี้ปิดแล้ว': "Today's canvas is closed", 'โทเคนไม่ถูกต้องหรือหมดอายุ': 'Your session expired. Please log in again.', 'ไม่พบคำสั่งซื้อ': 'Order not found',
  'ไม่พบบัญชีนี้แล้ว': 'Account not found', 'ไม่พบผู้ใช้': 'User not found', 'ไม่พบไฟล์': 'File not found', 'ไม่มีสิทธิ์ทำรายการนี้': "You don't have permission for this", 'ไฟล์รูปไม่ถูกต้อง': 'Invalid image file', 'วันนี้มีสี 0–': 'Today has colors 0–', 'จานสีไม่ตรงกับแคนวาสวันนี้ โหลดจานสีของวันนี้ใหม่ก่อนส่ง': "The palette doesn't match today's canvas. Reload today's palette first.", 'รูปใหญ่เกินไป (สูงสุด 1.5 MB)': 'Image too large (max 1.5 MB)', 'รหัสผ่านปัจจุบันไม่ถูกต้อง': 'Current password is wrong', 'ใส่รหัสผ่านให้ถูกต้องก่อนเปลี่ยนเลข PromptPay': 'Enter your correct password to change the PromptPay number', 'เลข PromptPay ต้องเป็นเบอร์โทร 10 หลัก หรือเลขบัตร 13 หลัก': 'PromptPay must be a 10-digit phone or 13-digit ID number', 'ไม่มีแคนวาสของวันนั้น': 'No canvas for that day', 'ช่องทางจ่ายนี้ยังไม่เปิดใช้': "This payment method isn't available", 'ข้อมูลบัตรไม่ถูกต้อง': 'Invalid card details', 'ตัดบัตรไม่สำเร็จ ตรวจข้อมูลบัตรแล้วลองใหม่': "The card couldn't be charged. Check the details and try again.", 'บัตรถูกปฏิเสธ ลองบัตรอื่นหรือช่องทางอื่น': 'The card was declined. Try another card or payment method.', 'ตั้งรหัสผ่านในหน้าตั้งค่าก่อนเปลี่ยนเลข PromptPay': 'Set a password in Settings before changing the PromptPay number', 'เข้าสู่ระบบด้วย Google อีกครั้งก่อนตั้งรหัสผ่าน': 'Sign in with Google again before setting a password', 'แก้ได้เฉพาะแคนวาสวันนี้หรือพรุ่งนี้': "Only today's or tomorrow's canvas can be changed", 'ราคาสูงสุด 100,000 บาท': 'Maximum price is 100,000 THB', 'เปลี่ยนชื่อได้ 30 วันครั้ง': 'You can change your name once every 30 days',
  'เซิร์ฟเวอร์ขัดข้อง ลองใหม่อีกครั้ง': 'Server error. Please try again.', 'เกิดข้อผิดพลาด': 'Something went wrong', 'ทำรายการถี่เกินไป รอสักครู่แล้วลองใหม่': 'Too many requests. Please wait a moment and try again.', 'ใส่รหัสผิดหลายครั้ง รอ 15 นาทีแล้วลองใหม่': 'Too many wrong passwords. Please wait 15 minutes and try again.',
};

let lang = 'th';
try { lang = localStorage.getItem('lang') || ((navigator.language || '').startsWith('th') ? 'th' : 'en'); } catch {}
const ix = () => (lang === 'en' ? 1 : 0);

window.I18N = {
  get lang() { return lang; },
  locale: () => (lang === 'en' ? 'en-GB' : 'th-TH'),
  t(key, vars) {
    let s = D[key] ? D[key][ix()] : key;
    if (vars !== undefined) s = typeof vars === 'object' ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : s.replace(/\{n\}/g, vars);
    return s;
  },
  err(msg) {
    if (lang === 'th' || !msg) return msg;
    if (ERR[msg]) return ERR[msg];
    let m = msg.match(/^วันนี้มีสี 0–(\d+) เท่านั้น$/); if (m) return `Today only has colors 0–${m[1]}`;
    m = msg.match(/^ถอนขั้นต่ำ ([\d.]+) บาท$/); if (m) return `Minimum payout is ${m[1]} THB`;
    return msg;
  },
  apply(root = document) {
    document.documentElement.lang = lang;
    root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = window.I18N.t(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = window.I18N.t(el.dataset.i18nPh); });
    root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = window.I18N.t(el.dataset.i18nTitle); });
    root.querySelectorAll('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', window.I18N.t(el.dataset.i18nAria)); });
    document.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
  },
  set(l) { lang = l === 'en' ? 'en' : 'th'; try { localStorage.setItem('lang', lang); } catch {} window.I18N.apply(); window.dispatchEvent(new Event('langchange')); },
};
})();
