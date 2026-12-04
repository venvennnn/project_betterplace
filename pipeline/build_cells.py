from __future__ import annotations

import argparse
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

import h3
import requests

from pipeline.build_graph import haversine_m
from pipeline.regions import get_region

ALL_FEATURE_KEYS = (
    "population",
    "pop65",
    "clinics_800m",
    "schools_800m",
    "parks_800m",
    "shops_800m",
    "rail_dist_m",
    "bus_dist_m",
    "air_temp_c",
    "pm25",
    "flood_proxy",
    "rent",
    "greenery",
    "surface_heat",
    "footfall",
    "known_surface_pct",
)


def cells_covering_bbox(
    bbox: Tuple[float, float, float, float], res: int = 8
) -> List[str]:
    """Return sorted list of H3 cell IDs covering the [minLng, minLat, maxLng, maxLat] bbox."""
    min_lng, min_lat, max_lng, max_lat = bbox
    # h3.LatLngPoly takes (lat, lng) pairs
    poly = h3.LatLngPoly(
        [
            (min_lat, min_lng),
            (min_lat, max_lng),
            (max_lat, max_lng),
            (max_lat, min_lng),
        ]
    )
    cells = set(h3.polygon_to_cells(poly, res))
    # Include cell centres on boundary corners to guarantee small bboxes return cells
    for lat in (min_lat, max_lat, (min_lat + max_lat) / 2.0):
        for lng in (min_lng, max_lng, (min_lng + max_lng) / 2.0):
            cells.add(h3.latlng_to_cell(lat, lng, res))
    return sorted(cells)


def _safe_non_neg_int(val: int) -> int:
    return max(0, int(val))


def _safe_non_neg_float(val: Optional[float]) -> Optional[float]:
    if val is None:
        return None
    if math.isnan(val) or not math.isfinite(val):
        return None
    return max(0.0, float(val))


def build_cells_from_raw(
    region_id: str,
    cell_ids: List[str],
    amenities: List[Dict[str, Any]],
    shops: List[Dict[str, Any]],
    graph_edges: Optional[List[Dict[str, Any]]] = None,
    population_by_cell: Optional[Dict[str, Optional[float]]] = None,
    pop65_by_cell: Optional[Dict[str, Optional[float]]] = None,
    meteo_by_cell: Optional[Dict[str, Dict[str, Optional[float]]]] = None,
    flood_by_cell: Optional[Dict[str, Optional[float]]] = None,
    built_iso: Optional[str] = None,
    has_worldpop: bool = False,
    has_worldpop65: bool = False,
    has_dem: bool = False,
    has_meteo: bool = False,
) -> Dict[str, Any]:
    """Build deterministic RegionCells JSON from real fixture or fetched inputs."""
    built = built_iso or datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    built_date = built[:10]

    # Map graph edges to H3 cells by edge midpoint for known_surface_pct
    edge_counts_by_cell: Dict[str, Tuple[int, int]] = {}
    if graph_edges:
        for e in graph_edges:
            geom = e.get("geometry") or []
            if not geom:
                continue
            mid = geom[len(geom) // 2]
            c_id = h3.latlng_to_cell(float(mid[1]), float(mid[0]), 8)
            total, known = edge_counts_by_cell.get(c_id, (0, 0))
            has_surf = e.get("surface") is not None
            edge_counts_by_cell[c_id] = (total + 1, known + (1 if has_surf else 0))

    rail_points = [
        (float(a["lng"]), float(a["lat"]))
        for a in amenities
        if a.get("kind") == "rail_station"
    ]
    bus_points = [
        (float(a["lng"]), float(a["lat"]))
        for a in amenities
        if a.get("kind") == "bus_stop"
    ]

    cells_out: List[Dict[str, Any]] = []
    for cid in cell_ids:
        lat, lng = h3.cell_to_latlng(cid)
        centre = [round(lng, 6), round(lat, 6)]

        clinics_cnt = 0
        schools_cnt = 0
        parks_cnt = 0
        for a in amenities:
            d = haversine_m(lng, lat, float(a["lng"]), float(a["lat"]))
            if d <= 800.0:
                kind = a.get("kind")
                if kind in ("clinic", "hospital", "doctors"):
                    clinics_cnt += 1
                elif kind == "school":
                    schools_cnt += 1
                elif kind == "park":
                    parks_cnt += 1

        shop_counts: Dict[str, int] = {}
        for s in shops:
            d = haversine_m(lng, lat, float(s["lng"]), float(s["lat"]))
            if d <= 800.0:
                skind = str(s.get("kind") or "").strip()
                if skind:
                    shop_counts[skind] = shop_counts.get(skind, 0) + 1

        rail_dist: Optional[float] = None
        if rail_points:
            rail_dist = round(
                min(haversine_m(lng, lat, px, py) for px, py in rail_points), 1
            )

        bus_dist: Optional[float] = None
        if bus_points:
            bus_dist = round(
                min(haversine_m(lng, lat, px, py) for px, py in bus_points), 1
            )

        pop_val = (
            _safe_non_neg_float(population_by_cell.get(cid))
            if population_by_cell and cid in population_by_cell
            else None
        )
        pop65_val = (
            _safe_non_neg_float(pop65_by_cell.get(cid))
            if pop65_by_cell and cid in pop65_by_cell
            else None
        )

        meteo = (meteo_by_cell or {}).get(cid, {})
        air_temp = meteo.get("air_temp_c")
        if air_temp is not None and (math.isnan(air_temp) or not math.isfinite(air_temp)):
            air_temp = None
        pm25 = _safe_non_neg_float(meteo.get("pm25"))

        flood_val = (
            _safe_non_neg_float(flood_by_cell.get(cid))
            if flood_by_cell and cid in flood_by_cell
            else None
        )

        edge_total, edge_known = edge_counts_by_cell.get(cid, (0, 0))
        known_surface_pct: Optional[float] = (
            round((edge_known / edge_total) * 100.0, 1) if edge_total > 0 else None
        )

        cells_out.append(
            {
                "h3": cid,
                "centre": centre,
                "features": {
                    "population": pop_val,
                    "pop65": pop65_val,
                    "clinics_800m": _safe_non_neg_int(clinics_cnt),
                    "schools_800m": _safe_non_neg_int(schools_cnt),
                    "parks_800m": _safe_non_neg_int(parks_cnt),
                    "shops_800m": shop_counts,
                    "rail_dist_m": rail_dist,
                    "bus_dist_m": bus_dist,
                    "air_temp_c": air_temp,
                    "pm25": pm25,
                    "flood_proxy": flood_val,
                    "rent": None,
                    "greenery": None,
                    "surface_heat": None,
                    "footfall": None,
                    "known_surface_pct": known_surface_pct,
                },
            }
        )

    sources: Dict[str, Dict[str, Any]] = {
        "population": {
            "source": "WorldPop GeoTIFF" if has_worldpop else "Data unavailable (pass --worldpop)",
            "grain": "100m raster -> H3 cell" if has_worldpop else "unavailable",
            "date": built_date,
            "estimated": False,
        },
        "pop65": {
            "source": "WorldPop 65+ GeoTIFF" if has_worldpop65 else "Data unavailable (pass --worldpop65)",
            "grain": "100m raster -> H3 cell" if has_worldpop65 else "unavailable",
            "date": built_date,
            "estimated": False,
        },
        "clinics_800m": {
            "source": "OpenStreetMap",
            "grain": "point -> cell",
            "date": built_date,
            "estimated": False,
        },
        "schools_800m": {
            "source": "OpenStreetMap",
            "grain": "point -> cell",
            "date": built_date,
            "estimated": False,
        },
        "parks_800m": {
            "source": "OpenStreetMap",
            "grain": "point -> cell",
            "date": built_date,
            "estimated": False,
        },
        "shops_800m": {
            "source": "OpenStreetMap",
            "grain": "point -> cell",
            "date": built_date,
            "estimated": False,
        },
        "rail_dist_m": {
            "source": "OpenStreetMap",
            "grain": "point -> cell",
            "date": built_date,
            "estimated": False,
        },
        "bus_dist_m": {
            "source": "OpenStreetMap",
            "grain": "point -> cell",
            "date": built_date,
            "estimated": False,
        },
        "air_temp_c": {
            "source": "Open-Meteo ERA5-Land" if has_meteo else "Data unavailable",
            "grain": "~9 km grid",
            "date": built_date,
            "estimated": False,
        },
        "pm25": {
            "source": "Open-Meteo CAMS" if has_meteo else "Data unavailable",
            "grain": "~10 km grid",
            "date": built_date,
            "estimated": False,
        },
        "flood_proxy": {
            "source": "DEM elevation & OSM water" if has_dem else "Data unavailable (pass --dem)",
            "grain": "derived from elevation and water, not an official flood map",
            "date": built_date,
            "estimated": True,
        },
        "rent": {
            "source": "Data unavailable",
            "grain": "unavailable",
            "date": built_date,
            "estimated": False,
        },
        "greenery": {
            "source": "Data unavailable",
            "grain": "unavailable",
            "date": built_date,
            "estimated": False,
        },
        "surface_heat": {
            "source": "Data unavailable",
            "grain": "unavailable",
            "date": built_date,
            "estimated": False,
        },
        "footfall": {
            "source": "Data unavailable",
            "grain": "unavailable",
            "date": built_date,
            "estimated": False,
        },
        "known_surface_pct": {
            "source": "OpenStreetMap",
            "grain": "edge -> cell",
            "date": built_date,
            "estimated": False,
        },
    }

    return {
        "meta": {
            "region": region_id,
            "built": built,
            "h3Res": 8,
            "sources": sources,
        },
        "cells": cells_out,
    }


def _aggregate_worldpop(
    raster_path: Optional[Path], cell_ids: List[str]
) -> Optional[Dict[str, Optional[float]]]:
    if raster_path is None:
        return None
    import numpy as np
    import rasterio
    from rasterio.mask import mask
    from shapely.geometry import Polygon

    out: Dict[str, Optional[float]] = {}
    with rasterio.open(raster_path) as src:
        for cid in cell_ids:
            boundary = h3.cell_to_boundary(cid)
            poly = Polygon([(lng, lat) for lat, lng in boundary])
            try:
                arr, _ = mask(src, [poly], crop=True, filled=False)
                data = arr[0]
                valid = data.compressed() if hasattr(data, "compressed") else data.ravel()
                if src.nodata is not None:
                    valid = valid[valid != src.nodata]
                valid = valid[np.isfinite(valid) & (valid >= 0)]
                out[cid] = round(float(valid.sum()), 1) if valid.size > 0 else None
            except Exception:
                out[cid] = None
    return out


def _fetch_open_meteo(
    cell_ids: List[str],
) -> Tuple[Dict[str, Dict[str, Optional[float]]], bool]:
    # Group cells onto a ~0.08 deg grid (~9 km) to respect Open-Meteo grid & rate limits
    grid_cache: Dict[Tuple[float, float], Dict[str, Optional[float]]] = {}
    out: Dict[str, Dict[str, Optional[float]]] = {}
    any_ok = False

    end_date = (datetime.now(timezone.utc) - timedelta(days=5)).strftime("%Y-%m-%d")
    start_date = (datetime.now(timezone.utc) - timedelta(days=12)).strftime("%Y-%m-%d")

    for cid in cell_ids:
        lat, lng = h3.cell_to_latlng(cid)
        key = (round(lat / 0.08) * 0.08, round(lng / 0.08) * 0.08)
        if key not in grid_cache:
            temp_val: Optional[float] = None
            pm25_val: Optional[float] = None
            try:
                r1 = requests.get(
                    "https://archive-api.open-meteo.com/v1/archive",
                    params={
                        "latitude": round(key[0], 4),
                        "longitude": round(key[1], 4),
                        "start_date": start_date,
                        "end_date": end_date,
                        "daily": "temperature_2m_mean",
                        "models": "era5_land",
                    },
                    timeout=10,
                )
                if r1.ok:
                    vals = [
                        v
                        for v in (r1.json().get("daily", {}).get("temperature_2m_mean") or [])
                        if isinstance(v, (int, float))
                    ]
                    if vals:
                        temp_val = round(sum(vals) / len(vals), 2)
                        any_ok = True
            except Exception:
                pass

            try:
                r2 = requests.get(
                    "https://air-quality-api.open-meteo.com/v1/air-quality",
                    params={
                        "latitude": round(key[0], 4),
                        "longitude": round(key[1], 4),
                        "current": "pm2_5",
                    },
                    timeout=10,
                )
                if r2.ok:
                    pm = r2.json().get("current", {}).get("pm2_5")
                    if isinstance(pm, (int, float)) and pm >= 0:
                        pm25_val = round(float(pm), 2)
                        any_ok = True
            except Exception:
                pass

            grid_cache[key] = {"air_temp_c": temp_val, "pm25": pm25_val}
        out[cid] = grid_cache[key]

    return out, any_ok


def fetch_and_build_cells(
    region_id: str,
    graph_path: Optional[Path] = None,
    worldpop_path: Optional[Path] = None,
    worldpop65_path: Optional[Path] = None,
    dem_path: Optional[Path] = None,
    skip_meteo: bool = False,
) -> Dict[str, Any]:
    import osmnx as ox

    region = get_region(region_id)
    min_lng, min_lat, max_lng, max_lat = region.bbox
    cell_ids = cells_covering_bbox(region.bbox, region.h3_res)

    amenities: List[Dict[str, Any]] = []
    graph_edges: Optional[List[Dict[str, Any]]] = None

    if graph_path and graph_path.exists():
        g = json.loads(graph_path.read_text(encoding="utf-8"))
        nodes = g.get("nodes", [])
        graph_edges = g.get("edges", [])
        for p in g.get("pois", []):
            node_idx = p.get("node")
            if isinstance(node_idx, int) and 0 <= node_idx < len(nodes):
                lng, lat = nodes[node_idx]
                amenities.append({"kind": p["kind"], "lng": lng, "lat": lat})
    else:
        tags = {
            "amenity": ["hospital", "clinic", "doctors", "school", "bus_station"],
            "leisure": ["park"],
            "highway": ["bus_stop"],
            "railway": ["station", "halt", "tram_stop"],
        }
        try:
            gdf = ox.features_from_bbox(bbox=(min_lng, min_lat, max_lng, max_lat), tags=tags)
            for _idx, row in gdf.iterrows():
                geom = row.geometry
                if geom is None or geom.is_empty:
                    continue
                pt = geom.centroid
                kind = None
                if row.get("amenity") in ("hospital", "clinic", "doctors", "school"):
                    kind = row.get("amenity")
                elif row.get("leisure") == "park":
                    kind = "park"
                elif row.get("highway") == "bus_stop" or row.get("amenity") == "bus_station":
                    kind = "bus_stop"
                elif row.get("railway") in ("station", "halt", "tram_stop"):
                    kind = "rail_station"
                if kind:
                    amenities.append({"kind": kind, "lng": pt.x, "lat": pt.y})
        except Exception:
            pass

    shops: List[Dict[str, Any]] = []
    try:
        shop_gdf = ox.features_from_bbox(
            bbox=(min_lng, min_lat, max_lng, max_lat),
            tags={"shop": True, "amenity": ["cafe", "restaurant", "fast_food", "pharmacy"]},
        )
        for _idx, row in shop_gdf.iterrows():
            geom = row.geometry
            if geom is None or geom.is_empty:
                continue
            pt = geom.centroid
            skind = row.get("shop")
            if not isinstance(skind, str) or not skind or skind == "yes":
                skind = row.get("amenity")
            if isinstance(skind, str) and skind.strip():
                shops.append({"kind": skind.strip(), "lng": pt.x, "lat": pt.y})
    except Exception:
        pass

    pop = _aggregate_worldpop(worldpop_path, cell_ids)
    pop65 = _aggregate_worldpop(worldpop65_path, cell_ids)

    meteo: Dict[str, Dict[str, Optional[float]]] = {}
    has_meteo = False
    if not skip_meteo:
        meteo, has_meteo = _fetch_open_meteo(cell_ids)

    flood_by_cell: Optional[Dict[str, Optional[float]]] = None
    if dem_path is not None:
        # Low elevation cells near water get a relative flood proxy; never an official flood map
        import rasterio

        water_pts: List[Tuple[float, float]] = []
        try:
            wgdf = ox.features_from_bbox(
                bbox=(min_lng, min_lat, max_lng, max_lat),
                tags={"waterway": True, "natural": ["water"]},
            )
            for _idx, row in wgdf.iterrows():
                if row.geometry is not None and not row.geometry.is_empty:
                    pt = row.geometry.centroid
                    water_pts.append((pt.x, pt.y))
        except Exception:
            pass

        flood_by_cell = {}
        with rasterio.open(dem_path) as src:
            for cid in cell_ids:
                lat, lng = h3.cell_to_latlng(cid)
                elev: Optional[float] = None
                for val in src.sample([(lng, lat)]):
                    v = float(val[0])
                    if (src.nodata is None or v != src.nodata) and math.isfinite(v):
                        elev = v
                if elev is None:
                    flood_by_cell[cid] = None
                else:
                    dist_w = (
                        min(haversine_m(lng, lat, wx, wy) for wx, wy in water_pts)
                        if water_pts
                        else 2000.0
                    )
                    # Higher when low-lying and close to water
                    proxy = max(0.0, min(1.0, math.exp(-max(0.0, elev) / 25.0) * math.exp(-dist_w / 1000.0)))
                    flood_by_cell[cid] = round(proxy, 3)

    return build_cells_from_raw(
        region_id=region.id,
        cell_ids=cell_ids,
        amenities=amenities,
        shops=shops,
        graph_edges=graph_edges,
        population_by_cell=pop,
        pop65_by_cell=pop65,
        meteo_by_cell=meteo,
        flood_by_cell=flood_by_cell,
        has_worldpop=worldpop_path is not None,
        has_worldpop65=worldpop65_path is not None,
        has_dem=dem_path is not None,
        has_meteo=has_meteo,
    )


def main(argv: Optional[Iterable[str]] = None) -> None:
    parser = argparse.ArgumentParser(description="Build H3 res-8 cells.json for a region.")
    parser.add_argument("--region", default="klang-valley", help="Region ID")
    parser.add_argument("--graph", type=Path, default=None, help="Optional graph.json path")
    parser.add_argument("--worldpop", type=Path, default=None, help="Optional WorldPop population GeoTIFF")
    parser.add_argument("--worldpop65", type=Path, default=None, help="Optional WorldPop 65+ GeoTIFF")
    parser.add_argument("--dem", type=Path, default=None, help="Optional DEM GeoTIFF for flood proxy")
    parser.add_argument("--skip-meteo", action="store_true", help="Skip Open-Meteo queries")
    parser.add_argument("--out", type=Path, default=None, help="Output JSON path")
    args = parser.parse_args(list(argv) if argv is not None else None)

    graph_path = args.graph or (Path("public") / "data" / args.region / "graph.json")
    out_path = args.out or (Path("public") / "data" / args.region / "cells.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = fetch_and_build_cells(
        region_id=args.region,
        graph_path=graph_path if graph_path.exists() else None,
        worldpop_path=args.worldpop,
        worldpop65_path=args.worldpop65,
        dem_path=args.dem,
        skip_meteo=args.skip_meteo,
    )
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote {out_path} ({len(payload['cells'])} cells)")


if __name__ == "__main__":
    main()
