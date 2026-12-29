# TRẠNG THÁI

Cập nhật: 2026-12-29

**Đang ở:** GĐ1 đã được duyệt, làm thêm tuyến đua quanh hồ, đã gộp vào `main`, tag `gd1-done`. Chờ người dùng cho bắt đầu GĐ2 (xe).

| Giai đoạn | Trạng thái |
| --- | --- |
| Khởi tạo | Xong |
| GĐ1 Map khối Hồ Gươm | Xong, đã duyệt 2026-12-29 |
| GĐ2 đến GĐ6 | Chưa bắt đầu |

## Máy
- i5-12450H (8 nhân, 12 luồng), RAM 7,7 GB dùng được, Intel UHD + RTX 4050 Laptop 6 GB, ổ C trống 210 GB.
- Node 24.22.3, npm 11.19.1, Python 3.14.8, git 2.56.0. Không thiếu công cụ nào cho GĐ1.
- Thư viện bản đồ Python (pyproj, shapely, rasterio, scipy, overturemaps...) đều có bản cài sẵn cho Python 3.14; đã cài vào `.venv`, danh sách ở `tools/map/requirements.txt`.

- Chrome đã chạy mặc định trên RTX 4050 (người dùng đã đổi trong Windows Settings).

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
- Pipeline: `tools/map/fetch.py` tải, `build.py` dựng, `scripts/compress-map.mjs` nén, `scripts/decode-map.mjs` giải nén, `verify.py` kiểm tra, `race_loop.py` lập và đo tuyến đua, `markings.py` vẽ vạch theo cả tuyến phố, `overlay.py` chồng lớp. `data/raw` và `data/build` không đưa vào git, tạo lại bằng `npm run map`.
- Mọi lớp mặt đất cắt chung một lưới tọa độ 1/128 m nên các ô khít nhau. Đừng lượng tử hóa lại GLB, sẽ hở mép.
- `public/map/roads.json` là đồ thị đường cho GĐ2 và GĐ3 (AI, minimap, tên phố). Vài đường chạy tiếp ra ngoài phạm vi map.
- `powerPreference: "high-performance"` trong code không đủ để Chrome/Edge trên máy này chọn card rời, phải đặt trong Windows.

## Còn tồn đọng
- Thiếu đê sông Hồng, chiều cao nhà là ước lượng: xem `DATA_GAPS.md`.
- Vài nhà Google/Microsoft chồng nhẹ lên nhà OSM nên tường nhấp nháy khi nhìn gần. Xử lý khi làm mặt tiền ở GĐ4.
- Chưa có va chạm vật lý với map: thuộc GĐ2.
