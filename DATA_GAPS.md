# DỮ LIỆU CÒN THIẾU VÀ CHỖ PHẢI ƯỚC LƯỢNG

Không có đường, tên phố hay vị trí nào được bịa ra. Những gì dưới đây là số liệu nguồn không có nên phải ước lượng.
Mỗi đường trong `data/geojson/road_centerlines.geojson` ghi rõ `lanes_known` và `width_source`; mỗi nhà ghi `height_source`.

## Đường
- **Số làn:** OSM có cho 577/903 đoạn. Đoạn thiếu: ngõ và đường nội bộ tính 1 làn, còn lại 2 làn (danh sách ở cuối).
- **Bề rộng:** chỉ 163 đoạn đo được từ mép đường vẽ sẵn hoặc tag. 132 đoạn suy từ khoảng trống giữa hai dãy nhà. 608 đoạn lấy theo số làn, bằng trung vị các phố đo được (2 làn 8 m, 3 làn 10,8 m, 4 làn 13,4 m), riêng trục chính 3,5 m mỗi làn.
- **Hàng Khay và Tràng Tiền** là hai chiều theo OSM bản 2026-12. Nếu ngoài đời đã đổi thì sửa trên OSM rồi chạy lại `npm run map`.
- **Vỉa hè:** quanh hồ lấy từ OSM; nơi khác rộng 2 đến 3,5 m theo cấp đường.
- **Vạch chia làn, mũi tên:** vẽ theo số làn và chiều chạy, không phải vị trí vạch thật. Vạch sang đường đặt đúng chỗ OSM.
- **Cầu Chương Dương:** đúng mặt bằng; cao 5,5 m và độ dốc nhánh lên (tối đa 8,8%) là ước lượng.
- Một đường chui (`tunnel=yes`, way 1396498173) và cầu đi bộ (way 1088847148) chưa dựng.

## Cao độ
- GLO-30 đo cả mái nhà và tán cây, sai số đứng cỡ vài mét. Đã lọc còn mặt đất thoai thoải trong khoảng -1,5 đến +3 m so với bờ hồ.
- **Mất đê sông Hồng** dọc Trần Quang Khải, Trần Nhật Duật và dốc xuống Phúc Tân: ô 30 m quá thô để thấy.
- Bờ hồ cao hơn mặt nước 1,2 m là ước lượng.

## Nhà
- Chỉ 153 nhà có chiều cao hoặc số tầng trong OSM. 9.632 nhà còn lại ước lượng từ GLO-30, chia theo tầng 3,4 m, có xê dịch nhẹ giữa các nhà. Đúng cỡ chung của khu, không đúng từng nhà.
- Khoảng 3.100 m2 footprint đè lên lòng đường bị cắt bớt, gồm cả các ngõ đi xuyên qua nhà.
- Way 1220021897 (khuôn viên cổng đền Ngọc Sơn) gắn nhầm `building=yes`, trùm lên Tháp Bút nên bỏ, chưa dựng Nghi Môn và Đài Nghiên.

## Công trình
- **Tháp Bút:** báo chí ghi cao 28 m, OSM ghi 12 m. Chân tháp trong OSM chỉ rộng 2,1 m nên 28 m rất khó đúng; đang dùng 12 m trên gò 4 m. Cần người biết rõ xác nhận.
- **Cầu Thê Húc:** không tìm được bề rộng; dùng 3 m. Độ vồng 0,9 m cũng là ước lượng.
- **Nhà hát Lớn:** đa số báo ghi 34 m, một báo ghi 24 m; dùng 34 m. Dáng mái là khối tạm.

## Độ chính xác của chính OSM
So 41 nhà lớn với footprint Microsoft vẽ từ ảnh vệ tinh: lệch trung vị 2,6 m; nhìn chung OSM nằm lệch khoảng 0,9 m về phía tây và 0,9 m về phía nam so với Microsoft. Đây là sai khác giữa hai nguồn, không biết nguồn nào đúng hơn. Các sai số trong báo cáo GĐ1 là so với OSM, chưa phải so với đo đạc thực địa.

## Đường có tên nhưng OSM thiếu số làn (114)
Hàng Muối (Mặt Sau), Lối vào Thư viện Quốc gia Phố Tràng Thi, Lối đi nội bộ Chợ Hàng Da, Ngách 15/1 Phố Vọng Hà, Ngách 44/3 Phố Hàm Tử Quan, Ngách 5/613 Đường Hồng Hà, Ngõ 1 Phố Vọng Hà, Ngõ 105 Phố Vọng Hà, Ngõ 107 Phố Phùng Hưng, Ngõ 14 Lê Phụng Hiểu, Ngõ 143 Phố Phúc Tân, Ngõ 15 Phố Vọng Hà, Ngõ 151 Phố Phúc Tân, Ngõ 153 Phố Phúc Tân, Ngõ 175 Phố Phúc Tân, Ngõ 183 Phố Phúc Tân, Ngõ 193 Phố Phúc Tân, Ngõ 195 Phố Phúc Tân, Ngõ 1A Phố Đặng Thái Thân, Ngõ 22 Phố Lương Ngọc Quyến, Ngõ 26 Hàng Bài, Ngõ 26 Lý Thường Kiệt, Ngõ 367 Phố Phúc Tân, Ngõ 377 Phố Phúc Tân, Ngõ 383 Phố Phúc Tân, Ngõ 39 Phố Lý Thường Kiệt, Ngõ 39 Phố Tràng Tiền, Ngõ 3B Đặng Thái Thân, Ngõ 43 Phố Vọng Hà, Ngõ 43 Đường Bạch Đằng, Ngõ 435 Đường Hồng Hà, Ngõ 44 Phố Hàm Tử Quan, Ngõ 44 Phố Nguyên Khiết, Ngõ 463 Hồng Hà, Ngõ 515 Đường Hồng Hà, Ngõ 557 Đường Hồng Hà, Ngõ 565 Đường Hồng Hà, Ngõ 573 Đường Hồng Hà, Ngõ 597 Đường Hồng Hà, Ngõ 6 Lê Thánh Tông, Ngõ 613 Đường Hồng Hà, Ngõ 62 Phố Bảo Linh, Ngõ 633 Đường Hồng Hà, Ngõ 659 Đường Hồng Hà, Ngõ 69 Phố Vọng Hà, Ngõ 715 Đường Hồng Hà, Ngõ 9 Vọng Đức, Ngõ 97 Phố Vọng Hà, Ngõ 99 Phố Vọng Hà, Ngõ Dã Tượng, Ngõ Gạch, Ngõ Huyện, Ngõ Hài Tượng, Ngõ Hàng Chỉ, Ngõ Hội Vũ, Ngõ Lý Thường Kiệt, Ngõ Nhà Chung, Ngõ Nội Miếu, Ngõ Phất Lộc, Ngõ Phủ Doãn, Ngõ Trung Yên, Ngõ Tràng Tiền, Ngõ Trạm, Ngõ Tạm Thương, Ngõ Yên Thái, Ngõ Đào Duy Từ, Ngõ Đồng Xuân, Phố Báo Khánh, Phố Bảo Linh, Phố Chương Dương Độ, Phố Chợ Gạo, Phố Cổng Đục, Phố Cửa Đông, Phố Dã Tượng, Phố Gia Ngư, Phố Hàm Tử Quan, Phố Hàng Buồm, Phố Hàng Bút, Phố Hàng Cá, Phố Hàng Gai, Phố Hàng Giầy, Phố Hàng Gà, Phố Hàng Muối, Phố Hàng Phèn, Phố Hàng Rươi, Phố Hàng Vải, Phố Hàng Đồng, Phố Hỏa Lò, Phố Hồ Hoàn Kiếm, Phố Lãn Ông, Phố Lê Thạch, Phố Lò Rèn, Phố Lò Sũ, Phố Lương Ngọc Quyến, Phố Mã Mây, Phố Nguyên Khiết, Phố Nguyễn Khắc Cần, Phố Nguyễn Siêu, Phố Nguyễn Văn Tố, Phố Nguyễn Xí, Phố Phạm Ngũ Lão, Phố Quang Trung, Phố Thuốc Bắc, Phố Tông Đản, Phố Tạ Hiện, Phố Tố Tịch, Phố Vọng Hà, Phố Đinh Liệt, Phố Đinh Lễ, Phố Đào Duy Từ, Phố Đông Thái, Số 2 Ngõ Trạm, Đường Hồng Hà, Đường Trần Nhật Duật
