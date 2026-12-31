# Hà Nội Racing

![Tháp Rùa lúc hoàng hôn, chụp trong game](public/ui/ho-guom.webp)

Game đua xe 3D chạy trên trình duyệt máy tính. Đường sá quanh Hồ Hoàn Kiếm dựng theo dữ liệu bản đồ mở, tỉ lệ 1:1. Đường đua là một vòng quanh hồ, dài 1.731 m.

## Chơi ngay

Chơi trên mạng, không cần cài gì: **https://hoanglv1406-beep.github.io/HanoiRacingWeb/** (Chrome hoặc Edge trên máy tính). Kỷ lục ở đó lưu riêng với bản chơi trên máy.

Chơi trên máy:

1. Cài [Node.js](https://nodejs.org) bản LTS (từ 22.12 trở lên).
2. Tải kho này về, bấm đúp `choi-game.bat`. Lần đầu máy tải thêm vài gói và dựng bản chơi nên mất vài phút, cần mạng. Từ lần sau chỉ vài giây và không cần mạng.
3. Trình duyệt tự mở game. Đóng cửa sổ đen là tắt game.

Kỷ lục và cài đặt nằm trong trình duyệt, ở địa chỉ `http://127.0.0.1:4180`. Đổi trình duyệt, xóa dữ liệu trang hoặc mở game ở địa chỉ khác thì không thấy kỷ lục cũ. Nếu cổng 4180 đang bận, game chạy tạm ở cổng kế tiếp và báo trong cửa sổ đen.

## Cách chơi

| Chế độ | Nội dung |
|---|---|
| Tính giờ | Chạy một mình, phá kỷ lục của chính bạn. Xe bóng mờ là vòng nhanh nhất. Đường khô và đường ướt có kỷ lục riêng |
| Chạy tự do | Cả khu phố quanh hồ, không rào chắn, có camera bay |
| Đua với AI | 5 đối thủ, 3 vòng, ba độ khó |

Ba xe hư cấu: thể thao (nhanh, văng đuôi được), sedan (êm, dễ lái), SUV (nặng, leo vỉa hè tốt). Bốn kiểu trời: trưa nắng, hoàng hôn, đêm, mưa phùn. Mưa làm đường trơn hơn 20%.

Đi tắt qua vỉa hè bị cộng giây. Ra khỏi đường quá lâu thì xe được đưa về checkpoint cuối. Lần đầu mở, game mời học lái khoảng 1 phút; học lại bằng nút "Học lái" ở menu.

## Phím

| Việc | Bàn phím | Tay cầm |
|---|---|---|
| Ga | W hoặc ↑ | RT |
| Phanh, lùi | S hoặc ↓ | LT |
| Lái | A D hoặc ← → | Cần trái |
| Phanh tay (drift) | Space | A |
| Đổi camera | C | Y |
| Đặt lại xe | R | B |
| Tạm dừng | Esc hoặc P | Start |
| Đổi xe (chạy tự do) | V | RB |
| Camera bay (chạy tự do) | F | View |

Đổi phím ở menu, mục Bảng phím. Cố định: Esc tạm dừng, F2 chỉnh thông số xe, F3 bảng kỹ thuật, F11 toàn màn hình.

## Cấu hình

- Windows 10 hoặc 11, Chrome hoặc Edge bản mới, có bật tăng tốc đồ họa.
- Máy đã thử: Core i5-12450H, RAM 8 GB, RTX 4050 Laptop 6 GB, màn hình 1920x1080. Mức Vừa và Cao đều trên 60 FPS với 6 xe ở cả bốn kiểu trời. Chưa thử trên máy nào khác.
- Lần đầu mở, game tự đo máy và chọn mức đồ họa. Đổi hoặc đo lại trong Cài đặt.
- Hình giật dù máy mạnh: cắm sạc, đóng bớt chương trình khác, và kiểm tra Windows có cho trình duyệt dùng card rời không (Cài đặt, Màn hình, Đồ họa).

## Nguồn dữ liệu

- Bản đồ: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0; nhà bổ sung từ [Overture Maps](https://docs.overturemaps.org/attribution/). Dữ liệu bản đồ trong `public/map` vì thế cũng theo ODbL 1.0.
- Cao độ: Copernicus DEM GLO-30.
- Mô hình xe: Car Concept (Darmstadt Graphics Group, CC BY 4.0) và Generic passenger car pack (Comrade1280, CC BY 4.0), đã sửa.
- Bầu trời, chất liệu, cây: Poly Haven, CC0. Âm thanh: BigSoundBank, CC0, và phần tự tổng hợp.

Danh sách đầy đủ: [ATTRIBUTION.md](ATTRIBUTION.md). Chỗ thiếu dữ liệu hoặc phỏng đoán: [DATA_GAPS.md](DATA_GAPS.md).

## Lỗi và hạn chế còn lại

- **Âm thanh chưa có ai nghe duyệt**, mới kiểm tra bằng số đo. Nghe thử từng tiếng ở `http://127.0.0.1:4180/nghe-thu.html` khi game đang mở. Chim và phố là bản ghi ở Pháp, không phải Hà Nội.
- Mặt tiền nhà, cây, đèn đường, đồ vỉa hè đặt theo quy tắc, không giống từng căn nhà ngoài đời. Đền Ngọc Sơn là một khối, chưa tách ba nếp nhà.
- Tay cầm mới thử bằng tay cầm giả lập.
- Máy bận hoặc hạ xung CPU thì hình có thể khựng nhẹ trên màn hình 144 Hz.
- Chưa chạy trên điện thoại, máy tính bảng.

## Cho người sửa mã

`npm ci`, rồi `npm run dev`. Kiểm tra bằng `npm run typecheck`, `npm test`, `npm run build`. Các lệnh dựng map, chất liệu, âm thanh và đo đạc nằm trong [CLAUDE.md](CLAUDE.md); tiến độ ở [PROGRESS.md](PROGRESS.md).
