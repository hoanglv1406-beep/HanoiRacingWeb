# TRẠNG THÁI

Cập nhật: 2026-12-31

**Đang ở:** GĐ5 đã gộp vào `main`, tag `gd5-done`, đưa lên GitHub Pages theo yêu cầu người dùng ngày 2026-12-31. GĐ6 chưa bắt đầu.

| Giai đoạn | Trạng thái |
| --- | --- |
| Khởi tạo | Xong |
| GĐ1 Map khối Hồ Gươm | Xong, đã duyệt 2026-12-29 |
| GĐ2 Xe | Xong cả 3 xe, tag `gd2-done` |
| GĐ3 phần A: luật đua, tính giờ, menu | Xong |
| GĐ3 phần B: đua với AI | Xong, tag `gd3-done`, đã duyệt 2026-12-30 |
| GĐ4 phần A: ánh sáng, mặt đường, cây, mặt hồ | Xong, đã duyệt 2026-12-30, đã gộp vào `main` |
| GĐ4 phần B: sửa cây và nắng, mặt tiền nhà, công trình riêng, nút đo | Xong, đã duyệt, đã gộp vào `main` ngày 2026-12-31 |
| GĐ4 phần C: hoàng hôn, đêm, mưa, sức sống đường phố | Xong, đã duyệt, đã gộp vào `main`, tag `gd4-done` |
| GĐ5 Hoàn thiện | Xong, đã gộp vào `main`, tag `gd5-done`, có bản chơi trên mạng. Âm thanh chưa có ai nghe |
| GĐ6 | Chưa bắt đầu |

## Máy
- i5-12450H (8 nhân, 12 luồng), RAM 7,7 GB dùng được, Intel UHD + RTX 4050 Laptop 6 GB, ổ C trống 210 GB.
- Node 24.22.3, npm 11.19.1, Python 3.14.8, git 2.56.0. Không thiếu công cụ nào cho GĐ1.
- Thư viện bản đồ Python (pyproj, shapely, rasterio, scipy, overturemaps...) đều có bản cài sẵn cho Python 3.14; đã cài vào `.venv`, danh sách ở `tools/map/requirements.txt`.

- Chrome đã chạy mặc định trên RTX 4050 (người dùng đã đổi trong Windows Settings).

## GĐ5: nhật ký từng mục
Mục 1, lỗi hình (ảnh ở `artifacts/gd4/truoc-sau/5-*`, chụp lại bằng `node scripts/gd5-hinh.mjs truoc-sau den ai bac can`):
- Đèn hậu: chỗ đặt quầng đỏ đo trên chính lưới đèn của từng xe (`lampPoints` trong `carView.ts`), theo cả độ nghiêng của thân. Lúc phanh dải đèn sáng gấp khoảng 4 lần. Xe AI dùng chung số đo, và nay có đèn hậu khi trời tối.
- Đêm: `tools/map/lamps.py` tính độ rọi dọc tuyến đua, chỗ nào dưới 0,5 thì thêm cột ở vỉa hè gần nhất: 24 cột, đoạn tối giảm từ 23% xuống 0%. Cột nằm ngoài hành lang đua, có va chạm như cột cũ. Vị trí theo quy tắc, không phải khảo sát. Màu vệt sáng lấy đúng màu bóng đèn.
- Cần gạt: ẩn cần đúc sẵn khi ngồi trong xe lúc mưa, tấm mưa nằm đúng mặt kính lái thật của từng xe, mỗi giọt hỏi lần gạt cuối qua tâm nó.
- Hai cổng ở hai đầu cầu Thê Húc: vết ố trong shader bị kéo dọc 6 lần, nay đều hai chiều; đá đổi từ xám lam sang xám ấm.
- Sửa kèm: chọn lại đúng kiểu trời đang dùng làm lần đổi sau bị kẹt (`weather.ts`).

Mục 2, âm thanh. **Chưa có ai nghe tiếng nào.** Mới kiểm tra bằng số; trang `/nghe-thu.html` có 42 mục để người dùng duyệt.
- Máy: mỗi xe 6 mức vòng tua x 2 (đạp ga, nhả ga), tự tổng hợp từ từng nhịp nổ qua ống xả (thể thao 8 máy, sedan 4 máy, SUV 6 máy). Mọi lớp chung một nguồn vòng tua nên trộn không bị phách (xem phổ trong `artifacts/gd5/am-thanh`). Có tiếng sang số riêng từng xe.
- Xe AI: 3 xe gần nhất, theo vị trí, khoảng cách, hiệu ứng Doppler. Lốp rít, đường ướt, gió, va chạm, vỉa hè, phố, chim, côn trùng, mưa, khán giả, nhạc menu. Trong xe tiếng đục hơn: độ sáng 357 Hz so với 819 Hz ngoài xe.
- Âm lượng riêng: tổng, động cơ, hiệu ứng, nhạc; nút tắt nhạc.
- Số đo: tổng 2,16 MB; 6 xe cùng chạy đỉnh 0,83, húc liên tục đỉnh 0,91, không chạm trần; không có tiếng "tách"; tốn 0,19 ms CPU mỗi khung.
- `node scripts/fetch-sounds.mjs`, `tools/audio/build.py`, `tools/audio/check.py`, `node scripts/sound-test.mjs`. Bàn trộn ở `src/audio/mixer.ts`.

Mục 3, trải nghiệm (kiểm tra bằng `node scripts/gd5-giao-dien.mjs lan-dau`, `loi`, `co-chu`):
- Màn hình tải: ảnh Tháp Rùa chụp trong game (`public/ui/ho-guom.webp`, 89 KB), thanh tiến độ có phần trăm.
- Đổi phím: `src/vehicle/bindings.ts`, mỗi lệnh hai phím và một nút tay cầm. Trùng thì báo, bấm lần nữa thì hai lệnh đổi phím cho nhau. Esc luôn tạm dừng nên không thể tự khóa mình. Bảng lưu hỏng thì về mặc định.
- Lần đầu chơi: mời học lái 4 bước (`src/ui/lesson.ts`), mỗi bước tự qua khi làm được, bỏ qua được cả bài hay từng bước, học lại từ menu.
- Tự chọn đồ họa (`src/core/autoQuality.ts`): chạy cảnh 6 xe sau màn hình tải, đo CPU và card riêng, chọn mức cao nhất tốn dưới 10 ms. Cách đầu tiên (ép CPU chờ card) cho số sai gấp đôi nên đã bỏ. Người đã có cài đặt cũ thì giữ nguyên mức cũ; bấm "Tự chọn đồ họa theo máy" trong Cài đặt để đo.
- Mất tiêu điểm hay đổi tab thì tạm dừng ở mọi chế độ. Mất mạng, mất WebGL, lỗi giữa chừng: có bảng báo tiếng Việt và nút Tải lại (`src/ui/trouble.ts`).
- Chữ nhỏ nhất 14 px, không tràn ở 1366x650, 1366x768, 1920x1080.

Mục 4, hiệu năng:
- Vì sao 1% thấp lúc 70 lúc 138: màn hình 144 Hz, mỗi khung chỉ có 6,9 ms, lỡ một nhịp là thành 13,9 ms (72 FPS). Dưới 1% số khung lỡ nhịp thì ra khoảng 137, quá 1% thì tụt về khoảng 70, gần như không có số ở giữa. Game chỉ cần khoảng 3 ms.
- Lỡ nhịp là do CPU của máy lúc nhanh lúc chậm, không phải do game. Bằng chứng: cùng bài đo, lúc 18:36 phần vẽ tốn 5,08 ms, 1% thấp 70; lúc 18:57 tốn 2,52 ms, 1% thấp 136. Bắt máy bận việc khác: xung CPU từ 182% xuống 140% xung gốc, 1% thấp 53 đến 67. Cho Chrome giả lập CPU chậm 2 lần: 54 đến 60. Ghi vết 4 lượt, 6.890 khung: không khung nào lỡ nhịp vì dọn bộ nhớ hay vì trình duyệt. Không có bằng chứng do game nên không sửa gì. Công cụ: `scripts/khung.mjs`, `scripts/khung-cpu.mjs`, số thô ở `artifacts/gd5/khung-cpu.txt`.
- 6 xe đua, 1% thấp ở trưa, hoàng hôn, đêm, mưa: Vừa 128, 137, 138, 130; Cao 130, 136, 138, 135.
- Lượt vẽ nhiều nhất trên trọn vòng, trộn ba loại xe (`scripts/luot-ve.mjs`): Vừa từ 298 còn 287, Cao từ 339 còn 329, tam giác dưới 1,6 triệu. Đã bỏ vạch kẻ đường ở xa hơn 260 m và nội thất xe trong ảnh soi vũng nước.

Bản trên mạng: https://hoanglv1406-beep.github.io/HanoiRacingWeb/, dựng bằng `.github/workflows/pages.yml` mỗi lần đẩy `main`. Kiểm tra bằng `node scripts/web-test.mjs`; vào menu lần đầu tải 34,7 MB.

Mục 5, bản chơi: `choi-game.bat` (gọi `scripts/choi-game.mjs`) và `README.md`. Đã thử: mở mới, tự dựng lại khi mã mới hơn, mở lần hai thì chỉ mở lại trình duyệt, cổng 4180 bận thì sang 4181 và báo kỷ lục lưu riêng theo cổng, đóng là tắt.

Kiểm tra cuối:
- Đạt: 172 test, 30/30 cuộc đua AI mô phỏng, 16 bài nghiệm thu trong trình duyệt. Riêng `race-test ramai` lần đầu báo hỏng vì đòi số sự kiện bằng hệt nhau; số này nhấp nhô 188 đến 191 rồi về 188, không phải rò, nên đã nới cho chênh 3 và chạy lại đạt.
- 6 xe, 1% thấp ở trưa, hoàng hôn, đêm, mưa: Vừa 115, 130, 139, 139; Cao 137, 118, 137, 132. Tối đa Vừa 269 lượt vẽ, Cao 312 lượt vẽ và 1,71 triệu tam giác.
- Chơi tự động 20 phút, 30 lượt, 3 xe, 4 kiểu trời, 3 chế độ: không văng, 0 lỗi console, 144 FPS, 1% thấp 110 đến 139.
- Lần chạy 20 phút đầu tiên 1% thấp tụt còn 27 đến 70. Nguyên nhân: có cửa sổ khác ở phía trước, Windows xếp Chrome sang bốn nhân tiết kiệm điện. Đưa cửa sổ game lên trước thì hết, cùng máy, cách nhau 2 phút: 70 lên 140. Đây cũng là một nguyên nhân có thật của việc 1% thấp dao động ở mục 4.
- RAM: bộ nhớ JS phẳng (28 rồi 22 đến 24 MB). Tổng RAM trình duyệt trong bài 20 phút nhích từ 1.317 lên 1.431 MB, thấp hơn lúc mới mở (1.621). Lặp riêng từng việc (đổi trời, đổi xe, vào ra cuộc đua, lái, đua kèm húc xe 12 đợt trong 9 phút) đều phẳng, nên không tìm thấy chỗ rò trong game; chưa giải thích được hết phần nhích đó.
- Tải lần đầu 34,7 MB, trong đó tiếng 2,16 MB.
- `choi-game.bat` từ thư mục trống lấy từ git (tên có dấu cách): tự cài gói, tự dựng, vào được game sau 32 giây. Bấm đúp lần sau: 2 giây, trình duyệt tự mở; bấm X thì máy chủ tắt, không còn tiến trình node.

## GĐ4 phần C: nhật ký từng mục
Đo như phần B: 6 xe thể thao, 20 giây, mức Vừa, 1080p. Ảnh thử ở `artifacts/gd4c/`.

| Mục | FPS | 1% thấp | Lượt vẽ | Tam giác |
| --- | --- | --- | --- | --- |
| 2. Lá cây, cửa hàng, đảo Tháp Rùa, mái bằng | 141,0 | 71 | 267 | 1,31 triệu |
| 3. Sức sống đường phố | 132 đến 140 | 65 đến 70 | 269 | 1,35 triệu |
| 4. Trưa nắng | 142,3 | 72,3 | 271 | 1,39 triệu |
| 4. Hoàng hôn | 139,1 | 68,7 | 278 | 1,35 triệu |
| 4. Đêm | 142,1 | 71,4 | 225 | 1,09 triệu |
| 4. Mưa phùn | 138,3 | 68,9 | 240 | 1,21 triệu |
| 4. Mưa phùn, mức Cao | 125,4 | 67,5 | 321 | 1,66 triệu |

Hôm nay máy chậm hơn hôm đo phần B: bản `main` đo lại cùng lúc chỉ được 141 đến 143 FPS, 1% thấp 71 đến 72. So với bản đó, đồ vỉa hè và khán giả thêm khoảng 0,5 ms CPU mỗi khung.

Mục 2:
- Lá đơn dài khoảng 8 đến 11 cm, lá nhỏ kiểu si 6 đến 8 cm, tàu lá phượng 12 đến 17 cm (trước là 45 cm). Ảnh lá tăng lên 2048 px, thêm 1,8 MB tải.
- Trong cửa hàng là căn phòng sâu 3,2 m tính trong shader (`src/world/shops.ts`), hình vẽ ở `scripts/build-shops.mjs`. 229 gian có biển: 127 gian mở đủ tám kiểu khớp biển, 102 gian đóng cửa cuốn.
- Bờ đảo Tháp Rùa lệch bờ vẽ trong OSM tối đa 1,7 m, diện tích giữ nguyên. Tuyến đua, cây, đèn, va chạm không đổi một con số nào: `tools/map/dress.py dao` chỉ dựng lại phần đảo.

Mục 3:
- `tools/map/street.py` bày 712 món trước các gian cửa hàng: 150 xe máy, 15 xe đạp, 7 xe đẩy, 86 bàn, 290 ghế nhựa, 12 thùng rác, 152 chậu cây. Mọi món cách mép đường từ 1,5 m, không vướng cây, đèn, hành lang đua.
- Quanh vạch xuất phát khi đua: 100 đoạn rào có va chạm, 393 khán giả (gần là lưới, xa là ảnh phẳng), cờ đuôi nheo, băng rôn ngang đường.
- Hình dựng hết bằng mã (`src/world/streetShapes.ts`), gói vào ba lượt vẽ và một lưới đổ bóng (`src/world/shapePack.ts`). Bản đầu dùng BatchedMesh tốn thêm tới 1 ms CPU nên đã bỏ.
- Húc vào thì đồ văng, xe mất đúng phần động lượng đã truyền; nhiều nhất 20 món cùng văng; đua lại thì về chỗ cũ. Thử bằng `node scripts/street-test.mjs`: đạt cả sáu mục.

Mục 4:
- Chọn trời trong màn hình chọn xe, nhớ lại lần sau. Số đo ánh sáng của từng kiểu ở `src/view/weather.ts`. Ảnh trời chỉ tải khi chọn (ba kiểu mới cộng lại 72 KB); tải lần đầu 32,4 MB.
- Đêm: độ rọi của 636 cột đèn nướng vào một ảnh nhìn từ trên xuống (`src/world/lamps.ts`), mọi chất liệu chỉ tra ảnh đó. Đèn pha xe người chơi tính thật từng điểm ảnh, không đổ bóng. Xe AI: đốm sáng và vệt giả, hai lượt vẽ cho cả đội.
- Mưa: ảnh soi gương của hồ được đặt ngang mặt đường, vũng nước và mặt hồ dùng chung. Chỗ này thay cho SSR: rõ hơn, không mất hình ở mép màn hình, và mức Vừa cũng có. Mức Cao nét gấp đôi và soi cả xe. Không có SSR.
- Đường ướt bám còn 80%. AI tính lại bảng tốc độ vào cua. Mô phỏng 3 cuộc khô, 3 cuộc ướt: đủ 6/6 xe về đích, không xe nào chạm rào; vòng nhanh nhất chậm hơn 8 đến 10%.
- Kỷ lục đường ướt cất ở khóa riêng (`...uot.1`), kỷ lục cũ vẫn là của đường khô.
- `node scripts/sky-test.mjs`: đạt cả mười mục. Đổi trời 12 lần: bộ nhớ JS 26,1 MB trước và sau, số ảnh, lưới, shader trên GPU không đổi.

Kiểm tra cuối phần C: 156 test, 30/30 cuộc đua mô phỏng đường khô, mọi phần của `race-test`, `drive-test`, `street-test`, `sky-test`, `verify.py` đều đạt. Ba bài thử phải sửa chỗ đặt xe hoặc nhịp chờ, game không sai: `race-test menu` (chụp ảnh lâu quá 3 giây đếm ngược) và `drive-test va` (lao trúng gốc cây) hỏng sẵn từ phần B; `race-test luat` lao trúng rào khán giả mới.

## GĐ4 phần B: nhật ký từng mục
Đo nhanh bằng `node scripts/nhanh.mjs`: 6 xe thể thao, 20 giây, mức Vừa, 1080p.

| Mục | FPS | 1% thấp | Lượt vẽ | Tam giác |
| --- | --- | --- | --- | --- |
| Trước khi sửa | 142,9 | 80,6 | 261 | 1,24 triệu |
| 1. Cây, nắng, cỏ, đảo Tháp Rùa | 143,9 | 135,6 | 242 | 1,14 triệu |
| 2. Mặt tiền nhà | 144,0 | 138,6 | 259 | 1,33 triệu |
| 3. Sáu công trình riêng | 144,0 | 138,2 | 265 | 1,31 triệu |
| 4. Nút đo hiệu năng | 144,0 | 138,0 | 262 | 1,25 triệu |

Mục 2: 9.789 khối nhà có cửa, tầng, vết ố bằng một shader và một bảng cửa tự vẽ (`tools/look/facades.py`), không thêm lượt vẽ cho nhà thường. 213 nhà cách tim tuyến dưới 45 m có phần nhô ra (`tools/map/houses.py`): 229 biển hiệu, 78 biển dọc, 263 cục nóng, 117 bồn nước, 948 dây. Không còn cặp nhà kề nhau nào giống hệt. `colliders.json` và `roads.json` giống hệt bản cũ từng byte; 3/3 cuộc đua AI về đích.

Mục 3: `tools/map/monuments.py` dựng Tháp Rùa, cầu Thê Húc, đền Ngọc Sơn (kèm lầu Đắc Nguyệt, đình Trấn Ba, Đài Nghiên), Tháp Bút, khối góc Bưu điện, Tràng Tiền Plaza, Nhà hát Lớn. Mỗi cái có bản gần 2,7 đến 7,6 nghìn tam giác và bản xa 1,2 đến 2,9 nghìn, đổi ở khoảng 130 m; tổng tải 1,4 MB. Khối va chạm cũ giữ nguyên, `colliders.json` không đổi. Tâm sáu công trình lệch OSM dưới 0,3 m. Sửa chóp Tràng Tiền từ góc tây nam sang đúng mặt vát nhìn ra hồ.
OSM ngày 30/12/2026: đầu bắc hồ không có nhà nào mới hay bị xóa so với bản đang dùng. Tòa "Hàm cá mập" (1-3-5 Đinh Tiên Hoàng, phá xong 8/2025) không có trong game, chỗ đó là đất trống.

Mục 4: Cài đặt có "Đo hiệu năng" (`src/core/bench.ts`): 60 giây đua 6 xe ở mức đang chọn, rồi 6 giây không vẽ gì để đo riêng cái máy. Khung khựng tính là do game nếu CPU hoặc card đồ họa của game cũng chậm theo, do máy nếu game làm xong đúng nhịp mà khung vẫn tới muộn, còn lại ghi "chưa rõ". Đã thử trong Chrome: ba khung cố tình làm khựng đều bị tính là do game. Trường hợp máy bận mới thử bằng số giả lập trong `tests/bench.test.ts`. Chỉ mở được từ menu chính, không mở được khi đang dở cuộc đua.

### Nghiệm thu phần B (2026-12-31)
| Mức | FPS | 1% thấp | Lượt vẽ | Tam giác |
| --- | --- | --- | --- | --- |
| Thấp | 144,0 | 139,4 | 214 | 0,88 triệu |
| Vừa | 144,0 | 137,3 | 266 | 1,19 triệu |
| Cao | 144,0 | 139,6 | 280 | 1,37 triệu |

- Đo 20 giây, 6 xe, RTX 4050, màn hình 144 Hz nên FPS bị chặn ở 144. Bài `fps-test` mức Vừa: cao nhất 280 lượt vẽ, 1,25 triệu tam giác.
- Tải lần đầu 29,6 MB. Tab game 270 đến 430 MB, không tăng dần qua 20 lần vào ra và 10 cuộc đua.
- 148/148 test, `verify` ĐẠT, tường trùng mặt 0 m, va chạm và đường trùng từng byte với trước phần B, 3/3 cuộc đua AI đủ xe về đích.
- Trong Chrome: `drive-test` cả bốn phần, `race-test` các phần `menu`, `dua`, `luat`, `doixe`, `ram`, `ai`, `ramai`, `do` đều đạt.
- **Bài húc xe `race-test vaxe`: lỗi của bài thử, đã sửa.** Xếp xe cố định, cùng hạt ngẫu nhiên, số bước vật lý mỗi khung cố định: 10/10 trên `main`, 10/10 trên `gd4b-nha`, 20 lần trùng nhau tới từng vị trí xe và trùng cả bản mô phỏng (cùng mã băm -24177991). Bài cũ hỏng vì hai lẽ: "dính nhau" đo bằng khoảng cách tâm xe dưới 4,75 m nên tính cả lúc chạy song song (cách xếp 18: "sát nhau" 6,2 giây nhưng chạm thật chỉ 0,85 giây); "mất tốc độ" so tốc độ thấp nhất trước và sau trong khi vẫn đạp ga. Bài mới (`scripts/bump-check.mjs`) đo chạm thật, lực, và xe có rời nhau sau khi phanh. `tests/bump.test.ts` chạy 20 cách xếp khác nhau đều đạt; hàn cứng hai xe lại thì bài thử báo dính.
- Bài RAM bắt được 12 lưới cây mẫu nằm lại trên card sau khi chụp ảnh cây xa, đã giải phóng.

### Còn giả ở phần B
- Kiểu nhà, màu, cửa, biển hiệu là suy đoán theo kích thước và khu vực. Trong nhà không có gì, kính chỉ là hình vẽ.
- Trừ phần nhô ra, cửa là hình phẳng: nhìn sát và chéo sẽ thấy.
- Hàng trong cửa tiệm lặp lại, nhìn gần giống giá sách. Sân trong các khu nhà cơ quan còn trống trơn.
- Nhà chưa soi bóng xuống hồ. Cây nhìn từ trên cao, sát tán còn thấy mảng lá. Đảo Tháp Rùa có mép thẳng theo đường viền OSM.
- Đền Ngọc Sơn là một khối, chưa tách ba nếp nhà.

## Kết quả GĐ4 phần A: ánh sáng, mặt đường, cây, mặt hồ
FPS khi 6 xe thể thao bám sát, 1920x1080, RTX 4050, mỗi lượt 13 giây (`scripts/fps-race.mjs`):

| Mức | FPS trung bình | 1% thấp từng lượt | Lượt vẽ | Tam giác | GPU mỗi khung |
| --- | --- | --- | --- | --- | --- |
| **Thấp, đã tắt Chrome** | 139 đến 144 | **138, 72, 102, 66, 90, 127** | 230 | 0,79 triệu | chưa đo |
| **Vừa (mặc định), đã tắt Chrome** | 143 đến 144 | **92, 112, 115, 81, 104, 106** | 272 | 1,23 triệu | 2,7 ms |
| Vừa, lúc Chrome đang mở | 126 đến 144 | 71, 39, 71, 67, 86, 55 | 272 | 1,23 triệu | 2,7 ms |
| **Cao, đã tắt Chrome** | 116 đến 144 | **72, 43, 30, 81, 116, 113, 134, 135, 134, 122, 125, 120** | 286 | 1,37 triệu | 4,0 ms |

- **Mức Vừa đạt mốc 60 ở cả 6 lượt** khi đã tắt Chrome của người dùng: thấp nhất 81, trang trống 131. Khung chậm nhất trong 6 lượt là 14,3 ms.
- Lúc Chrome đang mở thì 2 trên 6 lượt tụt dưới 60 (39 và 55); bản chưa có đồ họa đo xen kẽ cũng có lượt 48,6. Cùng lúc đó mức Thấp ra 52, 66, 120 và mức Cao 65, 64, 38.
- **Đã tắt Chrome:** mức Thấp đạt 60 cả 6 lượt. Mức Cao đạt 10 trên 12 lượt; hai lượt hỏng (43 và 30) liền nhau trong một đợt mà trang trống cũng chỉ 66, chín lượt sau đó đều từ 81 trở lên. Chưa xác định được nguyên nhân của đợt đó.
- Đo trong lúc chạy bài test thì CPU tải khoảng 59%, đó là gồm cả game và Chrome test, không phải do chương trình khác; lúc nghỉ máy tải 19%.
- **Nguyên nhân khựng đã sửa:** biên dịch shader và chuẩn bị xe, cầu giữa cuộc đua (tới 250 ms); giờ làm hết trong lúc tải, có một cuộc đua thử chạy sau màn hình tải.
- **Tải lần đầu:** 27,8 MB, trước là 12,2 MB. Thời gian tải trên máy này 18 đến 20 giây, trước là 12 giây.
- **RAM:** 257 đến 263 MB sau 10 cuộc đua AI, không tăng dần. Chạy 3 vòng hồ: 332 đến 379 MB.
- **Test cũ:** 140/140 đạt; 30/30 cuộc đua AI về đích đủ. `drive-test` và `race-test` đạt, trừ `doixe` (đổi xe không khựng quá 34 ms) lúc đạt lúc không: 3/5 lượt, khung khựng rơi ngẫu nhiên.
- **Hai chỗ đã sửa trong test:** `tests/crash.ts` đo độ cao theo mặt cầu khi xe chạy lên cầu Chương Dương (trước đo theo nền đất dưới cầu); bài lao lên vỉa hè của `race-test.mjs luat` dời điểm xuất phát tới khe giữa hai gốc cây.
- **Độ khó AI (mục 0):** bỏ qua vì chưa có số vòng trung bình của người dùng.

### Ba lượt tự soi và sửa
1. Khoang lái tối đen, mẩu lá đen lơ lửng, gốc cây lộ cạnh, dải mù ở chân trời.
2. Khóm cỏ như con dấu, lệch màu thảm; đường gãy ở chân trời khi nhìn từ cao.
3. Cỏ mọc lấn bó vỉa, lá quá rực, mức Thấp ẩn cây mà va chạm vẫn còn.

### Còn giả, chưa sửa
- Nhà vẫn là khối trơn: đã xử lý ở phần B.
- Cành lớn dưới tán hơi trơ, ba dáng cây lặp lại khi nhìn cả hàng. Tán nhìn gần còn thấy mảng lá phẳng.
- Nhà cửa không soi bóng xuống hồ, chỉ có trời, cây, kè, Tháp Rùa, cầu Thê Húc.
- Bóng cây không đổ lên mặt nước.

## Kết quả GĐ3 phần B: đua với AI
5 xe AI và người chơi, 3 vòng. 30 cuộc đua mô phỏng bằng đúng vật lý của game (`npm run races`, 2 phút), 10 cuộc mỗi độ khó, đủ ba loại xe và cả trộn xe.

| Tiêu chí | Dễ | Vừa | Khó |
| --- | --- | --- | --- |
| Xe về đích | 60/60 | 60/60 | 60/60 |
| Vòng trung bình | 88,7 giây | 71,5 giây | 66,8 giây |
| Không kể vòng xuất phát: thể thao / sedan / SUV | 86,2 / 89,3 / 90,7 | 67,8 / 72,5 / 74,4 | 62,5 / 68,4 / 70,0 |
| Tổng 3 vòng của xe thắng, trung bình | 260,6 giây | 207,6 giây | 192,9 giây |
| Đứng yên lâu nhất | 2,3 giây | 2,3 giây | 2,3 giây |
| Hạng sai so với quãng đường đo độc lập | 0 / 795 nghìn lượt | 0 / 640 nghìn lượt | 0 / 598 nghìn lượt |
| Đổi hạng mỗi cuộc | 4,7 | 4,4 | 3,9 |

- **Công bằng:** AI chỉ được bấm ga, phanh, lái như người chơi, cùng khối lượng, lốp, động cơ. Không có chuyện tự nhanh lên khi bị bỏ xa; chỉ có xe dẫn đầu thả chậm vài % khi bỏ xa xe sau.
- **Thử độ khó bằng người chơi giả lập** xuất phát cuối hàng (`tests/players.test.ts`): mức Dễ, người mới về hạng 1, 2, 2, 4 trong 4 cuộc. Mức Khó, người chạy tốt bằng tay cầm thắng 2/7 cuộc, bằng phím hạng 3 đến 5; người chạy tàm tạm về cuối. Chưa có người thật thử.
- **Vẽ xe đối thủ** bằng InstancedMesh: 5 xe tốn số lượt vẽ bằng 1 xe. Lúc cả đoàn 6 xe thể thao bám nhau trong 42 m: 165 lượt vẽ, 934 nghìn tam giác.
- **FPS khi 6 xe bám sát** (toàn màn hình 1920x1080, RTX 4050, 15 giây từ lúc xuất phát): thể thao 141 đến 142 FPS, 1% thấp 63 đến 70 qua 3 lần đo (lần 63 thì trang trống cùng lúc cũng chỉ 84); SUV 143,5 FPS, 1% thấp 101. Đạt mốc 60 nhưng xe thể thao không dư nhiều, GĐ4 thêm hình ảnh phải canh chỗ này.
- **RAM:** 10 cuộc đua liên tiếp trong một tab: 175 MB lúc đầu, 174 MB lúc cuối; heap 20,4 đến 19,7 MB; không sót khối vật lý hay lưới nào.
- **Va xe với xe:** có lực, tia lửa, tiếng, rung camera. 12 kiểu va trong `tests/aiDriver.test.ts`, thêm húc bằng phím thật trong Chrome: không dính, không bay.
- **Test:** 139/139 qua, gồm toàn bộ test cũ.

### Còn lại của phần B
- Xe đối thủ chưa có tiếng máy, chỉ có tiếng va chạm.
- Chưa ai nghe thử tiếng va xe; mới kiểm tra bằng máy.

## Kết quả GĐ3 phần A: luật đua, tính giờ, menu
Số đo lấy từ Chrome thật, RTX 4050, 1920x1080, bằng `node scripts/race-test.mjs` và `fps-test.mjs`; kết quả thô ở `artifacts/gd3/`.

| Tiêu chí | Thể thao | Sedan | SUV |
| --- | --- | --- | --- |
| Tự chạy 3 vòng trong Chrome (giây) | 68,890 / 65,833 / 65,833 | 78,699 / 73,650 / 73,650 | 81,468 / 76,661 / 76,784 |
| Lệch so với mô phỏng độc lập | dưới 0,01 giây | dưới 0,01 giây | dưới 0,01 giây |
| Đủ 14 checkpoint mỗi vòng, không phạt oan | đạt | đạt | đạt |
| Kỷ lục còn nguyên sau khi tải lại trang, có bóng mờ | đạt | đạt | đạt |
| Kéo Space khi vào cua (trong Chrome) | drift dài như cũ | trượt 13,4 độ rồi ổn định | trượt 13,3 độ rồi ổn định |
| FPS / 1% thấp: chạy thường | 144 / 135 | 144 / 138 | 144 / 128 |
| FPS / 1% thấp: drift | 144 / 138 | 144 / 137 | 144 / 129 |
| FPS / 1% thấp: va chạm | 144 / 137 | 144 / 130 | 144 / 136 |
| FPS / 1% thấp: tính giờ, có rào và bóng mờ | 144 / 135 | 144 / 138 | 144 / 136 |

- **Chống ăn gian:** 12 kiểu trong mô phỏng (`tests/raceLaps.test.ts`) và 4 kiểu bằng phím thật trong Chrome, không kiểu nào được thêm vòng. Cắt vỉa hè từ 6 m: +3 giây và vòng đó không tính kỷ lục. Ra khỏi đường quá xa hoặc quá lâu, hoặc nhấn R: về checkpoint cuối, +2 giây.
- **Vào ra menu và đua lại 20 lần:** tab 138 MB lúc đầu, 133 MB lúc cuối; heap 15,8 đến 16,7 MB. Số lưới trên GPU không lần nào vượt số lưới còn dùng trong cảnh.
- **Nạp sẵn 3 xe:** đổi xe lần đầu còn 7 ms mỗi khung (trước là 0,1 đến 0,2 giây). Nguyên nhân cũ là mở loa ở phím đầu tiên (45 ms) và lần đầu vẽ chữ HUD (70 ms). Nay cả hai làm trước khi vào đua.
- **Vẽ:** tối đa 124 draw call, 325 nghìn tam giác khi tính giờ.
- **Đường đua:** 1.731 m, đúng chiều một chiều trong OSM, 23 đoạn rào chắn sinh tự động ở miệng các ngã rẽ, 6 ô xuất phát. Chạy tự do thì bỏ hết rào, vạch và cổng.
- **Kỷ lục** lưu trong trình duyệt, riêng từng xe. Xe đã chỉnh trong F2 hoặc để máy tự lái thì không được tính.
- **Dev server:** `vite.config.ts` mới, bỏ qua `.venv`, `artifacts`, `data`. Trước đó `npm run dev` và `smoke` đứng hơn 25 giây vì quét gần 8.000 file.
- **Test:** 105/105 qua, gồm toàn bộ 75 test cũ. Các bài thử trong Chrome của GĐ1, GĐ2 chạy lại đều đạt.

### Còn lại của phần A
- Tay cầm mới thử bằng tay cầm giả lập, chưa thử tay cầm thật.
- Tiếng bíp mới kiểm tra là loa đã mở, chưa ai nghe thử.

## Kết quả GĐ2: cả 3 xe
Số đo mô phỏng lấy từ `npm test`, ghi ở `artifacts/gd2/xe-<id>.json`.

| Tiêu chí | Thể thao | Sedan | SUV |
| --- | --- | --- | --- |
| 0-100 km/h, bãi phẳng | 4,15 giây | 7,85 giây | 8,37 giây |
| 0-100 km/h, trong Chrome trên Đinh Tiên Hoàng | 4,06 giây | 7,80 giây | 8,29 giây |
| Phanh 100-0, bãi phẳng | 34,1 m | 40,1 m | 45,0 m |
| Tốc độ tối đa | 313 km/h | 223 km/h | 208 km/h |
| Thân nghiêng khi hết lái ở 60 km/h | 1,6 độ | 4,6 độ | 7,4 độ |
| Cua bán kính 25 m, lệch ra ngoài ở 40 / 55 / 80 km/h | 0,0 / 1,4 / 30,5 m | 0,0 / 3,7 / 36,5 m | 0,1 / 8,9 / 40,0 m |
| Drift bằng phím, giữ được 20-40 độ rồi thoát ra | 10/10 | 0/10 (cố ý khó văng) | 0/10 (cố ý khó văng) |
| Tường 15 / 45 / 90 độ ở 50 km/h, mất tốc độ | 8 / 59 / 80% | 9 / 53 / 88% | 9 / 46 / 85% |
| Leo vỉa hè thẳng 20 / 50 / 80 km/h, còn lại | 17,9 / 47,1 / 75,8 | 17,7 / 47,1 / 75,8 | 18,3 / 48,5 / 78,1 |
| Tự chạy 3 vòng (mô phỏng), không kẹt | 68,6 / 65,8 / 65,8 giây | 78,5 / 73,7 / 73,7 giây | 81,2 / 76,8 / 76,8 giây |
| Lái phá 60 lượt khắp map | 0 lọt, 0 lật, 0 kẹt | 0 lọt, 0 lật, 0 kẹt | 0 lọt, 0 lật, 0 kẹt |

### FPS, toàn màn hình 1920x1080, RTX 4050
FPS trung bình / 1% thấp, đo bằng `node scripts/fps-test.mjs 12 <xe>`. Trang trống trên cùng máy: 144 / 130 đến 132, là mức trần.

| Tình huống | Thể thao | Sedan | SUV |
| --- | --- | --- | --- |
| Chạy thường | 144 / 138 | 143 / 95 | 143 / 87 |
| Drift nhiều khói | 144 / 109 | 143 / 75 | 143 / 78 |
| Va chạm liên tục | 143 / 73 | 143 / 84 | 143 / 84 |

1% thấp dao động nhiều giữa các lần đo vì chỉ tính trên khoảng 17 khung hình chậm nhất. Các lần đo khác trong ngày, sau khi tối ưu, thấp nhất là 69.

Ba vòng quanh hồ trong Chrome, mỗi vòng một xe, đổi xe và camera khi đang chạy: 68,6 / 73,3 / 76,4 giây; 142,7 FPS, 1% thấp 75,6; 0 lần rơi, 0 khung hình rời đất, 0 lần kẹt; lệch tim đường tối đa 1,96 m; tối đa 128 draw call và 301 nghìn tam giác; RAM tab sau từng vòng 203, 157, 174 MB.

Trước khi tối ưu, 1% thấp là 55 (drift) và 44 (va chạm). Nguyên nhân và cách sửa:
- Số 34,7 của lần trước đo sai một phần: cửa sổ test to hơn màn hình nên Windows phải thu nhỏ ảnh. Nay cửa sổ vừa màn hình.
- Tải thừa lên GPU mỗi khung hình: ma trận bánh xe, đồng hồ trong xe, toàn bộ mảng hạt khói. Nay chỉ tải phần thay đổi.
- Dựng va chạm mặt đất của cả ô một lần mất 20 đến 28 ms. Nay chia 36 mảnh, dựng dần; test chạy 310 km/h vẫn luôn kịp.
- Lần đầu đổi xe đứng hình 0,92 giây vì lúc đó mới tải và biên dịch. Nay chuẩn bị sẵn cả 3 xe lúc mở game.

### Lần kẹt trong 60 lượt
Lượt 47, Phố Vọng Hà (x 426,6, z -455,5). Xe nằm ngang giữa hai dãy nhà cách nhau khoảng 6 m, tiến hay lùi đều chạm tường. Đây là lòng đường thật chứ không phải khe giữa nhà, nên không chặn lại. Đã sửa: tì tường mà gần đứng yên quá 0,35 giây thì xe tự xoay dọc theo tường (`Vehicle.unstick`). Test phố hẹp: cả 3 xe tự thoát trong 1,4 đến 3 giây.

### Sedan và SUV
- Dùng chung `Vehicle`, lốp, va chạm, hiệu ứng. Khác nhau ở `src/vehicle/sedan.ts`, `suv.ts` và model. `cars.ts` là danh sách xe, thêm xe mới ở đó.
- Model từ "Generic passenger car pack" của Comrade1280, CC BY 4.0, đã ghi `ATTRIBUTION.md` và Credits. Dựng lại bằng `scripts/build-pack-cars.mjs`. Texture là WebP 512 chứ không phải KTX2 vì máy chưa có công cụ nén; hai file 0,19 và 0,17 MB.
- Phím V (hoặc RB trên tay cầm) đổi xe tạm thời. Bảng F2 lưu riêng cho từng xe.
- Bộ thông số F2: lúc kiểm tra, Chrome ở `localhost:5173` chưa có bộ nào được lưu, nên giữ mặc định.

### Còn lại của GĐ2
- Lần đầu đổi sang sedan khựng 0,1 đến 0,2 giây: đã sửa ở GĐ3 phần A.
- Model sedan và SUV đơn giản hơn xe thể thao (6 đến 7 nghìn tam giác), nhìn gần sẽ thấy.
- Tay cầm thật và rung tay cầm chưa thử. Tắt trợ lái drift thì xe rất dễ quay vòng.

## Lịch sử: xe thể thao bản 2
Sửa theo góp ý lái thử của người dùng: xe bám quá không drift được, va chạm không có phản ứng.

### Nguyên nhân đã đo
- Bám quá: bánh sau chỉ dùng 41 đến 68% góc trượt đỉnh khi giữ hết lái ở 40 đến 130 km/h, nên đuôi không bao giờ mất bám. Phanh tay còn giữ 55% bám ngang và hồi lại tức thì.
- Va chạm: không bị xuyên (lún 0 cm), nhưng độ nảy gần bằng 0 và không có hiệu ứng. Ở vỉa hè, tia dò bánh xe nhảy thẳng lên mặt trên nên 20 hay 80 km/h xóc gần như nhau, camera lại gắn cứng theo thân xe nên không thấy.
- Tường nhấp nháy: OSM có hai đa giác nhà gần trùng nhau ở Bưu điện Hà Nội, 194 m tường trùng mặt.

### Trước và sau
| Tiêu chí | Trước | Sau |
| --- | --- | --- |
| 0-100 km/h, trên Đinh Tiên Hoàng | 4,11 giây | 4,07 giây |
| Phanh 100-0, trên Đinh Tiên Hoàng | 33,6 m | 33,2 m |
| Tốc độ tối đa, bãi phẳng | 313 km/h | 313 km/h |
| Drift bằng phím: nhấp Space 0,3 giây ở 50 km/h | 4 độ, 0 giây trong khoảng 20-40 độ | 34 độ, giữ hơn 4 giây |
| Drift 20-40 độ ít nhất 2 giây rồi thoát ra thẳng | không đo | 10/10 lần; 39/40 lần khi đổi ngẫu nhiên tốc độ, nhịp Space, phản xạ |
| Đâm tường 90 độ, 50 km/h | còn 0, bật ra 1 km/h | mất 80%, bật ra 10 km/h |
| Đâm tường 45 độ, 50 km/h | mất 44% | mất 59%, bật ra 9 km/h |
| Quẹt tường 15 độ, 50 km/h | mất 8% | mất 8%, trượt dọc tường |
| Leo vỉa hè thẳng 20 / 50 / 80 km/h, vận tốc nảy | 0,47 / 0,49 / 0,63 m/s | 0,59 / 0,80 / 1,86 m/s |
| Leo vỉa hè chéo 20 / 50 / 80 km/h, lắc ngang | 2,4 / 2,4 / 2,3 độ | 2,6 / 5,3 / 10,1 độ |
| Leo vỉa hè thẳng 20 / 50 / 80 km/h, tốc độ còn lại | mất dưới 3 km/h | 18 / 47 / 76 km/h |
| Tường trùng mặt trong 60 m quanh tuyến đua | 9 cặp, 194 m | 0 |
| Xe chiếm bề ngang màn hình, camera sau | khoảng 30% | 22 đến 23% |

Cùng một cua bán kính 25 m: vào 40 km/h bám đúng đường (lệch 0 m, lốp trượt 2,4 độ), 55 km/h hơi trượt (lệch 1,4 m, 12,6 độ), 80 km/h trượt ra ngoài 30 m.

### Mã nguồn xe
- `src/vehicle/sportCar.ts`, `sedan.ts`, `suv.ts`: toàn bộ thông số từng xe, kiểu dữ liệu ở `carSpec.ts`. Bảng F2 sửa trực tiếp, bấm "Lưu" thì nhớ trong localStorage; bấm "Chép" rồi dán vào file để giữ vĩnh viễn.
- `vehicle.ts`: Rapier chỉ dò tia bánh xe và tính giảm xóc (đã đặt ma sát của nó bằng 0); lực lốp tự tính theo từng bánh, đường cong bám ở `tires.ts`. Cú va được ghi vào `events`, `view/effects.ts`, `audio/mixer.ts`, `view/driveCamera.ts` đọc để làm hiệu ứng.
- `src/world/colliders.ts` và `tools/map/colliders.py`: mặt đường, vỉa hè, cầu lấy từ mesh GLB; nhà là 9.549 khối lồi; tường vô hình quanh hồ, sông, ao và mép map. Nạp ô trong 150 m, bỏ ô ngoài 200 m, dựng dần từng ít một mỗi bước.
- `autopilot.ts`: tự lái theo `race_loop.json`, dùng lại cho AI ở GĐ3.
- `scripts/build-car.mjs`: dựng mô hình xe từ bản gốc CC BY 4.0, gỡ logo.

## Kết quả GĐ1
Đo trên chính các GLB mà game tải, bằng `npm run map` (khoảng 40 giây) và `node scripts/shots.mjs` (khoảng 40 giây).

| Tiêu chí | Kết quả |
| --- | --- |
| Lệch tim đường tối đa 1 m | Tối đa 0.94 m, p95 0.26 m, 7792 mặt cắt |
| Không lỗ | 0 cạnh hở trên 108869 tam giác mặt đất; 0/105536 điểm dọc tim đường bị mất mặt đường |
| Không bậc nhảy | Gãy cao độ lớn nhất 14.4 mm; dốc lớn nhất 8.81% (nhánh lên cầu Chương Dương) |
| Ảnh chồng 2 lớp | `artifacts/gd1/chong-lop-*.png` |
| FPS 1080p, RTX 4050 | 143 đến 144 trung bình (chạm trần màn hình), 1% low từ 72 đến 138 qua các lần đo, lần cuối 82 |
| Draw call, tam giác | Tối đa 96 và 169 nghìn khi bay quanh hồ; 247 và 317 nghìn khi nhìn cả map từ trên cao |
| Dung lượng map | 5,3 MB; bản build 10 MB |
| Lỗi console | 0 |

Không đo được tim đường ở: gần giao lộ 3849, khúc cua gắt 612, hai đường nhập làn 56, loe vào giao lộ 7, không có mép trong 25 m 8 mặt cắt. Riêng tuyến đua đã đo đủ cả các chỗ này, xem mục dưới.

### Sai số 10 mốc (mét)
| Mốc | Vĩ độ, kinh độ | x, z trong game | Lệch so với OSM | Lệch tỉ lệ 1:1 | Lệch giữa Microsoft và OSM |
| --- | --- | --- | --- | --- | --- |
| Tháp Rùa | 21.027873, 105.852293 | -21.2, 103.2 | 0.00 | 0.03 | không có |
| Đền Ngọc Sơn | 21.030727, 105.852376 | -14.3, -212.7 | 0.15 | 0.09 | 2.95 |
| Tháp Bút (gò) | 21.030629, 105.853387 | 90.8, -202.4 | 0.09 | 0.03 | không có |
| Nhà hát Lớn | 21.024184, 105.857818 | 555.1, 508.4 | 0.64 | 0.80 | không có |
| Tràng Tiền Plaza | 21.024769, 105.853348 | 90.3, 446.2 | 0.02 | 0.13 | không có |
| Tháp Hòa Phong | 21.026336, 105.853313 | 85.7, 272.7 | 0.00 | 0.09 | không có |
| Bưu điện Hà Nội | 21.026507, 105.853679 | 123.6, 253.6 | 0.06 | 0.03 | không có |
| Ngân hàng Nhà nước | 21.027196, 105.856604 | 427.1, 175.7 | 0.01 | 0.13 | 2.84 |
| Cầu Thê Húc | 21.030769, 105.852782 | 27.9, -217.7 | 0.00 | 0.07 | không có |
| Ngã tư Hàng Khay - Đinh Tiên Hoàng | 21.025489, 105.853246 | 79.2, 366.6 | 0.00 | 0.11 | không có |

"Lệch tỉ lệ 1:1" so khoảng cách tới tâm hồ trong game với khoảng cách trắc địa. Cột cuối là nguồn độc lập, chỉ có 2 mốc khớp được footprint.

## Tuyến đua quanh Hồ Gươm
Dữ liệu: `public/map/race_loop.json`, `data/geojson/race_loop.geojson`. Dài 1731 m, khép kín, ngược kim đồng hồ đúng chiều xe chạy, mỗi 1 m một điểm gồm x, y, z và khoảng trống tới mép trái, mép phải. `sections` trỏ về cạnh trong `roads.json`. s = 0 nằm trên đoạn 5 làn của Đinh Tiên Hoàng.
Khoảng trống bằng 30 m nghĩa là tia đo chạy vào phố bên, không phải đường rộng 30 m.

| Đo mỗi 1 m, kể cả giao lộ, cua gắt, nhập làn | Kết quả |
| --- | --- |
| Hẹp nhất | 6.55 m tại s = 1304, Phố Lê Thái Tổ, 21.026914, 105.851388 |
| Hẹp nhất từng phố | Đinh Tiên Hoàng 8.40 m, Hàng Khay 10.92 m, Lê Thái Tổ 6.55 m |
| Nhà, công trình lấn vào lòng đường | 0; tường gần tim đường nhất 6.0 m |
| Hẹp đột ngột do bản dựng | 0; 6 chỗ thụt mép là hình dạng góc phố do OSM vẽ, hẹp nhất còn 9.9 m |
| Mất mặt đường, gãy cao độ | 0 điểm, lớn nhất 2.0 mm |
| Góc cua gắt nhất | bán kính 15 m, từ Hàng Khay rẽ vào Đinh Tiên Hoàng |
| Thử phá: đặt vỉa hè giả lấn 1 m | Bắt được 40/44; 4 chỗ sót đều nằm ở đoạn đường vẫn còn rộng trên 11 m |

Đã sửa nhờ phép đo này: Lê Thái Tổ bị nới thành 9 m trong khi OSM vẽ 6,5 đến 8 m; vỉa hè Hàng Khay bị khoét 1,7 m; mép răng cưa gần Cầu Gỗ; 4 "nhà" do máy nhận diện nằm giữa lòng đường. Ảnh ở tầm mắt người lái: `node scripts/loop-shots.mjs`.

## Ghi chú kỹ thuật
- Pipeline: `tools/map/fetch.py` tải, `build.py` dựng, `scripts/compress-map.mjs` nén, `scripts/decode-map.mjs` giải nén, `verify.py` kiểm tra, `race_loop.py` lập và đo tuyến đua, `markings.py` vẽ vạch theo cả tuyến phố, `overlay.py` chồng lớp, `flicker.py` tìm tường nhà trùng mặt. `data/raw` và `data/build` không đưa vào git, tạo lại bằng `npm run map`.
- Mọi lớp mặt đất cắt chung một lưới tọa độ 1/128 m nên các ô khít nhau. Đừng lượng tử hóa lại GLB, sẽ hở mép.
- `public/map/roads.json` là đồ thị đường cho GĐ2 và GĐ3 (AI, minimap, tên phố). Vài đường chạy tiếp ra ngoài phạm vi map.
- `powerPreference: "high-performance"` trong code không đủ để Chrome/Edge trên máy này chọn card rời, phải đặt trong Windows.

## Còn tồn đọng
- Thiếu đê sông Hồng, chiều cao nhà là ước lượng: xem `DATA_GAPS.md`.
- Biển số xe để trống; ảnh phản chiếu trên sơn là trời thật nhưng dãy nhà giả lập.
