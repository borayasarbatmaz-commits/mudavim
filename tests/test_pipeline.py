"""Pipeline kategori eşleme, gürültü filtresi ve mahalle tekilleştirme testleri."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))

from build_places import assign_localities, is_non_retail
from categories import osm_category, overture_category, strong_name


def test_overture_word_boundaries():
    # Alt-metin çakışmaları artık yanlış kategoriye düşmemeli
    assert overture_category("metal_fabricator") is None
    assert overture_category("plastic_fabrication_company") is None
    assert overture_category("fabric_store") == "tuhafiye"

    assert overture_category("delivery_service") is None
    assert overture_category("courier_and_delivery_service") is None
    assert overture_category("deli") == "sarkuteri"
    assert overture_category("delicatessen") == "sarkuteri"

    assert overture_category("nutritionist") is None
    assert overture_category("nut_shop") == "kuruyemis"

    assert overture_category("toyota_dealer") is None
    assert overture_category("toy_store") == "oyuncak"

    assert overture_category("retirement_home") is None
    assert overture_category("tire_shop") == "oto_parca"

    assert overture_category("food_production") is None
    assert overture_category("produce_market") == "manav"

    assert overture_category("auto_body_and_paint") is None
    assert overture_category("paint_store") == "boya"


def test_strong_names_and_osm():
    assert strong_name("Komagene") == "cigkofte"
    assert strong_name("Kılıç Elektrik") == "elektrik"
    assert strong_name("Yıldız Oto Elektrik") == "oto_servis"
    assert osm_category({"name": "Komagene", "amenity": "restaurant", "cuisine": "kebab"}) == "cigkofte"


def test_non_retail_filters():
    assert is_non_retail("Şahistan Gayrimenkul") is True
    assert is_non_retail("Aras Kargo Tepeören Şubesi") is True
    assert is_non_retail("Uzman Diyetisyen Ayşe") is True
    assert is_non_retail("Plascam Plastik Enjeksiyon Kalip San. Ticaret L.S.") is True
    assert is_non_retail("End Alüminyum", hard_only=True) is True

    # Gerçek perakende / kamuya açık yerler korunmalı
    assert is_non_retail("Tarım Kredi Kooperatif Market") is False
    assert is_non_retail("Darıca Belediyesi Sosyal Tesisi") is False
    assert is_non_retail("Esinti Restaurant") is False
    assert is_non_retail("TotalEnergies TSK Mehmetcik Vakfı") is False


def test_mahalle_dedupe():
    places = [
        {"id": "p1", "name": "Test 1", "cat": "lokanta", "lat": 40.80, "lon": 29.40},
        {"id": "p2", "name": "Test 2", "cat": "lokanta", "lat": 40.811, "lon": 29.411},
    ]
    localities = [
        {"name": "Fevziçakmak Mahallesi", "kind": "neighbourhood", "lat": 40.80, "lon": 29.40},
        {"name": "Fevzi Çakmak Mahallesi", "kind": "neighbourhood", "lat": 40.801, "lon": 29.401},
        {"name": "Hacı Halil", "kind": "neighbourhood", "lat": 40.81, "lon": 29.41},
        {"name": "Hacıhalil", "kind": "neighbourhood", "lat": 40.811, "lon": 29.411},
        {"name": "Gebze", "kind": "town", "lat": 40.80, "lon": 29.43},
    ]
    mah_rows, districts = assign_localities(places, localities)
    assert districts == ["Gebze"]
    assert [m[0] for m in mah_rows] == ["Fevzi Çakmak", "Hacı Halil"]
    assert places[0]["mah"] == 0
    assert places[1]["mah"] == 1


if __name__ == "__main__":
    test_overture_word_boundaries()
    test_strong_names_and_osm()
    test_non_retail_filters()
    test_mahalle_dedupe()
    print("OK: test_pipeline.py passed")


def test_tile_key_matches_app():
    # src/lib/tiles.js: `${Math.floor(lat * 50)}_${Math.floor(lon * 50)}`
    from build_tiles import tile_key
    assert tile_key(40.7735, 29.3955) == "2038_1469"
    assert tile_key(41.0082, 28.9784) == "2050_1448"
    assert tile_key(-0.001, -0.001) == "-1_-1"
