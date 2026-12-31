# NGUỒN VÀ GIẤY PHÉP

Dòng ghi công rút gọn luôn hiện ở góc phải dưới màn hình game, bấm vào để mở bảng Credits đầy đủ (trong `index.html`). Thêm nguồn mới thì sửa cả hai nơi.

## Dữ liệu bản đồ
| Nguồn | Dùng để | Giấy phép |
| --- | --- | --- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright), tải 2026-12-29 | Đường, làn, chiều chạy, mép đường, vỉa hè, nhà, hồ, công viên, công trình | ODbL 1.0. © OpenStreetMap contributors |
| [Overture Maps](https://docs.overturemaps.org/attribution/), lớp buildings | 1.503 nhà OSM còn thiếu: Google Open Buildings 1.205, Microsoft ML Buildings 298 | ODbL 1.0 (phần Google gốc CC BY 4.0) |
| [Copernicus DEM GLO-30](https://dataspace.copernicus.eu/) | Cao độ đất, ước lượng chiều cao nhà | © DLR e.V. 2010-2014 và © Airbus Defence and Space GmbH 2014-2018, cung cấp trong chương trình COPERNICUS của Liên minh châu Âu và ESA |
| [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints) | Chỉ để đối chiếu vị trí khi kiểm tra, không dùng để dựng map | ODbL 1.0 |

Dữ liệu dẫn xuất trong `data/geojson` và `public/map` theo ODbL 1.0: nếu phát hành game thì phải cho phép người khác lấy phần dữ liệu này theo cùng giấy phép.

## Kích thước công trình (chỉ lấy số liệu)
- Tháp Rùa: [Tuổi Trẻ](https://tuoitre.vn/thap-rua-goc-nhin-binh-yen-cua-ha-noi-20180730093535287.htm), [VinWonders](https://vinwonders.com/vi/wonderpedia/news/thap-rua-ho-guom/); chiều cao từng tầng từ OSM.
- Cầu Thê Húc: [Wikipedia](https://en.wikipedia.org/wiki/Th%C3%AA_H%C3%BAc_Bridge); vị trí 32 chân cột từ OSM.
- Tháp Bút: gò cao 4 m theo [Nhân Dân](https://nhandan.vn/hoi-cac-nha-su-hoc-post514503.html); ngòi bút 0,9 m theo [Báo Lào Cai](https://baolaocai.vn/thap-but-dai-nghien-cong-trinh-kien-truc-van-hoa-doc-dao-tai-ho-guom-post380700.html); thân tháp từ OSM.
- Nhà hát Lớn: cao 34 m theo [CafeLand](https://cafeland.vn/xu-huong/nha-hat-lon-ha-noi-cong-trinh-kien-truc-co-dien-phap-doc-dao-115618.html).

## Mô hình 3D
- **Xe thể thao** (`public/cars/sport.glb`): dựa trên [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept), © 2024 Darmstadt Graphics Group GmbH, tác giả Eric Chadwick, giấy phép [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Bản đó phát triển từ [Free Concept Car 004](https://sketchfab.com/3d-models/free-concept-car-004-public-domain-cc0-4cba124633eb494eadc3bb0c4660ad7e) của Unity Fan (CC0).
  Đã sửa: gỡ logo Khronos và 3D Commerce ở biển số, lốp, vô lăng; giảm lưới từ 164 xuống 96 nghìn tam giác; gộp theo vật liệu; bỏ vân hạt trên sơn; đổi kính, lốp; đổi cụm đèn vàng phía sau thành đèn lùi; thay mặt đồng hồ. Dựng lại bằng `node scripts/build-car.mjs`.
- **Sedan và SUV** (`public/cars/sedan.glb`, `public/cars/suv.glb`): lấy từ [Generic passenger car pack](https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) của [Comrade1280](https://sketchfab.com/comrade1280), giấy phép [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Xe chung chung, không mô phỏng hãng nào, không có logo.
  Bản GLB lấy từ kho công khai [Idle-Car-Empire](https://github.com/zazochannel-art/Idle-Car-Empire) (đã nén sẵn) vì Sketchfab bắt đăng nhập mới cho tải; tên tác giả và giấy phép ghi trong chính tệp đó và đã đối chiếu với trang Sketchfab ngày 2026-12-29.
  Đã sửa: tách riêng hai xe, đổi trục, sơn lại sedan từ vàng ô liu sang bạc, đổi kính, thay vô lăng, tách đèn phanh và đèn lùi, thêm mặt đồng hồ. Dựng lại bằng `node scripts/build-pack-cars.mjs`.

## Bầu trời, chất liệu, cây
Tất cả lấy từ [Poly Haven](https://polyhaven.com), giấy phép [CC0](https://polyhaven.com/license): không bắt buộc ghi công, vẫn ghi để biết nguồn. Tải lại bằng `node scripts/fetch-assets.mjs`.
| Bản gốc | Dùng để | Đã sửa |
| --- | --- | --- |
| [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky), Greg Zaal | Bầu trời, ánh sáng tán xạ, ảnh phản chiếu trên xe và mặt hồ | Xoay theo hướng nắng của game, giảm màu, thêm mù chân trời (`tools/look/sky.py`) |
| [Qwantani Sunset (Pure Sky)](https://polyhaven.com/a/qwantani_sunset_puresky), Greg Zaal, Jarod Guest | Bầu trời hoàng hôn | Xoay theo hướng nắng, nhuộm mù chân trời cam (`tools/look/sky.py`) |
| [Kloofendal Overcast (Pure Sky)](https://polyhaven.com/a/kloofendal_overcast_puresky), Greg Zaal | Bầu trời mưa phùn; cũng lớp mây này nhuộm tối làm trời đêm | Giảm màu, thêm mù; bản đêm tự tính quầng sáng thành phố |
| [Asphalt 04](https://polyhaven.com/a/asphalt_04), Jenelle van Heerden, Sergej Majboroda | Mặt nhựa đường, 4,04 m một ô như ngoài đời | Khử vùng sáng tối lớn, trộn hai góc để không lộ lặp |
| [Aerial Asphalt 01](https://polyhaven.com/a/aerial_asphalt_01), Rob Tuytel | Mảng loang lổ cỡ 30 m trên mặt đường | Chỉ lấy độ sáng |
| [Granite Tile 04](https://polyhaven.com/a/granite_tile_04), Amal Kumar | Vỉa hè lát gạch 40 x 40 cm | Khử màu nâu, đậm nhạt từng viên |
| [Leafy Grass](https://polyhaven.com/a/leafy_grass), Charlotte Baglioni | Thảm cỏ | Đổi màu |
| [Japanese Camphor Bark](https://polyhaven.com/a/japanese_camphor_bark), Charlotte Baglioni | Vỏ cây | Khử màu |

Nắp cống, hố thu nước, vết vá, vết dầu, vệt lốp, vết nứt do `tools/look/surfaces.py` tự vẽ. Khóm lá do `tools/look/leaves.py` tự vẽ từng chiếc, thân và dáng cây do `src/world/treeShapes.ts` dựng. Khóm cỏ, khóm hoa do `tools/look/plants.py` tự vẽ. Cột đèn, ghế đá do `src/world/streetProps.ts` tự dựng. Xe máy, xe đạp, xe đẩy, bàn ghế, chậu cây, rào, khán giả do `src/world/streetShapes.ts` tự dựng. Bên trong cửa hàng do `scripts/build-shops.mjs` tự vẽ. Mưa, giọt nước, cần gạt, quầng đèn tính trong shader.

## Âm thanh
Bản ghi của [BigSoundBank](https://bigsoundbank.com), tác giả Joseph Sardin, giấy phép [CC0 1.0](https://bigsoundbank.com/licenses.html) cho cả thư viện (đã đọc trang giấy phép ngày 31/12/2026). Đã lọc, cắt, trộn thành vòng lặp bằng `tools/audio/build.py`; tải lại bản gốc bằng `node scripts/fetch-sounds.mjs`.

| Số | Nội dung | Dùng cho |
|---|---|---|
| 3030 | Ngã tư trước ga Saint-Lazare, Paris | tiếng phố xa, chỉ giữ dải trầm |
| 3575 | Chim trong phố | chim ven hồ |
| 1068 | Khoảng 50 con chim sẻ | chim ven hồ |
| 3187 | Tiếng côn trùng | côn trùng ban đêm |
| 1470 | Côn trùng ban đêm | côn trùng ban đêm |
| 1290 | Mưa trên vũng nước | mưa |
| 1293 | Mưa trên nóc xe | mưa nghe từ trong xe |
| 0021 | 600 người vỗ tay | khán giả |
| 0236, 0237 | Thiếu niên hò reo, vỗ tay | khán giả |
| 2371 | Lốp rít | lốp rít |
| 0971 | Đóng cửa xe | va chạm |
| 1778 | Hai thanh thép rơi | va chạm |

Tự tổng hợp trong `tools/audio/build.py`, không lấy của ai: tiếng máy ba xe, sang số, ống xả nổ, gió, lốp lăn, lốp trên đường ướt, quệt tường, leo vỉa hè, đếm ngược. Nhạc menu tự soạn, cũng dựng bằng file này.

Ảnh màn hình tải `public/ui/ho-guom.webp` chụp trong chính game này.

## Phông chữ
[Barlow Semi Condensed](https://github.com/jpt/barlow), © 2017 The Barlow Project Authors, giấy phép SIL Open Font License 1.1, lấy qua gói `@fontsource/barlow-semi-condensed`.

Biển hiệu nhà phố (đã vẽ sẵn thành ảnh `kit_c.ktx2`, game không tải các phông này), đều theo SIL OFL 1.1: [Be Vietnam Pro](https://github.com/bettergui/BeVietnamPro) © 2021, [Lobster](https://github.com/impallari/The-Lobster-Font) © 2010, [Oswald](https://github.com/googlefonts/OswaldFont) © 2016, [Playfair Display](https://github.com/clauseggers/Playfair-Display) © 2017, các Project Authors tương ứng.

Bảng cửa, biển hiệu, lan can, bạt che do dự án tự vẽ bằng code. Tên cửa hiệu là hư cấu.

## Phần mềm
three.js (MIT), Rapier (Apache-2.0), meshoptimizer (MIT), glTF Transform (MIT), ktx2-encoder (MIT, chỉ dùng khi nén ảnh), Basis Universal transcoder trong `public/basis` (Apache-2.0).
