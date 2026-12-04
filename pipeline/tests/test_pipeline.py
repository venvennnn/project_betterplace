import math
import h3

from pipeline.build_cells import ALL_FEATURE_KEYS, build_cells_from_raw, cells_covering_bbox
from pipeline.build_graph import build_graph_from_raw


def test_graph_preserves_nulls_and_computes_grade_only_with_dem():
    raw_nodes = [
        {"id": 100, "lng": 101.6900, "lat": 3.1400},
        {"id": 101, "lng": 101.6909, "lat": 3.1400},  # ~100m east
    ]
    raw_edges = [
        {
            "u": 100,
            "v": 101,
            "len": 100.0,
            "highway": "footway",
            "surface": None,
            "steps": False,
            "incline": float("nan"),
            "width": None,
            "kerb": None,
            "wheelchair": None,
            "lit": None,
        },
        {
            "u": 101,
            "v": 100,
            "len": 20.0,
            "highway": "steps",
            "surface": "concrete",
            "lit": "yes",
        },
    ]
    raw_pois = [
        {"id": "osm:node/1", "kind": "hospital", "name": "City Hospital", "lng": 101.6901, "lat": 3.1400},
        {"id": "osm:node/2", "kind": "unknown_kind", "name": "Skip", "lng": 101.6901, "lat": 3.1400},
    ]

    graph_no_dem = build_graph_from_raw(
        "klang-valley", raw_nodes, raw_edges, raw_pois, built_iso="2026-12-03T00:00:00Z"
    )
    assert graph_no_dem["meta"]["hasGrade"] is False
    assert graph_no_dem["meta"]["hasPopulation"] is False
    assert graph_no_dem["meta"]["hasPop65"] is False

    e0 = graph_no_dem["edges"][0]
    assert e0["surface"] is None  # Never guessed "paved"
    assert e0["incline"] is None  # NaN becomes None
    assert e0["grade"] is None
    assert e0["steps"] is False

    e1 = graph_no_dem["edges"][1]
    assert e1["steps"] is True
    assert e1["lit"] is True
    assert e1["surface"] == "concrete"

    assert len(graph_no_dem["pois"]) == 1
    assert graph_no_dem["pois"][0]["kind"] == "hospital"

    # With DEM sampler: 5m rise over 100m -> grade 5.0%
    def fake_dem(lng: float, _lat: float):
        return 10.0 if lng < 101.6905 else 15.0

    graph_with_dem = build_graph_from_raw(
        "klang-valley",
        raw_nodes,
        raw_edges,
        raw_pois,
        dem_sampler=fake_dem,
        built_iso="2026-12-03T00:00:00Z",
    )
    assert graph_with_dem["meta"]["hasGrade"] is True
    assert graph_with_dem["edges"][0]["grade"] == 5.0


def test_cells_fixture_counts_nulls_and_provenance():
    cell_a = h3.latlng_to_cell(3.14, 101.69, 8)
    lat_a, lng_a = h3.cell_to_latlng(cell_a)

    # Place 2 clinics inside 800m, 1 clinic > 2km away; 1 school inside; 0 parks
    amenities = [
        {"kind": "clinic", "lng": lng_a + 0.001, "lat": lat_a},
        {"kind": "hospital", "lng": lng_a, "lat": lat_a + 0.001},
        {"kind": "doctors", "lng": lng_a + 0.03, "lat": lat_a},  # ~3.3km away
        {"kind": "school", "lng": lng_a - 0.001, "lat": lat_a},
        {"kind": "rail_station", "lng": lng_a + 0.0045, "lat": lat_a},  # ~500m
        {"kind": "bus_stop", "lng": lng_a + 0.0009, "lat": lat_a},  # ~100m
    ]
    shops = [
        {"kind": "cafe", "lng": lng_a + 0.001, "lat": lat_a},
        {"kind": "cafe", "lng": lng_a - 0.001, "lat": lat_a},
        {"kind": "pharmacy", "lng": lng_a, "lat": lat_a + 0.001},
        {"kind": "bakery", "lng": lng_a + 0.04, "lat": lat_a},  # outside 800m
    ]
    edges = [
        {"surface": "asphalt", "geometry": [[lng_a, lat_a], [lng_a + 0.0002, lat_a]]},
        {"surface": None, "geometry": [[lng_a, lat_a], [lng_a - 0.0002, lat_a]]},
    ]

    result = build_cells_from_raw(
        region_id="klang-valley",
        cell_ids=[cell_a],
        amenities=amenities,
        shops=shops,
        graph_edges=edges,
        population_by_cell={cell_a: 1200.0},
        pop65_by_cell=None,  # Must stay null, never derived from population
        built_iso="2026-12-03T00:00:00Z",
        has_worldpop=True,
        has_worldpop65=False,
    )

    # Every feature key has a meta.sources entry
    sources = result["meta"]["sources"]
    for key in ALL_FEATURE_KEYS:
        assert key in sources, f"Missing source metadata for {key}"
        assert "source" in sources[key]
        assert "grain" in sources[key]
        assert "date" in sources[key]
        assert isinstance(sources[key]["estimated"], bool)

    assert sources["flood_proxy"]["estimated"] is True
    assert sources["flood_proxy"]["grain"] == "derived from elevation and water, not an official flood map"

    f = result["cells"][0]["features"]
    assert f["population"] == 1200.0
    assert f["pop65"] is None
    assert f["clinics_800m"] == 2
    assert f["schools_800m"] == 1
    assert f["parks_800m"] == 0
    assert f["shops_800m"] == {"cafe": 2, "pharmacy": 1}
    assert 400.0 <= f["rail_dist_m"] <= 600.0
    assert 50.0 <= f["bus_dist_m"] <= 150.0
    assert f["known_surface_pct"] == 50.0

    # Unsourced fields stay None
    assert f["rent"] is None
    assert f["greenery"] is None
    assert f["surface_heat"] is None
    assert f["footfall"] is None
    assert f["flood_proxy"] is None
    assert f["air_temp_c"] is None
    assert f["pm25"] is None

    # No NaN or negative numbers anywhere
    for key, val in f.items():
        if isinstance(val, (int, float)):
            assert not math.isnan(val)
            assert val >= 0


def test_cells_covering_bbox_returns_h3_res8_cells():
    cells = cells_covering_bbox((101.67, 3.12, 101.71, 3.16), res=8)
    assert len(cells) > 0
    for c in cells:
        assert h3.get_resolution(c) == 8
