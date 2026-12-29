# KẾ HOẠCH

Làm lần lượt. Chỉ sang giai đoạn sau khi đạt tiêu chí và người dùng đồng ý.

## Khởi tạo
Kiểm tra máy, tạo project Vite + TypeScript + three.js + Rapier, chạy cảnh trống, in tên GPU, ghi tài liệu.

## GĐ1: Map khối Hồ Gươm
Phạm vi: S 21.0220, W 105.8460, N 21.0370, E 105.8590.
- Đường đúng số làn, bề rộng, chiều chạy; giao lộ liền; vỉa hè.
- Nhà theo footprint; hồ.
- Khối tạm cho Tháp Rùa, cầu Thê Húc, đền Ngọc Sơn, Tháp Bút, Nhà hát Lớn, Tràng Tiền Plaza.
- Camera bay.

**Đạt khi:** đường lệch tối đa 1 m so với centerline; có ảnh chồng 2 lớp; bảng sai số 10 mốc; mặt đường không lỗ hay bậc nhảy.

## GĐ2: Xe
- 1 xe thể thao lái ổn trước, rồi thêm sedan và SUV.
- Vật lý Rapier bước cố định, simcade, drift, 3 camera, bàn phím + tay cầm, phím R reset.

**Đạt khi:** có số đo 0-100, phanh 100-0, tốc độ tối đa; xe tự chạy 1 vòng không lọt map, không rung.

## GĐ3: Gameplay
- Vòng đua Đinh Tiên Hoàng, Hàng Khay, Lê Thái Tổ; checkpoint, đếm vòng, chống đi tắt.
- Chạy tự do, Tính giờ, Đua 3 vòng với 3-5 AI tùy FPS, 3 độ khó.
- HUD tiếng Việt, minimap, tên phố, menu, lưu kỷ lục.

**Đạt khi:** 5 cuộc đua tự động đều về đích; không xe nào kẹt quá 10 giây; xếp hạng đúng.

## GĐ4: Đồ họa
Làm lần lượt và đo FPS sau từng mục:
1. Ánh sáng HDRI + bóng đổ theo tầng.
2. Tone mapping tự nhiên.
3. Mặt đường PBR có vết vá, vũng nước.
4. Mặt tiền kiểu Hà Nội (nhà ống, phố cổ, biệt thự Pháp, cao ốc) có ban công, điều hòa, biển hiệu hư cấu, dây điện.
5. Công trình chi tiết.
6. Cây ven hồ.
7. Mặt hồ phản chiếu.
8. Sơn và kính xe.
9. Nắng trưa, hoàng hôn, đêm, mưa phùn.
10. AO, bloom nhẹ, motion blur chỉ bật ở High.

**Đạt khi:** chụp 8 góc cố định, tự xem, liệt kê điểm trông giả và sửa ít nhất 3 lượt.

## GĐ5: Hoàn thiện
- Âm thanh động cơ theo RPM, lốp, gió, va chạm; khói lốp, nước bắn.
- Mức Low/Medium/High; đổi phím; màn hình tải; Credits; bản build.

**Đạt khi:** chơi 20 phút không văng; RAM không tăng dần; có bảng FPS trung bình và 1% low.

## GĐ6: Mở rộng
Phố cổ, Ba Đình, Hồ Tây, stream theo ô. Đề xuất phạm vi và dung lượng cho người dùng duyệt trước khi làm.
