# TRẠNG THÁI

Cập nhật: 2026-12-29

**Đang ở:** GĐ2, xe thể thao đã xong trên nhánh `gd2-xe`, đã sửa độ bám, drift, va chạm theo góp ý, chờ người dùng lái thử lại. Chưa làm sedan và SUV (người dùng yêu cầu làm 1 xe trước).

| Giai đoạn | Trạng thái |
| --- | --- |
| Khởi tạo | Xong |
| GĐ1 Map khối Hồ Gươm | Xong, đã duyệt 2026-12-29 |
| GĐ2 Xe | Xe thể thao xong, chờ duyệt; sedan và SUV chưa làm |
| GĐ3 đến GĐ6 | Chưa bắt đầu |

## Máy
- i5-12450H (8 nhân, 12 luồng), RAM 7,7 GB dùng được, Intel UHD + RTX 4050 Laptop 6 GB, ổ C trống 210 GB.
- Node 24.22.3, npm 11.19.1, Python 3.14.8, git 2.56.0. Không thiếu công cụ nào cho GĐ1.
- Thư viện bản đồ Python (pyproj, shapely, rasterio, scipy, overturemaps...) đều có bản cài sẵn cho Python 3.14; đã cài vào `.venv`, danh sách ở `tools/map/requirements.txt`.

- Chrome đã chạy mặc định trên RTX 4050 (người dùng đã đổi trong Windows Settings).

## Kết quả GĐ2: xe thể thao
Bản 2, sửa theo góp ý lái thử của người dùng: xe bám quá không drift được, va chạm không có phản ứng.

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

### Ba vòng quanh hồ trong Chrome, RTX 4050, 1080p
| Tiêu chí | Kết quả |
| --- | --- |
| Thời gian vòng | 68,6 / 65,8 / 65,8 giây, nhanh nhất 136 km/h |
| Không lọt map, không nảy, không kẹt | 0 lần rơi; lệch cao độ 1,2 cm; 0 khung hình rời đất; lệch tim đường 1,02 m |
| FPS | Trung bình 107,9; 1% low 34,7; khung hình chậm nhất 48,6 ms |
| Độ rung hình | 99% khung hình lệch dưới 0,86% so với vận tốc thật |
| Draw call, tam giác | Tối đa 131 và 310 nghìn |
| RAM tab sau từng vòng | 180, 148, 153 MB |
| Lái phá 60 lượt khắp map | 0 lọt map, 0 lật, 1 lần kẹt phải bấm R |

FPS lần này thấp hơn lần đo trước (140,8 và 69,1) do tình trạng máy lúc đo chứ không phải do mã mới: chạy xen kẽ trong cùng vài phút, bản cũ được 115 đến 116 FPS (1% low 37 đến 42), bản mới 108 đến 116 (38 đến 44). Mục tiêu 60 FPS trung bình vẫn đạt, nhưng có lúc khựng xuống khoảng 35 đến 45 FPS. Cần đo lại khi máy rảnh. Khói và vệt lốp không làm giảm FPS: hiện 127, ẩn 125.

Chưa làm được: tắt trợ lái drift thì người lái tự động không giữ nổi drift (0/40), rất dễ quay vòng. Rung tay cầm và tay cầm thật chưa thử. Âm thanh tạm chưa có ai nghe kiểm tra.

### Mã nguồn xe
- `src/vehicle/sportCar.ts`: toàn bộ thông số. Bảng F2 sửa trực tiếp, bấm "Lưu" thì nhớ trong localStorage; bấm "Chép" rồi dán vào file để giữ vĩnh viễn.
- `vehicle.ts`: Rapier chỉ dò tia bánh xe và tính giảm xóc (đã đặt ma sát của nó bằng 0); lực lốp tự tính theo từng bánh, đường cong bám ở `tires.ts`. Cú va được ghi vào `events`, `view/effects.ts`, `view/carAudio.ts`, `view/driveCamera.ts` đọc để làm hiệu ứng.
- `src/world/colliders.ts` và `tools/map/colliders.py`: mặt đường, vỉa hè, cầu lấy từ mesh GLB; nhà là 9.549 khối lồi; tường vô hình quanh hồ, sông, ao và mép map. Chỉ giữ các ô trong 120 đến 180 m, dựng dần 40 khối mỗi bước.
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
- Xe chưa có bóng đổ thật (đang dùng bóng mờ dưới gầm), biển số để trống, ảnh phản chiếu trên sơn là cảnh giả lập: làm ở GĐ4.
- Âm thanh mới có tiếng va và lốp rít tạm thời, chưa có tiếng máy: GĐ5.
