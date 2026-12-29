# TRẠNG THÁI

Cập nhật: 2026-12-29

**Đang ở:** GĐ1 làm xong, đủ tiêu chí, nằm trên nhánh `gd1-map`. Chờ người dùng duyệt để sang GĐ2.

| Giai đoạn | Trạng thái |
| --- | --- |
| Khởi tạo | Xong |
| GĐ1 Map khối Hồ Gươm | Xong, chờ duyệt |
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
| Lệch tim đường tối đa 1 m | Tối đa 0.85 m, p95 0.13 m, 7784 mặt cắt |
| Không lỗ | 0 cạnh hở trên 108575 tam giác mặt đất; 0/105536 điểm dọc tim đường bị mất mặt đường |
| Không bậc nhảy | Gãy cao độ lớn nhất 14.4 mm; dốc lớn nhất 8.81% (nhánh lên cầu Chương Dương) |
| Ảnh chồng 2 lớp | `artifacts/gd1/chong-lop-*.png` |
| FPS 1080p, RTX 4050 | 144 trung bình (chạm trần màn hình), 1% low từ 72 đến 138 qua ba lần đo |
| Draw call, tam giác | Tối đa 96 và 169 nghìn khi bay quanh hồ; 247 và 317 nghìn khi nhìn cả map từ trên cao |
| Dung lượng map | 5,3 MB; bản build 10 MB |
| Lỗi console | 0 |

Không đo được tim đường ở: gần giao lộ 3838, khúc cua gắt 618, hai đường nhập làn 58, loe vào giao lộ 17, không có mép trong 25 m 9 mặt cắt.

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

## Ghi chú kỹ thuật
- Pipeline: `tools/map/fetch.py` tải, `build.py` dựng, `scripts/compress-map.mjs` nén, `scripts/decode-map.mjs` giải nén, `verify.py` kiểm tra, `overlay.py` chồng lớp. `data/raw` và `data/build` không đưa vào git, tạo lại bằng `npm run map`.
- Mọi lớp mặt đất cắt chung một lưới tọa độ 1/128 m nên các ô khít nhau. Đừng lượng tử hóa lại GLB, sẽ hở mép.
- `public/map/roads.json` là đồ thị đường cho GĐ2 và GĐ3 (AI, minimap, tên phố). Vài đường chạy tiếp ra ngoài phạm vi map.
- `powerPreference: "high-performance"` trong code không đủ để Chrome/Edge trên máy này chọn card rời, phải đặt trong Windows.

## Còn tồn đọng
- Thiếu đê sông Hồng, chiều cao nhà là ước lượng: xem `DATA_GAPS.md`.
- Vài nhà Google/Microsoft chồng nhẹ lên nhà OSM nên tường nhấp nháy khi nhìn gần. Xử lý khi làm mặt tiền ở GĐ4.
- Chưa có va chạm vật lý với map: thuộc GĐ2.
