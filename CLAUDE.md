# Hà Nội Racing: LUẬT DỰ ÁN

Game đua xe 3D chạy trên trình duyệt máy tính, bối cảnh Hà Nội thật, hình ảnh chân thực nhất có thể, đường sá đúng bản đồ ngoài đời.
Chỉ Claude Code làm. Kế hoạch ở `PLAN.md`, trạng thái ở `PROGRESS.md`: đọc cả hai trước khi bắt đầu.

## Cách làm việc
- Mỗi lần 1 giai đoạn, chia việc nhỏ. Mỗi việc: làm, test, chạy thử, xem lỗi console, đọc lại diff, commit, cập nhật `PROGRESS.md`.
- Hết giai đoạn thì gộp vào `main`, gắn tag `gdN-done`, tự đẩy `main` và các tag lên GitHub (`git push origin main --tags`), báo cáo rồi dừng, chờ người dùng duyệt.
- Repo GitHub là PUBLIC, ai cũng xem được. Commit bằng email ẩn danh của GitHub (đã đặt trong `git config` của dự án), không ghi email hay thông tin riêng của người dùng. Trước khi đẩy phải kiểm tra: không có mật khẩu, token, file rác, file trên 100 MB; dữ liệu gốc tải lại được thì để ngoài git. Không force push.
- Không báo "xong" khi chưa chạy thử. Sửa 2 lần vẫn lỗi thì dừng, nêu nguyên nhân và hướng xử lý.
- Trả lời bằng tiếng Việt, dễ hiểu.
- Dùng skill `threejs-game` và `free-3d-models` của mint-threejs khi phù hợp.

## Bản đồ
- Nguồn: OpenStreetMap, Overture Maps (nhà còn thiếu), Copernicus DEM GLO-30 (lọc độ cao nhà và cây). KHÔNG trích xuất hay vẽ lại từ Google Maps/Earth.
- Tính toán ở EPSG:32648, tỉ lệ 1:1, 1 unit = 1 m, gốc tại tâm Hồ Hoàn Kiếm (khoảng 21.0288, 105.8525).
- Đổi trục đúng sang three.js, không lật gương: x = Đông, y = cao, z = -Bắc (Bắc là -z).
- Script Python xử lý theo ô 250 x 250 m, xuất GLB nén. Lưu thêm GeoJSON trung gian không phụ thuộc engine để sau này dùng lại cho Unreal.
- Không bịa đường, tên phố, vị trí. Thiếu thì ghi `DATA_GAPS.md`.
- Ghi giấy phép vào `ATTRIBUTION.md` và màn hình Credits.

## Giới hạn máy (RAM 8 GB, GPU khoảng 6 GB VRAM)
- Mục tiêu 60 FPS ở 1080p Medium. Dưới 300 draw call, dưới 1,5 triệu tam giác trong khung hình. Tab game dưới 1,5 GB RAM.
- Dùng InstancedMesh, gộp mesh theo ô, LOD, stream ô gần xe và giải phóng ô xa. Không để rò bộ nhớ.
- Texture KTX2, mặc định 1K, 2K cho mặt đường và xe người chơi. Tổng tải lần đầu dưới 80 MB.
- Không chạy nhiều tiến trình nặng cùng lúc. Tắt dev server và trình duyệt test khi không dùng.

## Asset
- Ưu tiên CC0, ghi nguồn. Xe hư cấu, không dùng tên hay logo hãng thật.

## Lệnh
- `choi-game.bat` (bấm đúp): chạy bản build ở `http://127.0.0.1:4180`, tự dựng lại khi mã mới hơn `dist`. Phần chính ở `scripts/choi-game.mjs`.
- Bản trên mạng: `https://hoanglv1406-beep.github.io/HanoiRacingWeb/`, `.github/workflows/pages.yml` tự dựng lại mỗi khi `main` được đẩy lên. Trang nằm trong thư mục con nên đường dẫn trong mã phải qua `import.meta.env.BASE_URL`. `node scripts/web-test.mjs [địa chỉ]` (1 phút): mở bản đó trong Chrome, bắt file thiếu và lỗi console.
- `npm run dev`: chạy game để xem.
- `npm run typecheck`, `npm test`, `npm run build`.
- `npm run map`: dựng lại map từ dữ liệu gốc và kiểm tra (cần `.venv`, xem `scripts/map.mjs`). `node scripts/shots.mjs`: chụp ảnh và đo FPS GĐ1, cần `npm run build` trước. `node scripts/loop-shots.mjs`: chụp dọc tuyến đua ở tầm mắt 1,2 m.
- `node scripts/drive-test.mjs phim` (phím, 45 giây), `va` (va chạm, khói, 40 giây), `hinh` (chụp xe, 20 giây), `vong` (3 vòng hồ, mỗi vòng một xe, 3,5 phút): nghiệm thu xe trong Chrome, cần `npm run build` trước. Thêm `sedan` hoặc `suv` ở cuối để thử xe khác.
- `npm run races` (2 phút): 30 cuộc đua AI mô phỏng, 10 cho mỗi độ khó, không cần trình duyệt; tổng kết ở `artifacts/gd3/dua-tong-ket.json`. Chạy lại mỗi khi sửa `src/race/aiDriver.ts`, `racingLine.ts`, `race.ts` hoặc vật lý xe.
- `node scripts/race-test.mjs menu`, `dua [xe]`, `luat`, `doixe`, `ram`, `do` (nút Đo hiệu năng), `vaxe` (húc xe, 10 lần cùng cách xếp xe), `ai [xe] [tron]`, `ramai` (mỗi phần dưới 1,5 phút): nghiệm thu menu, tính giờ và kỷ lục, chống ăn gian, độ khựng, RAM, đua với AI; cần `npm run build` trước, chạy lần lượt. Địa chỉ `/?vao=tu-do` bỏ qua menu.
- `node scripts/fps-test.mjs 10 sport` (1 phút): FPS trung bình và 1% thấp khi chạy thường, drift, va chạm, tính giờ có bóng mờ, đua 6 xe bám sát. Cửa sổ test phải vừa màn hình (`scripts/browser.mjs`), to hơn thì 1% thấp sai.
- `node scripts/build-car.mjs`, `node scripts/build-pack-cars.mjs`: dựng lại mô hình xe thể thao; sedan và SUV.
- `node scripts/goc-chup.mjs <tên lượt> [low|medium|high] [góc]` (40 giây): chụp 8 góc cố định của GĐ4 vào `artifacts/gd4/<tên lượt>/`, in lượt vẽ và tam giác. Gọi đích danh `can` để chụp 4 góc cận bờ hồ, vỉa hè.
- `node scripts/nhanh.mjs <tên lượt> [low|medium|high] [khongdo] [khonglai] [tên=x,y,z,tx,ty,tz ...]` (1 phút, cần `npx vite build`): đo 20 giây với 6 xe rồi chụp 3 góc đang lái và các góc tự chọn vào `artifacts/gd4c/`.
- Sửa mặt tiền nhà: `.venv/Scripts/python tools/map/houses.py [gan]` rồi `node scripts/compress-map.mjs`; `gan` chỉ dựng các ô có nhà sát tuyến (30 giây), bản cuối phải dựng đủ (1,5 phút). Sửa sáu công trình: `tools/map/monuments.py` rồi `node scripts/compress-map.mjs congtrinh` (20 giây). Bộ dựng chi tiết: `tools/map/kit.py`, shader: `src/world/houses.ts`.
- `node scripts/fps-race.mjs [số lượt] [low|medium|high]`: FPS và 1% thấp khi 6 xe thể thao bám sát, kèm trang trống để biết máy có đang nhiễu. `node scripts/gpu-cost.mjs [mức]`: mỗi thành phần tốn bao nhiêu ms GPU. Không chạy cùng việc khác.
- Dựng lại ảnh chất liệu (chỉ khi sửa hình): `node scripts/fetch-assets.mjs`, các file `tools/look/*.py` bằng `.venv` (`sky.py`, `surfaces.py`, `leaves.py`, rồi `plants.py`), cuối cùng `node scripts/build-textures.mjs [tên]`. Bảng cửa nhà: `tools/look/facades.py`; biển hiệu, lan can: `node scripts/build-signs.mjs`. Vị trí cây, đèn, ghế, bó vỉa: `tools/map/dress.py` (1 phút, đã nằm trong `npm run map`).
- `/?hinh=low|medium|high` ép mức đồ họa, `/?troi=trua|hoanghon|dem|mua` ép kiểu trời.
- Bốn kiểu trời: số đo ánh sáng ở `src/view/weather.ts` (`LOOKS`), ảnh trời `tools/look/sky.py [trua|hoanghon|dem|mua]`, đèn đêm `src/world/lamps.ts` và `ambient.ts`, mưa `src/view/rain.ts`. Chất liệu mới muốn ăn đèn đêm phải có trong cảnh trước `lightScene` của `main.ts`.
- `node scripts/sky-test.mjs` (1 phút): đổi trời 12 lần không rò, tải khi chọn, kỷ lục khô và ướt riêng. `nhanh.mjs` nhận thêm `troi:dem`, `trongxe`, `vaodua`.
- Đua AI đường ướt: `RACES=easy:1:uot,normal:2:uot,hard:3:uot npx vitest run tests/races.test.ts`.
- Bày lại đồ vỉa hè, khán giả: `tools/map/street.py` (15 giây, cần `houses.py` đã chạy). Chỉ dựng lại đá và cỏ đảo Tháp Rùa: `tools/map/dress.py dao`. Vẽ lại bên trong cửa hàng: `node scripts/build-shops.mjs` rồi `node scripts/build-textures.mjs shop_c`.
- Âm thanh: `node scripts/fetch-sounds.mjs` (tải bản gốc CC0, một lần), `.venv/Scripts/python tools/audio/build.py [may|nen|duong|va|nhac]` (1,5 phút nếu dựng hết), `tools/audio/check.py` (đo chỗ nối, độ to), `node scripts/sound-test.mjs` (30 giây, đo bàn trộn). Bàn trộn: `src/audio/mixer.ts`. Trang nghe thử: `/nghe-thu.html`. Claude không nghe được: đổi tiếng nào phải nhờ người dùng nghe lại.
- Khung hình khựng: `node scripts/khung.mjs [lượt]` chia khung lỡ nhịp cho game, dọn bộ nhớ, trình duyệt, máy; `node scripts/khung-cpu.mjs [lượt] [mức] [ca4] [nong] [cham:2]` đo kèm tốc độ CPU của máy; `node scripts/luot-ve.mjs medium|high [trời]` tìm chỗ nhiều lượt vẽ nhất trên trọn vòng.
- `node scripts/choi-lau.mjs [phút] [mức]`: chơi tự động liên tục (mặc định 20 phút), đổi 3 xe, 4 kiểu trời, 3 chế độ, theo dõi RAM và lỗi. Khi đo FPS đừng dùng máy: cửa sổ thử không ở phía trước thì Windows đẩy sang nhân tiết kiệm điện, 1% thấp tụt còn 27 đến 70. `keepFront` trong `scripts/browser.mjs` đưa cửa sổ lên trước và ghi tỉ lệ; số đo chỉ đáng tin khi ghi 100%.
- `node scripts/ram-tung-viec.mjs troi|xe|dua|lai|yen|va [số đợt]`: lặp từng việc, đo RAM riêng từng tiến trình Chrome để tìm chỗ rò.
- `node scripts/gd5-giao-dien.mjs lan-dau|loi|co-chu` (mỗi phần dưới 1 phút, cần `npx vite build`): lần chơi đầu, học lái, đổi phím, báo lỗi, cỡ chữ. `scripts/browser.mjs` bỏ qua lần chơi đầu trừ khi `first: true`.
- `node scripts/gd5-hinh.mjs <thư mục> den ai bac can` (1 phút, cần `npx vite build`): chụp đèn hậu, đêm ở đầu bắc hồ, cần gạt. Thêm đèn đường ở chỗ tối trên tuyến đua: `tools/map/lamps.py`.
- `node scripts/street-test.mjs` (45 giây): húc đồ vỉa hè, về chỗ cũ, rào khán giả. `node scripts/cpu-cost.mjs [mức] [mét]`: mỗi thành phần tốn bao nhiêu ms CPU.
- `npm run smoke -- chrome nvidia`: mở cửa sổ test, in tên GPU, FPS, lỗi console, chụp ảnh vào `artifacts/`, rồi tự tắt. Bỏ `nvidia` để kiểm tra GPU mặc định của trình duyệt. Thay `chrome` bằng `edge` để thử Edge.
- Số đo FPS chỉ có giá trị khi kết quả ghi `"vendor": "nvidia"`.
