# TRẠNG THÁI

Cập nhật: 2026-12-29

**Đang ở:** Khởi tạo đã xong. Chờ người dùng đổi GPU, giải phóng RAM và cho phép bắt đầu GĐ1.

| Giai đoạn | Trạng thái |
| --- | --- |
| Khởi tạo | Xong |
| GĐ1 đến GĐ6 | Chưa bắt đầu |

## Máy
- i5-12450H (8 nhân, 12 luồng), RAM 7,7 GB dùng được, Intel UHD + RTX 4050 Laptop 6 GB, ổ C trống 210 GB.
- Node 24.22.3, npm 11.19.1, Python 3.14.8, git 2.56.0. Không thiếu công cụ nào cho GĐ1.
- Thư viện bản đồ Python (osmium, pyproj, shapely, rasterio, geopandas, overturemaps...) đều có bản cài sẵn cho Python 3.14; mới kiểm tra, chưa cài. Sẽ cài vào `.venv` ở GĐ1.

## Kết quả chạy thử cảnh trống (cửa sổ 1600 x 900)
| Trình duyệt | GPU | FPS | Vật lý | Lỗi console |
| --- | --- | --- | --- | --- |
| Chrome 159, mặc định | Intel UHD | 139,9 | 60 Hz | 0 |
| Edge 159, mặc định | Intel UHD | 138,3 | 59,9 Hz | 0 |
| Chrome 159, ép card rời | RTX 4050 | 143,9 | 60 Hz | 0 |

FPS cảnh trống bị chặn bởi tần số quét màn hình, chưa nói lên sức mạnh của card.

## Việc cần người dùng làm
- [ ] Đổi trình duyệt sang card NVIDIA: Settings > System > Display > Graphics, chọn Google Chrome (chưa có thì Add desktop app, chọn `C:\Program Files\Google\Chrome\Application\chrome.exe`), đặt High performance, Save. Đóng hẳn Chrome rồi mở lại.
- [ ] Giải phóng RAM trước GĐ1: lúc kiểm tra chỉ còn trống 0,6 GB.

## Ghi chú kỹ thuật
- `powerPreference: "high-performance"` trong code không đủ để Chrome/Edge trên máy này chọn card rời.
- Bản build hiện nặng 4,9 MB (gzip 1,8 MB), phần lớn là three.js và Rapier (WASM nhúng base64).
