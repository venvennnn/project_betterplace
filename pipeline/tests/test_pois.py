from pipeline.build_pois import classify, osm_name


def test_poi_kind_and_name():
    assert classify({"shop": "convenience"}) == "convenience_store"
    assert classify({"railway": "tram_stop"}) == "rail_station"
    assert classify({"amenity": "bus_station"}) == "bus_stop"
    assert classify({"amenity": "unknown"}) is None
    assert osm_name({"name:en": " Park ", "name": "Taman"}) == "Park"
    assert osm_name({"name:en": float("nan"), "name": "Taman"}) == "Taman"
    assert osm_name({}) is None
