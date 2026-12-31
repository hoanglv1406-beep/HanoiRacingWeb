# DỮ LIỆU CÒN THIẾU VÀ CHỖ PHẢI ƯỚC LƯỢNG

Không có đường, tên phố hay vị trí nào được bịa ra. Những gì dưới đây là số liệu nguồn không có nên phải ước lượng.
Mỗi đường trong `data/geojson/road_centerlines.geojson` ghi rõ `lanes_known` và `width_source`; mỗi nhà ghi `height_source`.

## Đường
- **Số làn:** OSM có cho 577/903 đoạn. Đoạn thiếu: ngõ và đường nội bộ tính 1 làn, còn lại 2 làn (danh sách ở cuối).
- **Bề rộng:** chỉ 163 đoạn đo được từ mép đường vẽ sẵn hoặc tag. 132 đoạn suy từ khoảng trống giữa hai dãy nhà. 608 đoạn lấy theo số làn, bằng trung vị các phố đo được (2 làn 8 m, 3 làn 10,8 m, 4 làn 13,4 m), riêng trục chính 3,5 m mỗi làn.
- **Hàng Khay và Tràng Tiền** là hai chiều theo OSM bản 2026-12. Nếu ngoài đời đã đổi thì sửa trên OSM rồi chạy lại `npm run map`.
- **Vỉa hè:** quanh hồ lấy từ OSM; nơi khác rộng 2 đến 3,5 m theo cấp đường.
- **Vạch chia làn, mũi tên:** chia đều theo số làn và mép đường, không phải vị trí vạch thật. Chỗ giảm số làn giả định làn bên phải mất. Mũi tên lấy theo `turn:lanes` nếu OSM có, không có thì vẽ mũi tên thẳng. Vạch sang đường đặt đúng chỗ OSM.
- **Cầu Chương Dương:** đúng mặt bằng; cao 5,5 m và độ dốc nhánh lên (tối đa 8,8%) là ước lượng.
- Một đường chui (`tunnel=yes`, way 1396498173) và cầu đi bộ (way 1088847148) chưa dựng.

## Tuyến đua quanh hồ
Tuyến 1731 m, OSM vẽ sẵn mép đường gần như toàn bộ. 85 m có ít nhất một mép do ta dựng (lệch mép OSM trên 0,3 m). Ở Lê Thái Tổ (s = 1118) và gần Cầu Gỗ (s = 535) ta nới một bên tối đa 1 m để tim đường nằm giữa; còn lại chủ yếu là góc bo ở miệng phố bên và lối vào.

| s (m) | Phố | Bên | Vị trí đầu đoạn | Lệch mép OSM tối đa (m) |
| --- | --- | --- | --- | --- |
| 20 đến 21 | Phố Đinh Tiên Hoàng | phải | 21.027036, 105.853522 | 1.42 |
| 24 đến 25 | Phố Đinh Tiên Hoàng | phải | 21.027072, 105.853528 | 1.14 |
| 59 đến 59 | Phố Đinh Tiên Hoàng | phải | 21.027384, 105.853579 | 0.37 |
| 120 đến 122 | Phố Đinh Tiên Hoàng | phải | 21.027929, 105.853672 | 0.59 |
| 153 đến 154 | Phố Đinh Tiên Hoàng | phải | 21.028222, 105.853726 | 0.89 |
| 157 đến 158 | Phố Đinh Tiên Hoàng | phải | 21.028258, 105.853732 | 5.85 |
| 160 đến 160 | Phố Đinh Tiên Hoàng | phải | 21.028285, 105.853736 | 0.33 |
| 183 đến 183 | Phố Đinh Tiên Hoàng | phải | 21.028490, 105.853768 | 0.39 |
| 187 đến 188 | Phố Đinh Tiên Hoàng | phải | 21.028526, 105.853773 | 5.86 |
| 212 đến 214 | Phố Đinh Tiên Hoàng | phải | 21.028750, 105.853804 | 0.75 |
| 225 đến 227 | Phố Đinh Tiên Hoàng | phải | 21.028867, 105.853815 | 0.50 |
| 293 đến 294 | Phố Đinh Tiên Hoàng | phải | 21.029481, 105.853849 | 1.23 |
| 298 đến 298 | Phố Đinh Tiên Hoàng | phải | 21.029526, 105.853851 | 0.31 |
| 437 đến 439 | Phố Đinh Tiên Hoàng | phải | 21.030730, 105.853669 | 0.63 |
| 502 đến 503 | Phố Đinh Tiên Hoàng | phải | 21.031243, 105.853368 | 0.56 |
| 535 đến 544 | Phố Đinh Tiên Hoàng | phải | 21.031507, 105.853222 | 0.57 |
| 837 đến 837 | Phố Lê Thái Tổ | phải | 21.031032, 105.850940 | 0.34 |
| 839 đến 841 | Phố Lê Thái Tổ | phải | 21.031014, 105.850942 | 4.39 |
| 857 đến 857 | Phố Lê Thái Tổ | phải | 21.030855, 105.850978 | 0.31 |
| 861 đến 863 | Phố Lê Thái Tổ | phải | 21.030820, 105.850988 | 3.92 |
| 867 đến 867 | Phố Lê Thái Tổ | phải | 21.030768, 105.851002 | 0.61 |
| 894 đến 895 | Phố Lê Thái Tổ | phải | 21.030531, 105.851063 | 0.50 |
| 913 đến 913 | Phố Lê Thái Tổ | phải | 21.030362, 105.851100 | 0.32 |
| 1118 đến 1140 | Phố Lê Thái Tổ | trái | 21.028544, 105.851346 | 1.04 |
| 1208 đến 1208 | Phố Lê Thái Tổ | trái | 21.027755, 105.851163 | 1.65 |
| 1479 đến 1480 | Phố Hàng Khay | phải | 21.025768, 105.852273 | 0.34 |
| 1483 đến 1483 | Phố Hàng Khay | phải | 21.025757, 105.852309 | 3.75 |
| 1485 đến 1485 | Phố Hàng Khay | phải | 21.025752, 105.852328 | 0.71 |
| 1560 đến 1564 | Phố Hàng Khay | phải | 21.025553, 105.853018 | 0.35 |

## Cao độ
- GLO-30 đo cả mái nhà và tán cây, sai số đứng cỡ vài mét. Đã lọc còn mặt đất thoai thoải trong khoảng -1,5 đến +3 m so với bờ hồ.
- **Mất đê sông Hồng** dọc Trần Quang Khải, Trần Nhật Duật và dốc xuống Phúc Tân: ô 30 m quá thô để thấy.
- Bờ hồ cao hơn mặt nước 1,2 m là ước lượng.

## Nhà
- Chỉ 153 nhà có chiều cao hoặc số tầng trong OSM. 9.628 nhà còn lại ước lượng từ GLO-30, chia theo tầng 3,4 m, có xê dịch nhẹ giữa các nhà. Đúng cỡ chung của khu, không đúng từng nhà.
- Khoảng 3.100 m2 footprint đè lên lòng đường bị cắt bớt, gồm cả các ngõ đi xuyên qua nhà.
- Way 1220021897 (khuôn viên cổng đền Ngọc Sơn) gắn nhầm `building=yes`, trùm lên Tháp Bút nên bỏ, chưa dựng Nghi Môn và Đài Nghiên.

## Công trình
- **Tháp Bút:** báo chí ghi cao 28 m, OSM ghi 12 m. Chân tháp trong OSM chỉ rộng 2,1 m nên 28 m rất khó đúng; đang dùng 12 m trên gò 4 m. Cần người biết rõ xác nhận.
- **Đảo Tháp Rùa:** trong game đúng bằng OSM (525,5 m2, 22,2 x 26,2 m), tháp cũng khớp (6,28 x 4,54 m so với 6,26 x 4,56 m). [VinWonders](https://vinwonders.com/vi/wonderpedia/news/thap-rua-ho-guom/) lại ghi gò rộng khoảng 350 m2. Chưa có nguồn thứ ba nên giữ theo OSM. Đảo đang là khối phẳng, vách đứng, trông nặng hơn gò đất thoải ngoài đời.
- **Cầu Thê Húc:** không tìm được bề rộng; dùng 3 m. Độ vồng 0,9 m cũng là ước lượng.
- **Nhà hát Lớn:** đa số báo ghi 34 m, một báo ghi 24 m; dùng 34 m. Dáng mái là khối tạm.

## Cây, đèn, ghế, bồn hoa (GĐ4)
Chỉ lấy vị trí thật khi OSM có; phần còn lại do `tools/map/dress.py` rải theo quy tắc, không phải khảo sát.

| Vật | Vị trí từ OSM | Rải theo quy tắc | Quy tắc |
| --- | --- | --- | --- |
| Cây | 801 (788 cây lẻ, 13 cây trong hàng cây) | 3.684 | Dọc phố mỗi loại phố một nhịp, cách bó vỉa 1 m, tránh giao lộ 14 m (3.386); trong vườn hoa cách nhau 7,5 m (291); 7 cây nghiêng ra mặt hồ |
| Cột đèn | 0 | 636 | Dọc phố chính cứ 30 m một cột; đèn cổ quanh hồ |
| Ghế đá | 11 | 61 | Quanh hồ, nhìn ra mặt nước |
| Bồn hoa | 12 | 233 | Trong vườn hoa và dải phân cách có cỏ |

- OSM không ghi loài và chiều cao cho hầu hết cây: loài chỉ là ba dáng chung (tán rộng, tán dẹt kiểu phượng, tán bầu của cây phố), chiều cao 8,5 đến 15,5 m là ước lượng.
- 43 cây OSM bị bỏ vì tính ra nằm giữa lòng đường, sát tường hoặc trùng cây khác. Cây OSM nào chạm mép đường đua thì dịch ra tối đa 1,8 m để không cản xe.
- Không đặt cây trong tầm nhìn 45 m phía trước xe trên đường đua, nên vài đoạn cua thưa cây hơn ngoài đời.
- Chỉ cây cao từ 10,5 m và cột đèn đường có va chạm. Cây nhỏ hơn, ghế đá, bồn hoa thì xe đi xuyên qua.
- Nắp cống, hố thu nước, vết vá, vết dầu, vệt lốp trên mặt đường là rải ngẫu nhiên theo làn.

## Mặt tiền nhà (GĐ4 phần B): SUY ĐOÁN
OSM không ghi kiểu nhà, màu tường, cửa hay biển hiệu. `tools/map/houses.py` chọn theo diện tích, chiều cao, khu vực; không phải khảo sát, không lấy từ Google.

| Kiểu | Số khối | Quy tắc |
| --- | --- | --- |
| Nhà ống | 5.648 | Mặc định cho nhà dưới 250 m2 |
| Nhà phố cổ, cửa chớp, đa số mái ngói | 3.479 | Phía bắc và tây bắc hồ, cao dưới 11,6 m |
| Biệt thự Pháp | 416 | Phía nam và đông hồ, cao dưới 12,5 m |
| Nhà cơ quan, khách sạn | 193 | Trên 420 m2, hoặc tên trên OSM là cơ quan, ngân hàng, khách sạn |
| Cao ốc kính | 29 | Cao trên 27 m và rộng trên 250 m2 |
| Đền, bia, tháp | 24 | Theo tên trên OSM |

- Số tầng tính ngược từ chiều cao nhà, mà chiều cao đa số cũng là ước lượng, nên số tầng không chắc đúng ngoài đời.
- Mọi tên trên biển hiệu là hư cấu; cửa hàng ở mỗi nhà không phải cửa hàng thật.
- Tum, bồn nước, mái tôn, cục nóng, dây điện đặt ngẫu nhiên. Dây điện quanh hồ ngoài đời phần lớn đã hạ ngầm.
- Tum và mái tôn cao hơn đỉnh khối nhà tới 2,7 m; chúng không có va chạm và không đổi chiều cao đã ghi.

## Sáu công trình riêng (GĐ4 phần B)
Vị trí, hướng, mặt bằng theo OSM; hoa văn và tỉ lệ từng phần nhìn ảnh mà dựng, không có bản vẽ đo.
- **Bưu điện Hà Nội:** khối góc Đinh Tiên Hoàng - Đinh Lễ hiện cao 17,8 m, bằng dãy nhà 5 tầng liền kề trên OSM. Va chạm vẫn là khối cũ cao 7,2 m, xe không thấy khác biệt. Cột, bậc thềm, mái đua không có va chạm.
- **Tràng Tiền Plaza:** OSM ghi 19 m, 6 tầng; ảnh cho thấy tầng trệt, ba tầng giữa và một tầng áp mái thụt vào nên dựng 5 tầng trong 19 m, chóp nhô tới 26 m. Khối đo đạc cũ đặt chóp nhầm ở góc tây nam, chỉ ảnh hưởng phần trên cao.
- **Nhà hát Lớn:** mái khán phòng cao 34 m theo báo chí, trông cao hơn ảnh chụp chính diện; chưa có số đo tin cậy.
- **Lầu Đắc Nguyệt:** OSM không vẽ, đặt sát đầu cầu phía đảo. **Đài Nghiên:** mặt bằng và cao 6 m theo OSM, dáng là phỏng đoán.
- **Đền Ngọc Sơn:** chưa tách ba nếp nhà như ngoài đời, vẫn là một khối hai tầng mái theo mặt bằng OSM.

## Đảo Tháp Rùa và cửa hàng (GĐ4 phần C)
- OSM vẽ bờ đảo bằng vài đoạn thẳng. Bờ cong, đá và cỏ nước trong game là phỏng đoán, lệch bờ OSM tối đa 1,7 m, diện tích giữ nguyên.
- Đồ bày trong cửa hàng là hình tự vẽ theo nghề trên biển, không chụp lại cửa hàng thật nào.

## Đèn đêm (GĐ4 phần C)
- Đèn đường, đèn ven hồ đặt theo quy tắc từ phần A, không phải vị trí thật. Dây đèn trang trí mắc giữa các cột đèn ven hồ, đèn hắt Tháp Rùa, cầu Thê Húc, đền Ngọc Sơn, Tháp Bút, Nhà hát Lớn, Tràng Tiền Plaza: màu và độ sáng là phỏng chừng. Cửa sổ sáng đèn chọn ngẫu nhiên.
- Vũng nước nằm theo ảnh nhiễu, không theo chỗ trũng thật của mặt đường.

- 24 cột đèn thêm ở GĐ5 (`tools/map/lamps.py`) đặt ở vỉa hè gần nhất của những đoạn đường đua còn tối, trong đó có ngã rẽ đầu bắc hồ. Đây là quy tắc, không phải vị trí cột đèn thật.

## Âm thanh (GĐ5)
- Phố xa thu ở Paris, chim và côn trùng thu ở Pháp (BigSoundBank). Chưa có bản ghi ở Hà Nội với giấy phép dùng được.
- Tiếng máy ba xe tự tổng hợp, không mô phỏng xe thật nào.

## Đồ vỉa hè và khán giả (GĐ4 phần C)
- Xe máy, bàn ghế, xe đẩy, chậu cây rải theo quy tắc trước các gian cửa hàng trong game, không phải vị trí thật. Khán giả, rào, cờ, băng rôn là của giải đua hư cấu.

## Độ chính xác của chính OSM
So 41 nhà lớn với footprint Microsoft vẽ từ ảnh vệ tinh: lệch trung vị 2,6 m; nhìn chung OSM nằm lệch khoảng 0,9 m về phía tây và 0,9 m về phía nam so với Microsoft. Đây là sai khác giữa hai nguồn, không biết nguồn nào đúng hơn. Các sai số trong báo cáo GĐ1 là so với OSM, chưa phải so với đo đạc thực địa.

## Đường có tên nhưng OSM thiếu số làn (114)
Hàng Muối (Mặt Sau), Lối vào Thư viện Quốc gia Phố Tràng Thi, Lối đi nội bộ Chợ Hàng Da, Ngách 15/1 Phố Vọng Hà, Ngách 44/3 Phố Hàm Tử Quan, Ngách 5/613 Đường Hồng Hà, Ngõ 1 Phố Vọng Hà, Ngõ 105 Phố Vọng Hà, Ngõ 107 Phố Phùng Hưng, Ngõ 14 Lê Phụng Hiểu, Ngõ 143 Phố Phúc Tân, Ngõ 15 Phố Vọng Hà, Ngõ 151 Phố Phúc Tân, Ngõ 153 Phố Phúc Tân, Ngõ 175 Phố Phúc Tân, Ngõ 183 Phố Phúc Tân, Ngõ 193 Phố Phúc Tân, Ngõ 195 Phố Phúc Tân, Ngõ 1A Phố Đặng Thái Thân, Ngõ 22 Phố Lương Ngọc Quyến, Ngõ 26 Hàng Bài, Ngõ 26 Lý Thường Kiệt, Ngõ 367 Phố Phúc Tân, Ngõ 377 Phố Phúc Tân, Ngõ 383 Phố Phúc Tân, Ngõ 39 Phố Lý Thường Kiệt, Ngõ 39 Phố Tràng Tiền, Ngõ 3B Đặng Thái Thân, Ngõ 43 Phố Vọng Hà, Ngõ 43 Đường Bạch Đằng, Ngõ 435 Đường Hồng Hà, Ngõ 44 Phố Hàm Tử Quan, Ngõ 44 Phố Nguyên Khiết, Ngõ 463 Hồng Hà, Ngõ 515 Đường Hồng Hà, Ngõ 557 Đường Hồng Hà, Ngõ 565 Đường Hồng Hà, Ngõ 573 Đường Hồng Hà, Ngõ 597 Đường Hồng Hà, Ngõ 6 Lê Thánh Tông, Ngõ 613 Đường Hồng Hà, Ngõ 62 Phố Bảo Linh, Ngõ 633 Đường Hồng Hà, Ngõ 659 Đường Hồng Hà, Ngõ 69 Phố Vọng Hà, Ngõ 715 Đường Hồng Hà, Ngõ 9 Vọng Đức, Ngõ 97 Phố Vọng Hà, Ngõ 99 Phố Vọng Hà, Ngõ Dã Tượng, Ngõ Gạch, Ngõ Huyện, Ngõ Hài Tượng, Ngõ Hàng Chỉ, Ngõ Hội Vũ, Ngõ Lý Thường Kiệt, Ngõ Nhà Chung, Ngõ Nội Miếu, Ngõ Phất Lộc, Ngõ Phủ Doãn, Ngõ Trung Yên, Ngõ Tràng Tiền, Ngõ Trạm, Ngõ Tạm Thương, Ngõ Yên Thái, Ngõ Đào Duy Từ, Ngõ Đồng Xuân, Phố Báo Khánh, Phố Bảo Linh, Phố Chương Dương Độ, Phố Chợ Gạo, Phố Cổng Đục, Phố Cửa Đông, Phố Dã Tượng, Phố Gia Ngư, Phố Hàm Tử Quan, Phố Hàng Buồm, Phố Hàng Bút, Phố Hàng Cá, Phố Hàng Gai, Phố Hàng Giầy, Phố Hàng Gà, Phố Hàng Muối, Phố Hàng Phèn, Phố Hàng Rươi, Phố Hàng Vải, Phố Hàng Đồng, Phố Hỏa Lò, Phố Hồ Hoàn Kiếm, Phố Lãn Ông, Phố Lê Thạch, Phố Lò Rèn, Phố Lò Sũ, Phố Lương Ngọc Quyến, Phố Mã Mây, Phố Nguyên Khiết, Phố Nguyễn Khắc Cần, Phố Nguyễn Siêu, Phố Nguyễn Văn Tố, Phố Nguyễn Xí, Phố Phạm Ngũ Lão, Phố Quang Trung, Phố Thuốc Bắc, Phố Tông Đản, Phố Tạ Hiện, Phố Tố Tịch, Phố Vọng Hà, Phố Đinh Liệt, Phố Đinh Lễ, Phố Đào Duy Từ, Phố Đông Thái, Số 2 Ngõ Trạm, Đường Hồng Hà, Đường Trần Nhật Duật
