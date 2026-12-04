from __future__ import annotations

import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

from pipeline.regions import get_region

ALLOWED_POI_KINDS = (
    "hospital",
    "clinic",
    "doctors",
    "pharmacy",
    "school",
    "park",
    "bench",
    "toilet",
    "bus_stop",
    "rail_station",
)


def haversine_m(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
    """Great-circle distance in metres between two WGS84 points."""
    r = 6371000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dl / 2.0) ** 2
    )
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _clean_str(val: Any) -> Optional[str]:
    if val is None:
        return None
    if isinstance(val, float) and math.isnan(val):
        return None
    if isinstance(val, (list, tuple)):
        for item in val:
            s = _clean_str(item)
            if s is not None:
                return s
        return None
    s = str(val).strip()
    if not s or s.lower() == "nan" or s.lower() == "none":
        return None
    return s


def _parse_float(val: Any) -> Optional[float]:
    s = _clean_str(val)
    if s is None:
        return None
    # Handle OSM tags like "1.5 m" or "5%"
    cleaned = s.replace("m", "").replace("%", "").strip()
    try:
        num = float(cleaned)
        return None if math.isnan(num) or not math.isfinite(num) else num
    except ValueError:
        return None


def _parse_lit(val: Any) -> Optional[bool]:
    s = _clean_str(val)
    if s is None:
        return None
    low = s.lower()
    if low in ("yes", "true", "1", "24/7"):
        return True
    if low in ("no", "false", "0"):
        return False
    return None


def _nearest_node_idx(
    lng: float, lat: float, nodes: List[List[float]]
) -> Optional[int]:
    if not nodes:
        return None
    best_idx = 0
    best_dist = float("inf")
    for idx, (nlng, nlat) in enumerate(nodes):
        d = (nlng - lng) ** 2 + (nlat - lat) ** 2
        if d < best_dist:
            best_dist = d
            best_idx = idx
    return best_idx


def build_graph_from_raw(
    region_id: str,
    raw_nodes: List[Dict[str, Any]],
    raw_edges: List[Dict[str, Any]],
    raw_pois: List[Dict[str, Any]],
    dem_sampler: Optional[Callable[[float, float], Optional[float]]] = None,
    built_iso: Optional[str] = None,
) -> Dict[str, Any]:
    """Build deterministic PedestrianGraph JSON from raw node, edge, and POI dictionaries."""
    built = built_iso or datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    has_grade = dem_sampler is not None

    osm_id_to_idx: Dict[Any, int] = {}
    nodes: List[List[float]] = []

    for n in raw_nodes:
        osm_id = n["id"]
        lng = float(n["lng"])
        lat = float(n["lat"])
        if osm_id not in osm_id_to_idx:
            osm_id_to_idx[osm_id] = len(nodes)
            nodes.append([round(lng, 6), round(lat, 6)])

    edges: List[Dict[str, Any]] = []
    pair_counts: Dict[Tuple[int, int], int] = {}

    for e in raw_edges:
        u_raw = e["u"]
        v_raw = e["v"]
        if u_raw not in osm_id_to_idx or v_raw not in osm_id_to_idx:
            continue
        u = osm_id_to_idx[u_raw]
        v = osm_id_to_idx[v_raw]
        k = pair_counts.get((u, v), 0)
        pair_counts[(u, v)] = k + 1

        geom_raw = e.get("geometry")
        if geom_raw and len(geom_raw) >= 2:
            geometry = [[round(float(p[0]), 6), round(float(p[1]), 6)] for p in geom_raw]
        else:
            geometry = [nodes[u], nodes[v]]

        raw_len = e.get("len")
        if raw_len is not None and not (isinstance(raw_len, float) and math.isnan(raw_len)):
            length_m = max(0.0, float(raw_len))
        else:
            length_m = haversine_m(
                geometry[0][0], geometry[0][1], geometry[-1][0], geometry[-1][1]
            )

        highway = _clean_str(e.get("highway"))
        steps = bool(e.get("steps")) or (highway == "steps")

        grade: Optional[float] = None
        if dem_sampler is not None and length_m > 0.5:
            elev_u = dem_sampler(nodes[u][0], nodes[u][1])
            elev_v = dem_sampler(nodes[v][0], nodes[v][1])
            if elev_u is not None and elev_v is not None:
                grade = round(abs(elev_v - elev_u) / length_m * 100.0, 2)

        edges.append(
            {
                "id": f"{u}_{v}_{k}",
                "u": u,
                "v": v,
                "len": round(length_m, 2),
                "highway": highway,
                "surface": _clean_str(e.get("surface")),
                "steps": steps,
                "incline": _parse_float(e.get("incline")),
                "width": _parse_float(e.get("width")),
                "kerb": _clean_str(e.get("kerb")),
                "wheelchair": _clean_str(e.get("wheelchair")),
                "lit": _parse_lit(e.get("lit")),
                "grade": grade,
                "geometry": geometry,
            }
        )

    pois: List[Dict[str, Any]] = []
    for p in raw_pois:
        kind = p.get("kind")
        if kind not in ALLOWED_POI_KINDS:
            continue
        node_idx = _nearest_node_idx(float(p["lng"]), float(p["lat"]), nodes)
        if node_idx is None:
            continue
        pois.append(
            {
                "id": str(p["id"]),
                "kind": kind,
                "name": _clean_str(p.get("name")),
                "node": node_idx,
            }
        )

    return {
        "meta": {
            "region": region_id,
            "source": "OpenStreetMap via osmnx",
            "built": built,
            "hasPopulation": False,
            "hasPop65": False,
            "hasGrade": has_grade,
        },
        "nodes": nodes,
        "edges": edges,
        "pois": pois,
    }


def _classify_osm_poi(row: Any) -> Optional[str]:
    amenity = _clean_str(row.get("amenity"))
    leisure = _clean_str(row.get("leisure"))
    railway = _clean_str(row.get("railway"))
    highway = _clean_str(row.get("highway"))
    public_transport = _clean_str(row.get("public_transport"))

    if amenity in ("hospital", "clinic", "doctors", "pharmacy", "school", "bench"):
        return amenity
    if amenity == "toilets":
        return "toilet"
    if amenity == "bus_station" or highway == "bus_stop" or public_transport == "platform":
        return "bus_stop"
    if railway in ("station", "halt", "tram_stop"):
        return "rail_station"
    if leisure == "park":
        return "park"
    return None


def _build_dem_sampler(dem_path: Optional[Path]) -> Optional[Callable[[float, float], Optional[float]]]:
    if dem_path is None:
        return None
    import rasterio

    dataset = rasterio.open(dem_path)

    def sampler(lng: float, lat: float) -> Optional[float]:
        for val in dataset.sample([(lng, lat)]):
            v = float(val[0])
            if dataset.nodata is not None and v == dataset.nodata:
                return None
            if math.isnan(v) or not math.isfinite(v):
                return None
            return v
        return None

    return sampler


def fetch_and_build_graph(
    region_id: str, dem_path: Optional[Path] = None
) -> Dict[str, Any]:
    import osmnx as ox

    region = get_region(region_id)
    min_lng, min_lat, max_lng, max_lat = region.bbox

    # osmnx v2 uses bbox=(left, bottom, right, top)
    graph = ox.graph_from_bbox(
        bbox=(min_lng, min_lat, max_lng, max_lat),
        network_type="walk",
        simplify=True,
    )

    raw_nodes: List[Dict[str, Any]] = []
    for nid, data in graph.nodes(data=True):
        raw_nodes.append({"id": nid, "lng": data["x"], "lat": data["y"]})

    raw_edges: List[Dict[str, Any]] = []
    for u, v, _k, data in graph.edges(keys=True, data=True):
        geom = None
        if "geometry" in data and data["geometry"] is not None:
            geom = [[pt[0], pt[1]] for pt in data["geometry"].coords]
        raw_edges.append(
            {
                "u": u,
                "v": v,
                "len": data.get("length"),
                "highway": data.get("highway"),
                "surface": data.get("surface"),
                "steps": data.get("highway") == "steps",
                "incline": data.get("incline"),
                "width": data.get("width"),
                "kerb": data.get("kerb"),
                "wheelchair": data.get("wheelchair"),
                "lit": data.get("lit"),
                "geometry": geom,
            }
        )

    tags = {
        "amenity": [
            "hospital",
            "clinic",
            "doctors",
            "pharmacy",
            "school",
            "bench",
            "toilets",
            "bus_station",
        ],
        "leisure": ["park"],
        "highway": ["bus_stop"],
        "railway": ["station", "halt", "tram_stop"],
    }
    raw_pois: List[Dict[str, Any]] = []
    try:
        gdf = ox.features_from_bbox(bbox=(min_lng, min_lat, max_lng, max_lat), tags=tags)
        for idx, row in gdf.iterrows():
            kind = _classify_osm_poi(row)
            if kind is None:
                continue
            geom = row.geometry
            if geom is None or geom.is_empty:
                continue
            pt = geom.centroid
            osm_type, osm_id = idx if isinstance(idx, tuple) else ("node", idx)
            raw_pois.append(
                {
                    "id": f"osm:{osm_type}/{osm_id}",
                    "kind": kind,
                    "name": row.get("name"),
                    "lng": pt.x,
                    "lat": pt.y,
                }
            )
    except Exception:
        # If no POIs are returned in a sub-bbox, keep pois empty rather than guessing
        pass

    dem_sampler = _build_dem_sampler(dem_path)
    return build_graph_from_raw(
        region_id=region.id,
        raw_nodes=raw_nodes,
        raw_edges=raw_edges,
        raw_pois=raw_pois,
        dem_sampler=dem_sampler,
    )


def main(argv: Optional[Iterable[str]] = None) -> None:
    parser = argparse.ArgumentParser(description="Build pedestrian graph.json from OpenStreetMap.")
    parser.add_argument("--region", default="klang-valley", help="Region ID from pipeline/regions.py")
    parser.add_argument("--dem", type=Path, default=None, help="Optional DEM GeoTIFF path for edge grade")
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output JSON path (defaults to public/data/<region>/graph.json)",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)

    out_path = args.out or (Path("public") / "data" / args.region / "graph.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = fetch_and_build_graph(args.region, dem_path=args.dem)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote {out_path} ({len(payload['nodes'])} nodes, {len(payload['edges'])} edges, {len(payload['pois'])} pois)")


if __name__ == "__main__":
    main()
