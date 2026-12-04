from dataclasses import dataclass
from typing import Tuple


@dataclass(frozen=True)
class RegionConfig:
    id: str
    name: str
    bbox: Tuple[float, float, float, float]  # (minLng, minLat, maxLng, maxLat)
    centre: Tuple[float, float]              # (lng, lat)
    zoom: int
    h3_res: int = 8


REGIONS = {
    "klang-valley": RegionConfig(
        id="klang-valley",
        name="Klang Valley",
        bbox=(101.45, 2.85, 101.85, 3.30),
        centre=(101.69, 3.14),
        zoom=12,
        h3_res=8,
    )
}


def get_region(region_id: str) -> RegionConfig:
    if region_id not in REGIONS:
        raise ValueError(f"Unknown region '{region_id}'. Available: {list(REGIONS.keys())}")
    return REGIONS[region_id]
