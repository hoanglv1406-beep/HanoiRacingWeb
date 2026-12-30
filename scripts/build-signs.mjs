// Vẽ bảng biển hiệu, lan can, bạt che, chậu cây (2048 x 2048, có độ trong suốt) vào data/build/look/kit_c.png.
// Tên cửa hiệu là hư cấu, không dùng tên hay logo thương hiệu nào. Vẽ bằng Chrome vì cần dấu tiếng Việt đúng.
// Dùng: node scripts/build-signs.mjs   Sau đó: node scripts/build-textures.mjs kit_c
// Bố cục (điểm ảnh): 0-1280 bốn cột mười hàng biển ngang 512x128; 1280-1664 mười sáu biển dọc 128x384;
// 1664-1792 bốn kiểu lan can 512x128; 1792-2048 tám ô 256: ba bạt sọc, bạt trơn, hai chậu cây, cờ (dưới cờ là ba chữ của Tháp Bút), lồng sắt.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { openChrome } from "./browser.mjs";

const face = (name, weight) => readFileSync(`node_modules/@fontsource/${name}/${weight}.css`, "utf8").replace(/url\(\.\/files\/([^)]+\.woff2)\)/g, (_, file) => `url(data:font/woff2;base64,${readFileSync(`node_modules/@fontsource/${name}/files/${file}`).toString("base64")})`).replace(/,\s*url\(\.\/files\/[^)]+\.woff\) format\('woff'\)/g, "");
const css = [["be-vietnam-pro", 700], ["be-vietnam-pro", 500], ["lobster", 400], ["oswald", 600], ["playfair-display", 700]].map(([n, w]) => face(n, w)).join("\n");
const leaves = `data:image/png;base64,${readFileSync("data/build/look/leaf_c.png").toString("base64")}`;

const draw = async (leafUrl) => {
  const V = "Be Vietnam Pro", L = "Lobster", O = "Oswald", P = "Playfair Display";
  for (const f of [`700 40px "${V}"`, `500 40px "${V}"`, `400 40px "${L}"`, `600 40px "${O}"`, `700 40px "${P}"`]) { const got = await document.fonts.load(f, "Phở Hà Nội ƯỚC ệ"); if (!got.length) throw new Error(`thiếu phông ${f}`); }
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 2048; const g = canvas.getContext("2d");
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** [dòng chính, dòng phụ, nền, chữ, phông, màu nhấn] */
  const signs = [
    ["PHỞ BÒ CỤ TẰM", "Gia truyền · Mở cửa 6h đến 22h", "#b3261e", "#ffe9a8", V, "#f6c445"], ["Cà phê Mây Chiều", "Cà phê trứng · Sữa chua đánh đá", "#3a2a20", "#f0dcc0", L, "#b98a55"], ["TẠP HÓA CÔ LỤA", "Bánh kẹo · Nước ngọt · Đồ khô", "#1f5fa8", "#ffffff", V, "#ffd23f"], ["Nhà thuốc An Khê", "Bán thuốc theo đơn", "#e9f3ec", "#157347", V, "#157347"],
    ["BÚN CHẢ NGÕ GIÓ", "Nem cua bể · Trà đá", "#f2d14b", "#8c1d18", V, "#8c1d18"], ["May đo Thanh Nhã", "Áo dài · Veston · Sửa quần áo", "#5b2a4e", "#f5d9e6", P, "#d7a5c0"], ["ĐIỆN MÁY SÓNG BIỂN", "Điều hòa · Tủ lạnh · Trả góp", "#0f3f86", "#ffffff", O, "#ff7a1a"], ["Hiệu ảnh Trăng Non", "Ảnh thẻ lấy ngay · In ảnh", "#222a35", "#f4f4f0", L, "#6fb7d6"],
    ["KÍNH MẮT TINH TƯỜNG", "Đo mắt miễn phí", "#f5f5f2", "#1d3b73", V, "#d8342b"], ["Bánh mì Cô Út Hiền", "Pa tê · Trứng · Xúc xích", "#e57b22", "#fff6e2", L, "#7a2f10"], ["KHÁCH SẠN SEN HỒNG", "Hotel · Phòng nghỉ ngày và đêm", "#7b1f2b", "#f8e3b0", P, "#d9b45b"], ["Tranh lụa Vân Hà", "Tranh sơn mài · Quà lưu niệm", "#234a3d", "#ead9a8", P, "#c4a95c"],
    ["GIÀY DA BƯỚC ÊM", "Đóng giày theo yêu cầu", "#2d2521", "#e8c793", O, "#a8733a"], ["Trà sen Hương Đồng", "Trà ướp sen · Ô mai", "#dfe9d2", "#2f5a2c", L, "#c9668a"], ["VÀNG BẠC KIM NHẬT", "Mua bán · Chế tác trang sức", "#b61f1f", "#ffd95c", P, "#ffd95c"], ["Sách cũ Góc Phố", "Mua bán sách báo cũ", "#c9b48b", "#3f2c1a", P, "#7b5a34"],
    ["CHÈ BỐN MÙA BÀ ĐỊNH", "Chè sen · Bánh trôi tàu", "#f7ead0", "#a12c22", V, "#4c7a3a"], ["Đồ chơi Tí Hon", "Đồ chơi gỗ · Đèn ông sao", "#f0b81f", "#1e4f9c", L, "#d2352b"], ["SIM THẺ ANH KHOA", "Sửa điện thoại lấy ngay", "#d6261f", "#ffffff", V, "#ffe04a"], ["Hoa tươi Ngọc Mai", "Điện hoa · Hoa cưới", "#f3dfe6", "#9c2458", L, "#4d8a4b"],
    ["VĂN PHÒNG PHẨM ÁNH DƯƠNG", "Photocopy · In màu · Đóng sách", "#ffffff", "#0b57a4", V, "#e8412f"], ["Lụa tơ tằm Mộc Miên", "Khăn lụa · Áo dài may sẵn", "#8d3b4a", "#f7e6da", P, "#e0b7a0"], ["CƠM RANG PHỐ NHỎ", "Phở xào · Cơm rang dưa bò", "#ffcf33", "#b01e16", V, "#b01e16"], ["Cắt tóc Hoàng Gia Bảo", "Cắt tóc nam · Gội đầu", "#1b2f4d", "#f0f0ee", O, "#d23b36"],
    ["BÁNH CỐM HẠT NGỌC", "Bánh cốm · Bánh xu xê", "#2f7d3b", "#fff3c4", V, "#f3c13a"], ["Phòng tranh Nét Xưa", "Art gallery", "#efe9dc", "#30302e", P, "#a43d2d"], ["ĐỒNG HỒ THỜI GIAN VÀNG", "Sửa chữa · Thay pin", "#14251f", "#e4c777", P, "#e4c777"], ["Kem que Tuổi Thơ", "Kem cốm · Kem đậu xanh", "#bfe3ee", "#1a5d86", L, "#ef6a7a"],
    ["TRUNG TÂM NGOẠI NGỮ TẦM NHÌN", "Anh · Pháp · Hàn · Nhật", "#134e8f", "#ffffff", V, "#ffc928"], ["Mây tre đan Làng Cũ", "Giỏ mây · Mành trúc", "#d9c39a", "#4b321a", L, "#6d7f3a"], ["LẨU VỈA HÈ 36 MÓN", "Đặt bàn tầng 2", "#a81d14", "#fff0c9", V, "#ffc52e"], ["Du lịch Cánh Buồm Nâu", "Vé tàu xe · Tour Hạ Long", "#0e6f7c", "#ffffff", V, "#ffcc4d"],
    ["ĐÔNG Y PHÚC THỌ ĐƯỜNG", "Bắt mạch · Bốc thuốc", "#6b2a16", "#f3d58c", P, "#c7963f"], ["Túi xách Mùa Thu", "Balo · Vali · Ví da", "#e6ddd0", "#5a3d2b", P, "#b1793f"], ["NGÂN HÀNG BÔNG LÚA", "Phòng giao dịch Hồ Gươm", "#0f6b45", "#ffffff", V, "#f2c230"], ["Mỹ phẩm Hạ Vy", "Chăm sóc da · Trang điểm", "#f7d4dc", "#8c2b55", L, "#c55b86"],
    ["GỐM SỨ LAM NGỌC", "Ấm chén · Bát đĩa vẽ tay", "#eef1f4", "#1c3f7f", P, "#1c3f7f"], ["Thời trang Tiệm Nắng", "Hàng mới về", "#f4f0e6", "#2b2b2b", O, "#e2a12f"], ["BIA HƠI GÓC HỒ", "Lạc luộc · Nem chua rán", "#f0a81c", "#5a1d0c", V, "#ffffff"], ["Nhạc cụ Dây Đàn", "Đàn bầu · Ghi ta · Sáo trúc", "#3b2a1d", "#e9cf9c", P, "#9c7440"],
  ];
  const fit = (text, font, size, width) => { let s = size; do { g.font = font.replace("$", s); s -= 1; } while (g.measureText(text).width > width && s > 12); };
  const weight = (f) => f === L ? `400 $px "${L}"` : f === O ? `600 $px "${O}"` : `700 $px "${f}"`;
  const wear = (x, y, w, h) => { // nắng bạc, vệt nước chảy
    for (let i = 0; i < 26; i += 1) { g.fillStyle = `rgba(${rnd() < 0.6 ? "40,34,28" : "255,250,240"},${0.02 + rnd() * 0.05})`; const a = x + rnd() * w; g.fillRect(a, y + rnd() * h * 0.4, 1 + rnd() * 9, h); }
  };
  signs.forEach(([big, little, back, ink, font, accent], i) => {
    const x = (i % 4) * 512, y = Math.floor(i / 4) * 128; g.save(); g.beginPath(); g.rect(x, y, 512, 128); g.clip();
    g.fillStyle = back; g.fillRect(x, y, 512, 128); const kind = i % 5;
    g.fillStyle = accent;
    if (kind === 0) { g.fillRect(x, y + 92, 512, 36); } else if (kind === 1) { g.lineWidth = 5; g.strokeStyle = accent; g.strokeRect(x + 9, y + 9, 494, 110); } else if (kind === 2) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 84, y); g.lineTo(x + 48, y + 128); g.lineTo(x, y + 128); g.fill(); } else if (kind === 3) { g.fillRect(x, y, 512, 9); g.fillRect(x, y + 119, 512, 9); }
    else { g.beginPath(); g.arc(x + 58, y + 64, 40, 0, 7); g.fill(); g.fillStyle = back; g.beginPath(); g.arc(x + 58, y + 64, 27, 0, 7); g.fill(); g.fillStyle = accent; g.beginPath(); g.arc(x + 58, y + 64, 13, 0, 7); g.fill(); }
    const left = kind === 2 ? 92 : kind === 4 ? 108 : 26, wide = 512 - left - 26, mid = x + left + wide / 2;
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = ink; fit(big, weight(font), font === L ? 62 : 56, wide); g.fillText(big, mid, y + (kind === 0 ? 50 : 54));
    const bright = parseInt(accent.slice(1, 3), 16) * 0.3 + parseInt(accent.slice(3, 5), 16) * 0.6 + parseInt(accent.slice(5, 7), 16) * 0.1; if (kind === 0) g.fillStyle = bright > 130 ? "#2a1a10" : "#fff6e6"; fit(little, `500 $px "${V}"`, 23, wide); g.fillText(little, mid, y + (kind === 0 ? 111 : 100)); wear(x, y, 512, 128); g.restore();
  });
  const tall = [["PHỞ", "#b3261e", "#ffe08a"], ["CÀ PHÊ", "#33241b", "#f0dcc0"], ["HOTEL", "#17386b", "#ffffff"], ["NHÀ NGHỈ", "#0f6b45", "#fff2b8"], ["KARAOKE", "#6a1b6a", "#ffd9f3"], ["MAY ĐO", "#7a3145", "#fbe6d8"], ["BIA HƠI", "#f0a81c", "#5a1d0c"], ["THUỐC", "#ffffff", "#157347"], ["CẮT TÓC", "#1b2f4d", "#ffffff"], ["VÀNG BẠC", "#b61f1f", "#ffd95c"], ["ẢNH", "#222a35", "#8fd0ea"], ["KÍNH", "#f5f5f2", "#1d3b73"], ["SPA", "#f3dfe6", "#8c2b55"], ["CƠM", "#ffcf33", "#b01e16"], ["TOUR", "#0e6f7c", "#ffffff"], ["LỤA", "#8d3b4a", "#f7e6da"]];
  tall.forEach(([text, back, ink], i) => {
    const x = i * 128, y = 1280; g.save(); g.beginPath(); g.rect(x, y, 128, 384); g.clip(); g.fillStyle = back; g.fillRect(x, y, 128, 384); g.strokeStyle = ink; g.lineWidth = 4; g.strokeRect(x + 8, y + 8, 112, 368);
    g.fillStyle = ink; g.textAlign = "center"; g.textBaseline = "middle"; g.translate(x + 64, y + 192); g.rotate(-Math.PI / 2); fit(text, `700 $px "${V}"`, 82, 330); g.fillText(text, 0, 4); g.restore(); wear(x, y, 128, 384);
  });
  // Lan can: sắt đứng, sắt uốn hoa, con tiện bê tông, kính.
  const bar = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); g.fillStyle = "rgba(255,255,255,.16)"; g.fillRect(x, y, Math.min(w, h) > 5 ? w : 1, 2); };
  let y = 1664; const iron = "#30363a";
  bar(0, y, 512, 9, iron); bar(0, y + 112, 512, 8, iron); for (let i = 0; i < 16; i += 1) bar(i * 32 + 13, y, 6, 118, iron);
  bar(512, y, 512, 9, "#26372f"); bar(512, y + 112, 512, 8, "#26372f"); g.strokeStyle = "#26372f"; g.lineWidth = 6; for (let i = 0; i < 8; i += 1) { const x = 512 + i * 64; bar(x, y, 6, 118, "#26372f"); g.beginPath(); g.arc(x + 35, y + 38, 19, 0, 7); g.stroke(); g.beginPath(); g.moveTo(x + 8, y + 112); g.bezierCurveTo(x + 14, y + 66, x + 56, y + 66, x + 62, y + 112); g.stroke(); g.beginPath(); g.moveTo(x + 35, y + 57); g.lineTo(x + 35, y + 112); g.stroke(); }
  const stone = "#d8d1c0"; bar(1024, y, 512, 20, stone); bar(1024, y + 106, 512, 22, stone); for (let i = 0; i < 12; i += 1) { const x = 1024 + (i + 0.5) * 512 / 12, s = g.createLinearGradient(x - 14, 0, x + 14, 0); s.addColorStop(0, "#efe9da"); s.addColorStop(1, "#958e7e"); g.fillStyle = s; g.beginPath(); g.moveTo(x - 7, y + 18); g.bezierCurveTo(x - 5, y + 45, x - 19, y + 62, x - 13, y + 88); g.lineTo(x - 9, y + 108); g.lineTo(x + 9, y + 108); g.lineTo(x + 13, y + 88); g.bezierCurveTo(x + 19, y + 62, x + 5, y + 45, x + 7, y + 18); g.fill(); }
  g.fillStyle = "#cfe0e2"; g.fillRect(1536, y, 512, 8); for (let i = 0; i <= 4; i += 1) bar(1536 + Math.min(i * 128, 504), y, 8, 128, "#b9bfc0"); for (let i = 0; i < 9; i += 1) bar(1536, y + 14 + i * 12, 512, 4, "#aeb6b8");
  // Bạt sọc, bạt trơn.
  y = 1792; [["#1f5aa0", "#f2efe6"], ["#b8382c", "#f3e3b0"], ["#2f7a4a", "#eef0e2"]].forEach(([a, b], i) => { for (let k = 0; k < 8; k += 1) { g.fillStyle = k % 2 ? a : b; g.fillRect(i * 256 + k * 32, y, 32, 256); } }); g.fillStyle = "#9a4a34"; g.fillRect(768, y, 256, 256);
  for (let i = 0; i < 4; i += 1) { const s = g.createLinearGradient(0, y, 0, y + 256); s.addColorStop(0, "rgba(30,24,18,.35)"); s.addColorStop(0.25, "rgba(30,24,18,0)"); s.addColorStop(1, "rgba(30,24,18,.16)"); g.fillStyle = s; g.fillRect(i * 256, y, 256, 256); wear(i * 256, y, 256, 256); }
  // Chậu cây.
  const leaf = new Image(); leaf.src = leafUrl; await leaf.decode();
  [[1024, 0], [1280, 512]].forEach(([x, from], i) => { g.fillStyle = i ? "#8f8a80" : "#9c5a3c"; g.beginPath(); g.moveTo(x + 84, y + 190); g.lineTo(x + 172, y + 190); g.lineTo(x + 160, y + 254); g.lineTo(x + 96, y + 254); g.fill(); g.drawImage(leaf, from, i ? 512 : 0, 512, 512, x + 14, y + 4, 228, 204); });
  // Cờ, và lồng sắt ban công.
  g.fillStyle = "#c8201d"; g.fillRect(1536, y + 8, 256, 171); g.fillStyle = "#f7d417"; g.beginPath(); for (let i = 0; i < 10; i += 1) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 20 : 52; g.lineTo(1664 + Math.cos(a) * r, y + 93 + Math.sin(a) * r); } g.fill();
  for (let i = 0; i < 9; i += 1) { bar(1792 + Math.min(i * 32, 250), y, 6, 256, "#8d9794"); bar(1792, y + Math.min(i * 32, 250), 256, 6, "#8d9794"); }
  // Ba chữ khắc trên Tháp Bút, đọc từ trên xuống.
  g.fillStyle = "#a3271c"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `700 70px "Noto Serif TC", "Microsoft JhengHei", "MingLiU", serif`; ["寫", "青", "天"].forEach((c, i) => g.fillText(c, 1536 + i * 77 + 38, 1971 + 41));
  return canvas.toDataURL("image/png");
};
mkdirSync("data/build/look", { recursive: true });
const { browser, page } = await openChrome("normal");
try {
  await page.setContent(`<style>${css}</style>`); writeFileSync("data/build/look/kit_c.png", Buffer.from((await page.evaluate(draw, leaves)).split(",")[1], "base64")); console.log("kit_c.png xong");
} finally { await browser.close(); }
