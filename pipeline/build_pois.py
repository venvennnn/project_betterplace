"""Build named map points from OpenStreetMap or a local OSM XML extract."""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path

import h3

from pipeline.regions import get_region

TAGS = {
    "amenity": ["cafe", "restaurant", "fast_food", "pharmacy", "clinic", "hospital", "doctors", "bus_station"],
    "shop": ["convenience"],
    "railway": ["station", "halt", "tram_stop"],
    "highway": ["bus_stop"],
    "leisure": ["park"],
}


def osm_name(tags):
    for key in ("name:en", "name"):
        value = tags.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def classify(tags):
    for key, values in TAGS.items():
        value = tags.get(key)
        if value in values:
            return {
                "railway": "rail_station",
                "shop": "convenience_store",
            }.get(key, "bus_stop" if value == "bus_station" else value)
    return None


def build_pois(region_id, osm_file=None):
    import osmnx as ox
    from shapely.geometry import box

    region = get_region(region_id)
    polygon = box(*region.bbox)
    features = (
        ox.features_from_xml(osm_file, polygon=polygon, tags=TAGS)
        if osm_file else ox.features_from_bbox(region.bbox, TAGS)
    )
    pois = []
    for (element, osm_id), row in features.iterrows():
        kind = classify(row)
        if kind is None or row.geometry is None or row.geometry.is_empty:
            continue
        point = row.geometry.representative_point()
        if not polygon.covers(point):
            continue
        pois.append({
            "id": f"osm:{element}/{osm_id}",
            "kind": kind,
            "name": osm_name(row),
            "lng": round(point.x, 6),
            "lat": round(point.y, 6),
            "h3": h3.latlng_to_cell(point.y, point.x, region.h3_res),
        })
    return {
        "meta": {"source": "OpenStreetMap", "built": datetime.now(timezone.utc).isoformat(timespec="seconds"), "bbox": region.bbox},
        "pois": sorted(pois, key=lambda poi: poi["id"]),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region", default="klang-valley")
    parser.add_argument("--osm-file", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    output = args.out or Path("public/data") / args.region / "pois.json"
    data = build_pois(args.region, args.osm_file)
    if not data["pois"]:
        raise RuntimeError("OpenStreetMap returned no points for the region")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
