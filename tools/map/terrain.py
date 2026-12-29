"""Cao độ mặt đất từ Copernicus GLO-30.

GLO-30 là mô hình BỀ MẶT: ô 30 m giữa phố chứa cả mái nhà và tán cây; ở phố cổ không ô nào chạm mặt đất.
Vì vậy chỉ giữ các ô thoáng (gần như không có nhà), lấy phân vị thấp trong cửa sổ rộng rồi làm mượt.
Kết quả đúng ở mức xu hướng chung, không có chi tiết nhỏ (xem DATA_GAPS.md).
"""
from __future__ import annotations

import numpy as np
import rasterio
from scipy.ndimage import gaussian_filter, map_coordinates
import shapely

from common import RAW, to_lonlat

CELL = 30.0
EXTENT = 1200.0
WINDOW = 21  # ô, khoảng 630 m
OPEN_COVER = 0.05  # ô có nhà che dưới 5% mới tính là thoáng
MAX_ABOVE, MAX_BELOW = 3.0, 1.5  # nội thành gần như phẳng; vượt ngưỡng này là nhiễu nhà/cây hoặc bãi sông
BANK = 1.2  # mặt đất quanh hồ cao hơn mặt nước (ước lượng)


class Terrain:
    def __init__(self, lake, river, buildings):
        axis = np.arange(-EXTENT, EXTENT + CELL, CELL)
        self.e, self.n = np.meshgrid(axis, axis)
        with rasterio.open(RAW / "dem.tif") as src:
            data, transform = src.read(1).astype(float), src.transform
        lon, lat = to_lonlat(self.e, self.n)
        col, row = (lon - transform.c) / transform.a - 0.5, (lat - transform.f) / transform.e - 0.5
        self.surface = map_coordinates(data, [row, col], order=1, mode="nearest")
        wet = shapely.contains_xy(lake.buffer(-10), self.e, self.n)
        self.lake_level = float(np.median(self.surface[wet]))
        in_river = shapely.contains_xy(river, self.e, self.n) if not river.is_empty else np.zeros_like(wet)
        half = CELL / 2
        cells = shapely.box(self.e.ravel() - half, self.n.ravel() - half, self.e.ravel() + half, self.n.ravel() + half)
        cover = shapely.area(shapely.intersection(buildings, cells)).reshape(self.e.shape) / CELL**2
        inside = shapely.contains_xy(shapely.box(*buildings.bounds), self.e, self.n)
        land = np.where(inside & ~wet & ~in_river & (cover < OPEN_COVER), self.surface, np.nan)
        base = self.lake_level + BANK
        pad = WINDOW // 2
        windows = np.lib.stride_tricks.sliding_window_view(np.pad(land, pad, constant_values=np.nan), (WINDOW, WINDOW))
        flat = windows.reshape(*land.shape, -1)
        enough = np.isfinite(flat).sum(axis=-1) >= 8
        ground = np.full(land.shape, base)
        ground[enough] = np.nanpercentile(flat[enough], 15, axis=-1)
        ground = np.clip(ground, base - MAX_BELOW, base + MAX_ABOVE)
        self.ground = gaussian_filter(ground, 4.0, mode="nearest")
        near = np.exp(-(np.maximum(shapely.distance(lake, shapely.points(self.e, self.n)), 0) / 90.0) ** 2)
        self.ground = self.ground * (1 - near) + (self.lake_level + BANK) * near
        self.base = self.lake_level + BANK  # cao độ thật ứng với y = 0 trong game

    def _sample(self, grid, e, n, order):
        return map_coordinates(grid, [(np.asarray(n) + EXTENT) / CELL, (np.asarray(e) + EXTENT) / CELL], order=order, mode="nearest")

    def height(self, e, n):
        """Cao độ mặt đường trong game (m), hàm trơn nên không có bậc."""
        return self._sample(self.ground, e, n, 3) - self.base

    def building_height(self, e, n):
        """Chiều cao vật thể trên mặt đất theo DSM, trung bình cỡ 30 m."""
        return self._sample(self.surface, e, n, 1) - self._sample(self.ground, e, n, 1)

    @property
    def water_level(self) -> float:
        return self.lake_level - self.base
